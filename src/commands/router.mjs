import {topicIdOf} from '../telegram/topics.mjs';
import {createCommandReply,isEphemeral} from './replies.mjs';
import {usageReport} from './usage.mjs';
import {connectionSections,handleConnections} from './connections.mjs';
import {fileSections,handleFiles} from './files.mjs';
import {handleOwned,ownedSections} from './owned.mjs';
import {isMcpAuthReply,handleMcpAuthReply} from './mcp-auth-reply.mjs';
import {createBotAddressMatcher} from '../telegram/bot-profile.mjs';
import { panelSections, handlePanelSection } from "./sections.mjs";
import { handleTask } from "./task.mjs";
import { handleAgent } from "./agent.mjs";
import {
  parseArguments,
  syntaxError,
  validateArguments,
} from "./arguments.mjs";
import { commandError, range } from "./contract.mjs";
import { helpSections, helpMessages, resolveHelpSection } from "./help.mjs";
import { createAccess } from "../access/scope.mjs";
export { range };
export function createCommands(deps) {
  const active=new Map();
  return {close(botId){for(const [response,id] of active)if(botId===undefined||id===botId)response.close();},async handle(botId,m){
    if(await deps.panels?.receive?.(botId,m)||await deps.browse?.receive(botId,m))return true;
    const match=/^\/([a-z_]+)(?:@([\w]+))?(?:\s|$)/i.exec(m.text??'');
    const isBotAddress=createBotAddressMatcher({db:deps.db,telegram:deps.telegram,botId});
    if(match?.[2]&&!await isBotAddress(match[2]))return false;
    if(isEphemeral(m)&&(!match||m.edit_date!==undefined||m.sender_chat))return false;
    if(match?.[1].toLowerCase()==='say'&&deps.say)return deps.say(botId,m);
    const response=createCommandReply({telegram:deps.telegram,botId,message:m,now:deps.clock??Date.now});
    active.set(response,botId);
    const scoped={...deps,telegram:response.telegram,isBotAddress,detachStatus:text=>response.detachStatus(text)};
    try{
      // Panels answer at once and by themselves.
      const panel=!match||[...fileSections,...connectionSections,...ownedSections,...panelSections,'agent','task'].includes(match[1].toLowerCase());
      await response.start({processing:!panel});
      return await createCommandRouter(scoped).handle(botId,m);
    }catch(error){
      if(!error.commandReplyFailed)throw error;
      try{deps.onError?.(error);}catch{}
      return true;
    }finally{await response.finish();active.delete(response);}
  }};
}
function createCommandRouter(deps) {
  const {
    db,
    telegram,
    config = {},
    scheduler,
  } = deps;
  const access = createAccess(db);
  return {
    async handle(botId, m) {
      if(isMcpAuthReply(m,deps.mcpOAuth,botId))return handleMcpAuthReply({botId,message:m,db,telegram,mcpOAuth:deps.mcpOAuth,isBotAddress:deps.isBotAddress});
      const quoted = m.document && m.reply_to_message;
      const source = quoted || m,
        match = /^\/([a-z_]+)(?:@([\w]+))?(?:\s|$)/i.exec(source.text ?? "");
      if (!match) return false;
      const section = match[1].toLowerCase();
      if (quoted && !["rules", "upload"].includes(section)) return false;
      // The former upload forms open the panel, which names the replacement.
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
            reply_parameters: { message_id: m.message_id, ...(sensitive ? { allow_sending_without_reply: true } : {}) },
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
            reply_parameters: { message_id: m.message_id, ...(sensitive ? { allow_sending_without_reply: true } : {}) },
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
      let dropped = false, sensitive = (section === "mcp" && /^\s*set(?:\s|$)/.test(source.text.slice(match[0].trimEnd().length))) || (section === "vault" && /^\s*set(?:\s|$)/.test(source.text.slice(match[0].trimEnd().length))) ||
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
          !(section === 'rules' && parts[0] === 'set') &&
          !(section === "git" && parts[0] === "sync")
        )
          throw syntaxError("Pre blocks are not accepted here.");
        // Deletes the command message now; false means Telegram refused.
        const drop=async()=>{dropped=true;try{await telegram.call(botId,'deleteMessage',{chat_id:m.chat.id,message_id:m.message_id});return true;}catch{return false;}};
        if(fileSections.has(section))return await handleFiles({section,parts,botId,m,group,requireAdmin,browse:deps.browse,drop});
        if(connectionSections.has(section))return await handleConnections({section,parsed,botId,m,group,requireAdmin,panels:deps.panels,mcp:deps.mcp,mcpOAuth:deps.mcpOAuth,db,send,drop});
        if(ownedSections.has(section))return await handleOwned({section,parts,botId,m,requireAdmin,target,panels:deps.panels,db,websockets:deps.websockets,widgets:deps.widgets});
        if (section === "start" && botId !== "master" && m.chat.type === "private") {
          if (parts.length > 1 || (parts.length === 1 && parts[0] !== "inline"))
            throw syntaxError("Use /start or /start inline.");
          const enabled = Boolean(db.getChat(botId, m.chat.id)?.agentEnabled && db.agent(botId, m.chat.id));
          const username = db.getBot(botId).username;
          await send(enabled
            ? `Your private agent is enabled. Message it here, or start a new inline query with @${username} in the chat where you want to publish a result.`
            : `Open /agent and press Turn on to enable your private agent. Then message it here, or start a new inline query with @${username} in the chat where you want to publish a result.`);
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
          return await handleAgent({parts,db,botId,m,target,panels:deps.panels});
        if (section === "task")
          return await handleTask({parts,db,botId,m,target,scheduler,panels:deps.panels});
        if (panelSections.has(section))
          return await handlePanelSection({section,parts,botId,m,group,requireAdmin,target,panels:deps.panels});
        throw syntaxError("Unknown command.");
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
        if (sensitive && !dropped)
          try {
            await telegram.call(botId, "deleteMessage", {
              chat_id: m.chat.id,
              message_id: m.message_id,
            });
          } catch {
            await send('The command could not be deleted. Delete it yourself: it may contain a secret.');
          }
      }
    },
  };
}
