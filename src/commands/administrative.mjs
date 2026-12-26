import {topicIdOf} from '../telegram/topics.mjs';
import { parseArguments, validateArguments } from "./arguments.mjs";
import { createAccess } from "../access/scope.mjs";
export function range(value) {
  if (!value) return [0, 10];
  const m = /^(\d+)(?:-(\d+))?$/.exec(value);
  if (
    !m ||
    Number(m[1]) < 1 ||
    Number(m[2] ?? m[1]) < Number(m[1]) ||
    !Number.isSafeInteger(Number(m[2] ?? m[1]))
  )
    throw new Error("Specify a position N or a range FROM-TO.");
  return [Number(m[1]) - 1, Number(m[2] ?? m[1])];
}
export function createAdministrativeCommands({
  db,
  telegram,
  fileCommands,
  inviteUpload,
  uploadSucceeded,
  isBotAddress,
}) {
  const access = createAccess(db);
  const privateCommands = new Set([
    "git_setup",
    "git_changes",
    "git_sync",
  ]);
  const groupCommands=new Set(['ls','cat','download','upload','rm','mv','edit']);
  const reply = (botId, m, text) =>
    telegram.call(botId, "sendMessage", {
      chat_id: m.chat.id,
      text:
        [...text].slice(0, 4000).join("") +
        ([...text].length > 4000 ? "\n[truncated]" : ""),
      ...(topicIdOf(m)>1?{message_thread_id:topicIdOf(m)}:{}), reply_parameters: { message_id: m.message_id },
    });
  return {
    async handle(botId, m) {
      const text = m.text ?? "",
        match = /^\/([a-z_]+)(?:@([\w]+))?(?:\s|$)/i.exec(text);
      const uploadReply = Boolean(
        m.document &&
          /^\/upload(?:\s|$)/.test(m.reply_to_message?.text ?? ""),
      );
      if (!match && !uploadReply) return false;
      const rawArgs = match ? text.slice(match[0].length).trim() : "",
        name = (
          match?.[1] ?? m.reply_to_message.text.slice(1).split(/\s/)[0]
        ).toLowerCase();
      if (match?.[2] && !await isBotAddress(match[2]))
        return false;
      const sensitive = false;
      if (m.chat.type === "channel") return Boolean(sensitive);
      try {
        if (m.chat.type === "private" && !db.role(botId, m.from.id))
          return true;
        if (name === "start" && m.chat.type === "private") return false;
        if (
          ["group", "supergroup"].includes(m.chat.type) &&
          !groupCommands.has(name)
        ) {
          if (privateCommands.has(name)) {
            await reply(botId, m, "This command is available only in a private chat.");
            return true;
          }
          return false;
        }
        access.requireRole(botId, m.from.id, "admin");
        if (name === "upload" && m.reply_to_message) {
          const quoted = m.reply_to_message;
          const reject = (message) => {
            throw Object.assign(new Error(message), { safe: true });
          };
          if (quoted.chat?.id !== m.chat.id)
            reject("Reply to a message in the current chat.");
          if (
            !Number.isSafeInteger(m.from?.id) ||
            quoted.from?.id !== m.from.id ||
            quoted.sender_chat
          )
            reject("Reply to your own message.");
          if (quoted.edit_date !== undefined)
            reject(
              "Cannot upload a file in reply to an edited message. Send a new command.",
            );
        }
        const source = uploadReply ? m.reply_to_message : m;
        const commandEnd =
          /^\/[a-z_]+(?:@[\w]+)?/i.exec(source.text ?? "")?.[0].length ?? 0;
        const parsed = parseArguments(
          source.text ?? "",
          source.entities,
          commandEnd,
        );
        validateArguments(name, parsed);
        let result;
        if (
          fileCommands &&
          [
            "git_setup",
            "git_changes",
            "git_sync",
            "ls",
            "cat",
            "download",
            "upload",
            "rm",
            "mv",
            "edit",
            "cleanup_temp",
          ].includes(name)
        ) {
          if(name==='upload'&&!m.document&&!m.reply_to_message?.document&&inviteUpload){await inviteUpload({botId,message:m,name,args:parsed});return true;}
          result = await fileCommands(botId, name, parsed, m, {telegram});
          if(name==='upload'&&(m.document||m.reply_to_message?.document))uploadSucceeded?.();
        } else throw new Error("Unknown command.");
        if (result === null) return true;
        if (result?.parse_mode || result?.entities)
          await telegram.call(botId, "sendMessage", {
            chat_id: m.chat.id,
            ...result,
            ...(topicIdOf(m)>1?{message_thread_id:topicIdOf(m)}:{}), reply_parameters: { message_id: m.message_id },
          });
        else
          await reply(
            botId,
            m,
            typeof result === "string" ? result : JSON.stringify(result),
          );
      } catch (e) {
        if(e.commandReplyFailed)throw e;
        await reply(
          botId,
          m,
          e.code === "access_denied"
            ? "Access denied"
            : e.safe
              ? e.message
              : "Command failed. Check syntax, permissions and data availability. /help",
        );
      } finally {
        if (sensitive) {
          try {
            await telegram.call(botId, "deleteMessage", {
              chat_id: m.chat.id,
              message_id: m.message_id,
            });
          } catch {}
        }
      }
      return true;
    },
  };
}
