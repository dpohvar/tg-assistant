import {topicIdOf} from '../telegram/topics.mjs';
import {createCommandReply,isEphemeral} from './replies.mjs';
import {createUploadInvitations} from './uploads.mjs';
import {usageReport} from './usage.mjs';
import {handleMcpCommand} from './mcp.mjs';
import {isMcpAuthReply,handleMcpAuthReply} from './mcp-auth-reply.mjs';
import {createBotAddressMatcher} from '../telegram/bot-profile.mjs';
import {handleWebSocketCommand} from './websocket.mjs';
import {handleWidgetCommand} from './widget.mjs';
import {createVault} from '../storage/vault.mjs';
import { handleChat } from "./chat.mjs";
import { handleTask } from "./task.mjs";
import { handleAgent } from "./agent.mjs";
import fs from "node:fs";
import path from "node:path";
import {
  parseArguments,
  syntaxError,
  validateArguments,
} from "./arguments.mjs";
import { parseTarget, pagination, commandError } from "./contract.mjs";
import { helpSections, helpMessages, resolveHelpSection } from "./help.mjs";
import { createAccess } from "../access/scope.mjs";
import { createAdministrativeCommands, range } from "./administrative.mjs";
import { formatAgents } from "./agents-format.mjs";
import { formatTasks } from "./tasks-format.mjs";
import { cleanTemp } from "../files/cleanup.mjs";
export { range };
const fileNames = ["ls", "cat", "download", "upload", "rm", "mv", "edit"];
export function createCommands(deps) {
  const uploads=createUploadInvitations({db:deps.db,now:deps.clock??Date.now});
  const active=new Map();
  return {close(botId){uploads.clear(botId);for(const [response,id] of active)if(botId===undefined||id===botId)response.close();},async handle(botId,m){
    if(await deps.browse?.upload(botId,m))return true;
    const lease=uploads.acquire(botId,m);
    const match=/^\/([a-z_]+)(?:@([\w]+))?(?:\s|$)/i.exec(m.text??'');
    const isBotAddress=createBotAddressMatcher({db:deps.db,telegram:deps.telegram,botId});
    if(match?.[2]&&!await isBotAddress(match[2]))return false;
    if(isEphemeral(m)&&(!lease&&!match||m.edit_date!==undefined||m.sender_chat))return false;
    if(match?.[1].toLowerCase()==='say'&&deps.say)return deps.say(botId,m);
    const response=createCommandReply({telegram:deps.telegram,botId,message:m,now:deps.clock??Date.now});
    active.set(response,botId);
    const scoped={...deps,telegram:response.telegram,isBotAddress,detachStatus:text=>response.detachStatus(text),uploadSucceeded:()=>lease?.succeed?.(),inviteUpload:async({name,args,message})=>{
      const text=name==='upload'?`Attach a document as a reply to THIS message to upload to ${args[0].value}.`:'Attach a document as a reply to THIS message to replace the bot rules.';
      const sent=await response.invite({text});uploads.register(botId,message,sent,{name,args});
    }};
    try{
      const invitation=!lease&&!m.document&&!m.reply_to_message?.document&&(/^\/upload(?:@[\w]+)?(?:\s|$)/i.test(m.text??'')||/^\/rules(?:@[\w]+)?\s+set\s*$/i.test(m.text??''));
      await response.start({processing:!invitation&&!/^\/browse(?:@[\w]+)?(?:\s|$)/i.test(m.text??'')});
      if(lease?.busy){await response.telegram.call(botId,'sendMessage',{chat_id:m.chat.id,text:'An upload for this invitation is already in progress.',reply_parameters:{message_id:m.message_id}});return true;}
      const input=lease?{...m,...lease.entry.command,reply_to_message:undefined}:m;
      return await createCommandRouter(scoped).handle(botId,input);
    }catch(error){
      if(!error.commandReplyFailed)throw error;
      try{deps.onError?.(error);}catch{}
      return true;
    }finally{lease?.release?.();await response.finish();active.delete(response);}
  }};
}
function createCommandRouter(deps) {
  const {
    db,
    telegram,
    config = {},
    scheduler,
    setAgentState,
    agentStatus = () => ({}),
    clearContext,
    stopAgent,
  } = deps;
  const legacy = createAdministrativeCommands(deps),
    access = createAccess(db);
  const taskDetails = (t) => {
    const a = db.sql
        .prepare("SELECT * FROM agents WHERE agentId=?")
        .get(t.agentId),
      f = db.sql
        .prepare("SELECT * FROM task_firings WHERE taskId=?")
        .all(t.taskId);
    return {
      ...t,
      state: !db.getChat(a.botId, a.chatId).agentEnabled
        ? "agent disabled"
        : f.some((x) => x.state === "processing")
          ? "processing"
          : scheduler.queued.has(t.taskId)
            ? "queued"
            : "waiting",
      missed: f
        .filter((x) => x.state === "pending" && (x.failed || x.missedReason))
        .reduce((n, x) => n + x.count, 0),
    };
  };
  return {
    async handle(botId, m) {
      if(isMcpAuthReply(m,deps.mcpOAuth,botId))return handleMcpAuthReply({botId,message:m,db,telegram,mcpOAuth:deps.mcpOAuth,isBotAddress:deps.isBotAddress});
      const quoted = m.document && m.reply_to_message;
      const source = quoted || m,
        match = /^\/([a-z_]+)(?:@([\w]+))?(?:\s|$)/i.exec(source.text ?? "");
      if (!match) return false;
      const section = match[1].toLowerCase();
      if (quoted && !["rules", "upload"].includes(section)) return false;
      // Only the argument-free rules invitation accepts a document reply.
      if (quoted && section === 'rules' && !/^\/rules(?:@[\w]+)?\s+set\s*$/i.test(source.text ?? '')) return false;
      if (match[2] && !await deps.isBotAddress(match[2]))
        return false;
      const role = botId === "master" ? "owner" : db.role(botId, m.from?.id),
        admin = ["admin", "owner"].includes(role),
        group = ["group", "supergroup"].includes(m.chat.type);
      if (
        botId === "master" &&
        (m.chat.type !== "private" || m.from?.id !== config.serviceOwnerId)
      )
        return true;
      if (botId !== "master" && m.chat.type === "private" && !role) return true;
      if (m.chat.type === "channel") return false;
      const send = async (value) => {
        const payload = typeof value === "string" ? { text: value } : value;
        if (payload.entities && payload.text.length > 4000) {
          let end = 3950;
          if (/^[\uD800-\uDBFF]$/.test(payload.text[end - 1])) end--;
          payload.text = payload.text.slice(0, end) + "\n[truncated]";
          payload.entities = payload.entities
            .map((e) => ({
              ...e,
              length: Math.max(0, Math.min(e.length, end - e.offset)),
            }))
            .filter((e) => e.length > 0);
        }
        if (payload.entities || payload.parse_mode) {
          await telegram.call(botId, "sendMessage", {
            chat_id: m.chat.id,
            ...payload,
            ...(topicIdOf(m)>1?{message_thread_id:topicIdOf(m)}:{}),
            reply_parameters: { message_id: m.message_id },
          });
          return;
        }
        let text = payload.text ?? "";
        while (text.length) {
          let n = Math.min(4000, text.length);
          if (/^[\uD800-\uDBFF]$/.test(text[n - 1])) n--;
          await telegram.call(botId, "sendMessage", {
            chat_id: m.chat.id,
            text: text.slice(0, n),
            ...(topicIdOf(m)>1?{message_thread_id:topicIdOf(m)}:{}),
            reply_parameters: { message_id: m.message_id },
          });
          text = text.slice(n);
        }
      };
      const requireAdmin = () => access.requireRole(botId, m.from.id, "admin");
      const requireLocal = () =>
        access.requireRole(botId, m.from.id, group ? "manager" : "user");
      const target = (t) => {
        if (t.kind !== "current") requireAdmin();
        else requireLocal();
        if (t.kind === "all")
          return db.sql
            .prepare("SELECT * FROM agents WHERE botId=?")
            .all(botId);
        const chatId =
          t.kind === "chat"
            ? t.id
            : t.kind === "agent"
              ? db.sql
                  .prepare(
                    "SELECT chatId FROM agents WHERE botId=? AND agentId=?",
                  )
                  .get(botId, t.id)?.chatId
              : m.chat.id;
        if (
          t.kind === "current" &&
          m.chat.type === "private" &&
          !db.getChat(botId, chatId)
        ) {
          db.saveChat(botId, m.chat);
          db.sql
            .prepare(
              "UPDATE chats SET agentEnabled=1 WHERE botId=? AND chatId=?",
            )
            .run(botId, chatId);
        }
        const chat = db.getChat(botId, chatId);
        if (!chat) throw syntaxError("Chat or agent not found.");
        return { chat, a: db.agent(botId, chatId) };
      };
      const page = (values, r, render = (x) => x) => {
        const [a, b] = range(r),
          items = values.slice(a, b);
        return items.length
          ? `${a + 1}-${a + items.length} / ${values.length}\n` +
              items.map(render).join("\n")
          : "No records";
      };
      let sensitive = (section === "mcp" && /^\s*set(?:\s|$)/.test(source.text.slice(match[0].trimEnd().length))) || (section === "vault" && /^\s*set(?:\s|$)/.test(source.text.slice(match[0].trimEnd().length))) ||
        (section === "bot" &&
          /^\s*add(?:\s|$)/.test(
            source.text.slice(match[0].trimEnd().length),
          )) ||
        (section === "git" &&
          /^\s*setup\s+/.test(source.text.slice(match[0].trimEnd().length)));
      try {
        const parsed = parseArguments(
            source.text ?? "",
            source.entities,
            match[0].trimEnd().length,
          ),
          parts = parsed.map((a) => a.value);
        sensitive =
          sensitive ||
          (section === "mcp" && parts[0] === "set") || (section === "vault" && parts[0] === "set") ||
          (section === "bot" && parts[0] === "add") ||
          (section === "git" && parts[0] === "setup" && parts.length > 1);
        if (
          parsed.some((a) => a.type === "pre") &&
          section !== "edit" && !(section === "mcp" && parts[0] === "set" && parsed.length===3 && parsed[2].type === "pre" && parsed[0].type !== "pre" && parsed[1].type !== "pre") &&
          !(section === 'rules' && parsed.length === 2 && parsed[0].type !== 'pre' && parts[0] === 'set' && parsed[1].type === 'pre') &&
          !(section === "git" && parts[0] === "sync")
        )
          throw syntaxError("Pre blocks are not accepted here.");
        if(section==='browse'){requireAdmin();if(botId==='master'||!deps.browse)throw syntaxError('Browse is available only for child bots.');validateArguments('browse',parsed);await deps.browse.open(botId,m,parts[0]??'.');return true;}
        if (section === "mcp") { requireAdmin(); if(botId === "master" || m.chat.type !== "private") throw syntaxError("MCP settings are available only in private chats with a child bot."); await handleMcpCommand({botId,parsed,send,db,requestMcpRefresh:deps.requestMcpRefresh,testMcp:deps.testMcp,mcpOAuth:deps.mcpOAuth,message:m}); return true; }
        if (section === "ws") { requireAdmin(); if(botId === "master") throw syntaxError("WebSockets are available only for child bots."); await handleWebSocketCommand({botId,message:m,parts,manager:deps.websockets,target,send}); return true; }
        if(section==='widget'){requireAdmin();if(botId==='master')throw syntaxError('Widgets are available only for child bots.');await handleWidgetCommand({botId,message:m,parts,db,manager:deps.widgets,send});return true;}
        if (section === "vault") {
          if (botId === "master" || group || m.chat.type !== "private") throw syntaxError("Vault commands are available only in private chats with a child bot.");
          requireAdmin();
          const vault=createVault(db), action=parts[0] ?? 'list';
          if(action==='list' && parts.length<=1) await send(vault.list(botId).join('\n') || 'No secrets');
          else if(action==='set' && parts.length===3) {vault.set(botId,parts[1],parts[2]);await send('Secret saved');}
          else if(action==='delete' && parts.length===2) await send(vault.delete(botId,parts[1])?'Secret deleted':'Secret not found');
          else throw syntaxError('Invalid vault arguments.');
          return true;
        }
        if (section === "start" && botId !== "master" && m.chat.type === "private") {
          if (parts.length > 1 || (parts.length === 1 && parts[0] !== "inline"))
            throw syntaxError("Use /start or /start inline.");
          const enabled = Boolean(db.getChat(botId, m.chat.id)?.agentEnabled && db.agent(botId, m.chat.id));
          const username = db.getBot(botId).username;
          await send(enabled
            ? `Your private agent is enabled. Message it here, or start a new inline query with @${username} in the chat where you want to publish a result.`
            : `Use /agent start to enable your private agent. Then message it here, or start a new inline query with @${username} in the chat where you want to publish a result.`);
          return true;
        }
        if (section === "help") {
          if (parts.length > 1) throw syntaxError("Invalid arguments.");
          const help = helpSections({
            master: botId === "master",
            role,
            group,
          });
          const selected=parts[0]&&resolveHelpSection(help,parts[0]);
          if (parts[0] && !selected)
            throw syntaxError("Unknown or unavailable section.");
          for (const message of helpMessages(help, selected)) await send(message);
          return true;
        }
        if (botId === "master") {
          if(section==='usage'){await send(usageReport({db,args:parts,reply:m.reply_to_message,masterTelegramId:config.masterTelegramId}));return true;}
          if (section !== "bot") throw syntaxError("Unknown command.");
          const action = parts.shift() ?? "list";
          if (action === "list") {
            if (parts.length > 1) throw syntaxError("Invalid arguments.");
            const rows = db.sql
                .prepare("SELECT * FROM bots ORDER BY telegramId")
                .all(),
              [lo, hi] = range(parts[0]),
              selected = rows.slice(lo, hi);
            let text = selected.length
              ? `${lo + 1}-${lo + selected.length} / ${rows.length}\n`
              : "No records";
            const entities = [];
            for (const b of selected) {
              text += "@" + b.username + " ";
              entities.push({
                type: "code",
                offset: text.length,
                length: String(b.telegramId).length,
              });
              text += b.telegramId + " — owner ";
              entities.push({
                type: "code",
                offset: text.length,
                length: String(b.ownerId).length,
              });
              text += b.ownerId + "\n";
            }
            await send({ text, entities });
            return true;
          }
          if (action === "info" || (action === "owner" && parts[0] !== "set")) {
            if (parts.length !== 1) throw syntaxError("Specify @BotName.");
            const b = db.sql
              .prepare("SELECT * FROM bots WHERE lower(username)=lower(?)")
              .get(parts[0].replace(/^@/, ""));
            if (!b) throw syntaxError("Bot not found.");
            let profile = {};
            if (action === "info")
              try {
                profile = await telegram.call(b.botId, "getMe");
              } catch {}
            await send(
              `${profile.first_name ?? b.username}\n@${b.username} ${b.telegramId}\nOwner: ${b.ownerId}` +
                (action === "info"
                  ? `\nChats: ${db.sql.prepare("SELECT COUNT(*) AS n FROM chats WHERE botId=?").get(b.botId).n}\nEnabled agents: ${db.sql.prepare("SELECT COUNT(*) AS n FROM chats JOIN agents USING(botId,chatId) WHERE botId=? AND agentEnabled=1").get(b.botId).n}\nDisabled agents: ${db.sql.prepare("SELECT COUNT(*) AS n FROM chats JOIN agents USING(botId,chatId) WHERE botId=? AND agentEnabled=0").get(b.botId).n}`
                  : ""),
            );
            return true;
          }
          let name;
          if (action === "add") name = "newbot";
          else if (action === "delete") name = "delete_bot";
          else if (action === "owner" && parts.shift() === "set")
            name = "set_owner";
          else throw syntaxError("Unknown bot action.");
          validateArguments(
            name,
            parts.map((value) => ({ type: "text", value })),
          );
          await deps.masterCommands(name, parts, m, async (b, msg, text) =>
            send(typeof text==='string'?text.replaceAll("/delete_bot", "/bot delete"):text),
          );
          return true;
        }
        if (section === "agent")
          return await handleAgent({
            admin,
            group,
            parts,
            db,
            botId,
            send,
            requireAdmin,
            requireLocal,
            target,
            clearContext,
            m,
            setAgentState,
            agentStatus,
            deps,
            page,
            scheduler,
            taskDetails,
          });
        if (section === "task")
          return await handleTask({
            parts,
            db,
            botId,
            send,
            requireAdmin,
            requireLocal,
            target,
            clearContext,
            m,
            setAgentState,
            agentStatus,
            deps,
            page,
            scheduler,
            taskDetails,
          });
        if (section === "chat")
          return await handleChat({
            stopAgent,
            telegram,
            parts,
            db,
            botId,
            send,
            requireAdmin,
            requireLocal,
            target,
            clearContext,
            m,
            setAgentState,
            agentStatus,
            deps,
            page,
            scheduler,
            taskDetails,
          });
        if (section === "owner") {
          requireAdmin();
          if (group) throw syntaxError("Use this command in private.");
          const bot = db.getBot(botId);
          if (!parts.length) {
            const profile = db.getChat(botId, bot.ownerId),
              user = profile ? JSON.parse(profile.json) : {};
            await send({
              text:
                String(bot.ownerId) +
                " " +
                (user.username
                  ? "@" + user.username
                  : (profile?.name ?? "unknown name")),
              entities: [
                { type: "code", offset: 0, length: String(bot.ownerId).length },
              ],
            });
            return true;
          }
          if (parts.length !== 2 || parts[0] !== "set" || role !== "owner")
            throw syntaxError("Owner required; use /owner set USER_ID.");
          const id = Number(parts[1]);
          if (!Number.isSafeInteger(id) || id <= 0 || !db.role(botId, id))
            throw syntaxError("User must be authorized.");
          if (id !== bot.ownerId)
            db.transaction(() => {
              db.setRole(botId, bot.ownerId, "admin");
              db.sql
                .prepare("UPDATE bots SET ownerId=? WHERE botId=?")
                .run(id, botId);
            });
          if (id !== bot.ownerId) deps.rolesChanged?.(botId, [bot.ownerId, id]);
          await send(
            `Owner: ${id}; previous owner: ${id === bot.ownerId ? "owner" : "admin"}`,
          );
          return true;
        }
        if (section === "user" && parts[0] === "list") {
          requireAdmin();
          if (group) throw syntaxError("Use private chat.");
          parts.shift();
          if (parts.length > 1) throw syntaxError("Invalid range.");
          const bot = db.getBot(botId),
            rows = [
              { userId: bot.ownerId, role: "owner" },
              ...db.sql
                .prepare(
                  "SELECT userId,role FROM roles WHERE botId=? AND userId!=?",
                )
                .all(botId, bot.ownerId),
            ],
            order = { owner: 0, admin: 1, manager: 2, user: 3 };
          rows.sort(
            (a, b) => order[a.role] - order[b.role] || a.userId - b.userId,
          );
          const [lo, hi] = range(parts[0]),
            selected = rows.slice(lo, hi);
          let text = selected.length
              ? `${lo + 1}-${lo + selected.length} / ${rows.length}\n`
              : "No records",
            entities = [];
          for (const u of selected) {
            const chat = db.getChat(botId, u.userId),
              profile = chat ? JSON.parse(chat.json) : {};
            entities.push({
              type: "code",
              offset: text.length,
              length: String(u.userId).length,
            });
            text +=
              u.userId +
              " " +
              (profile.username
                ? "@" + profile.username
                : chat?.name || "unknown name") +
              " ";
            entities.push({
              type: "italic",
              offset: text.length,
              length: u.role.length,
            });
            text += u.role + "\n";
          }
          await send({ text, entities });
          return true;
        }
        if (section === "temp") {
          requireAdmin();
          if (
            group ||
            parts.length > 1 ||
            (parts[0] && !["status", "cleanup"].includes(parts[0]))
          )
            throw syntaxError("Use /temp status or /temp cleanup in private.");
          const root = path.join(config.botsDir, botId),
            stats = () => {
              const r = { files: 0, bytes: 0, expired: 0, expiredBytes: 0 };
              const walk = (p) => {
                if (!fs.existsSync(p)) return;
                const st = fs.lstatSync(p);
                if (st.isSymbolicLink()) return;
                if (st.isDirectory()) {
                  for (const n of fs.readdirSync(p)) walk(path.join(p, n));
                } else {
                  r.files++;
                  r.bytes += st.size;
                  if (st.mtimeMs < Date.now() - 86400000) {
                    r.expired++;
                    r.expiredBytes += st.size;
                  }
                }
              };
              walk(path.join(root, ".temp"));
              return r;
            };
          const before = stats();
          if (parts[0] === "cleanup") {
            const errors = cleanTemp(root),
              after = stats();
            await send(
              `Deleted: ${before.files - after.files} files, ${before.bytes - after.bytes} bytes.\nErrors: ${errors.length}` +
                (errors.length ? "\n" + errors.join("\n").slice(0, 3000) : ""),
            );
          } else
            await send(
              `Total: ${before.files} files, ${before.bytes} bytes.\nExpired: ${before.expired} files, ${before.expiredBytes} bytes.`,
            );
          return true;
        }
        let name = section,
          args = parsed;
        if (section === "rules") {
          if (parts.length === 2 && parts[0] === 'set' && parsed[1].type === 'pre') {
            requireAdmin();
            if (!parts[1].trim()) throw syntaxError('The rules pre block must not be empty.');
            await deps.updateRules(botId, {text:parts[1]}, false);
            await send('Rules updated. Agent context will be cleared.');
            return true;
          }
          if (parts.length === 2 && parts[0] === 'set') {
            requireAdmin();
            const text = await deps.readRulesFile(botId, parts[1]);
            await deps.updateRules(botId, {text}, false);
            await send('Rules updated. Agent context will be cleared.');
            return true;
          }
          if (parts.length === 1 && parts[0] === "set") {
            name = "set_rules";
            args = parsed.slice(1);
          } else if (parts.length)
            throw syntaxError("Use /rules, /rules set, or /rules set PATH or PRE_BLOCK.");
        } else if (section === "triggers") {
          if (parts[0] === "set") {
            name = "set_triggers";
            args = parsed.slice(1);
          } else if (parts.length)
            throw syntaxError("Use /triggers or /triggers set.");
        } else if (section === "git") {
          const action = parts[0];
          if (!["setup", "changes", "sync"].includes(action))
            throw syntaxError("Unknown git action.");
          name = "git_" + action;
          args = parsed.slice(1);
        } else if (section === "user") {
          if (!["set", "delete"].includes(parts[0]))
            throw syntaxError("Unknown user action.");
          name = parts[0] === "set" ? "set_user" : "remove_user";
          args = parsed.slice(1);
        } else if (!fileNames.includes(section))
          throw syntaxError("Unknown command.");
        validateArguments(name, args);
        const synthetic =
          "/" +
          name +
          (args.length ? " " + args.map((a) => a.value).join(" ") : "");
        let offset = name.length + 2;
        const entities = [];
        for (const a of args) {
          if (["code", "pre"].includes(a.type))
            entities.push({ type: a.type, offset, length: a.value.length });
          offset += a.value.length + 1;
        }
        const convert = (x) => ({ ...x, text: synthetic, entities });
        const adapted = quoted
          ? { ...m, reply_to_message: convert(source) }
          : convert(m);
        await legacy.handle(botId, adapted);
        return true;
      } catch (e) {
        if(e.commandReplyFailed)throw e;
        await send(
          commandError(
            section,
            e.code === "access_denied" ? "Access denied" : e.message,
          ),
        );
        return true;
      } finally {
        if (sensitive)
          try {
            await telegram.call(botId, "deleteMessage", {
              chat_id: m.chat.id,
              message_id: m.message_id,
            });
          } catch {}
      }
    },
  };
}
