import { parseTarget, pagination } from "./contract.mjs";
import { range } from "./administrative.mjs";
import { formatAgents } from "./agents-format.mjs";
import { syntaxError } from "./arguments.mjs";
import { selectModelPair, supportedEfforts } from '../codex/model-catalog.mjs';
export async function handleAgent({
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
}) {
  const action = parts.shift() ?? "status";
  if(['cancel','context','compact'].includes(action)){
    if(parts.length>1||parts.some(p=>['*','in','default'].includes(p)))throw syntaxError(`Use /agent ${action} [AGENT_ID].`);
    if(action!=='cancel'||parts.length)requireAdmin();else requireLocal();
    const a=parts.length?db.sql.prepare('SELECT * FROM agents WHERE botId=? AND agentId=?').get(botId,parts[0]):db.agent(botId,m.chat.id);
    if(!a)throw syntaxError('Agent not found.');
    if(action==='context'){const snapshot=deps.contextStatus(a.agentId),state=deps.agentControl.status(a.agentId);await send(`Context: ${snapshot.usedTokens??'unknown'} / ${snapshot.maxTokens??'unknown'} tokens\nMeasured: ${snapshot.measuredAt??'unknown'}\nControl: ${state.compact??state.phase??'running'}`);return true;}
    if(!db.getChat(botId,a.chatId)?.agentEnabled){await send('Agent is disabled.');return true;}
    const replyId=JSON.stringify([botId,m.chat.id,m.ephemeral_message_id===undefined?'ordinary':'ephemeral',m.ephemeral_message_id??m.message_id,m.from.id,action]);
    if(!deps.agentControl.store.prepareReply(a.agentId,replyId,{action,requesterUserId:m.from.id}))return true;
    let replyTarget;try{replyTarget={...await deps.detachStatus(action==='cancel'?'Cancelling current work…':'Compaction queued.'),replyId,requiredRole:action!=='cancel'||parts.length?'admin':group?'manager':'user'};deps.agentControl.store.updateReply(replyId,'prepared',{target:replyTarget});}catch(e){deps.agentControl.store.updateReply(replyId,'unknown');throw e;}
    const result=action==='cancel'?deps.agentControl.cancel(a,{replyTarget}):deps.agentControl.requestCompact(a,{kind:'manual',replyTarget});
    if(result.status!=='accepted')await deps.controlReply?.(replyTarget,`Control request: ${result.status}.`);
    return true;
  }
  if (["status", "start", "stop", "clear"].includes(action)) {
    const t = parseTarget(parts, { star: ["stop", "clear"].includes(action) }),
      v = target(t);
    if (action === "status") {
      const { chat, a } = v;
      await send(
        `Agent: ${a?.agentId ?? "not created"}\nMode: ${chat.agentEnabled ? "enabled" : "disabled"}` +
          (a
            ? `\nStatus: ${agentStatus(a.agentId).status}\nQueue: ${agentStatus(a.agentId).queue ?? 0}/10${admin ? "\nModel: " + a.model : ""}`
            : "") +
          (group ? "\nHistory: retained" : ""),
      );
      return true;
    }
    if (action === "start" && !["current", "chat"].includes(t.kind))
      throw syntaxError("Use start [in CHAT_ID].");
    if (action === "clear") {
      await send(
        await clearContext(
          botId,
          v.chat?.chatId ?? m.chat.id,
          t.kind === "all" ? "*" : v.a?.agentId,
        ),
      );
      return true;
    }
    const records = t.kind === "all" ? v.map((a) => a.chatId) : [v.chat.chatId],
      results = [];
    for (const id of records)
      try {
        results.push(await setAgentState(botId, id, action === "start"));
      } catch (e) {
        results.push(`${id}: ${e.message}`);
      }
    await send(results.join("\n") || "No records");
    return true;
  }
  requireAdmin();
  if (action === "list") {
    if (parts.length > 1) throw syntaxError("Invalid range.");
    const records = db.sql
        .prepare(
          "SELECT agents.*,chats.name,chats.chatType,chats.json,chats.agentEnabled FROM agents JOIN chats USING(botId,chatId) WHERE botId=? ORDER BY createdAt,agentId",
        )
        .all(botId),
      [a, b] = range(parts[0]);
    await send(formatAgents(records.slice(a, b), a, records.length));
    return true;
  }
  if (action === "messages") {
    const r = pagination(parts);
    let direction;
    if (["from", "to"].includes(parts[0])) direction = parts.shift();
    if (direction && !parts.length) throw syntaxError("Specify filter target.");
    if (parts.length && parts.length !== 2)
      throw syntaxError("Specify agent AGENT_ID or chat CHAT_ID.");
    let kind = parts.shift() ?? "chat",
      id = parts.shift() ?? String(m.chat.id);
    if (parts.length || !["agent", "chat"].includes(kind))
      throw syntaxError("Invalid filter.");
    let a;
    if (kind === "chat") {
      if (!db.getChat(botId, Number(id))) throw syntaxError("Chat not found.");
      a = db.agent(botId, Number(id));
    } else {
      a = db.sql
        .prepare("SELECT * FROM agents WHERE botId=? AND agentId=?")
        .get(botId, id);
      if (!a) throw syntaxError("Agent not found.");
    }
    const records = a
      ? db.sql
          .prepare(
            "SELECT * FROM agent_messages WHERE botId=? ORDER BY date DESC,id DESC",
          )
          .all(botId)
          .filter((x) =>
            direction === "from"
              ? x.fromAgentId === a.agentId
              : direction === "to"
                ? x.toAgentId === a.agentId
                : x.fromAgentId === a.agentId || x.toAgentId === a.agentId,
          )
      : [];
    let output = page(
      records,
      r,
      (x) =>
        `${x.fromAgentId} → ${x.toAgentId} ${new Date(x.date).toISOString()}\n${x.text}`,
    );
    await send(
      output.length > 4000 ? output.slice(0, 3950) + "\n[truncated]" : output,
    );
    return true;
  }
  if (action === "models") {
    if (parts.length) throw syntaxError("No arguments allowed.");
    const models = await deps.models();
    let text = '', entities = [];
    for (const item of models) {
      const efforts = supportedEfforts(item);
      const prefix = item.model + (item.hidden ? ' (hidden)' : '') + ': ';
      let line = prefix + (efforts.join(', ') || 'unavailable');
      if (text.length + line.length + 1 > 3900) { text += '\n[truncated]'; break; }
      if (text) text += '\n';
      const offset = text.length;
      entities.push({type:'code',offset,length:item.model.length});
      const index = efforts.indexOf(item.defaultReasoningEffort);
      if (index >= 0) entities.push({type:'underline',offset:offset+prefix.length+efforts.slice(0,index).join(', ').length+(index ? 2 : 0),length:efforts[index].length});
      text += line;
    }
    await send({text:text || 'No models available.',entities});
    return true;
  }
  if (action === "model" || action === 'effort') {
    const set = parts[0] === "set";
    if (set) parts.shift();
    let catalog, targetParts=[], values=[];
    if (set) {
      catalog = await deps.models();
      if (parts[0] === 'in') targetParts = parts.splice(0,2);
      else if (['*','default'].includes(parts[0])) targetParts = parts.splice(0,1);
      else if (parts.length > 1 && db.sql.prepare('SELECT 1 FROM agents WHERE botId=? AND agentId=?').get(botId,parts[0])) {
        if (action === 'model' && catalog.some(x => x.model === parts[0])) throw syntaxError('Ambiguous target; use in CHAT_ID.');
        targetParts = parts.splice(0,1);
      }
      values = parts;
      if (values.length < 1 || values.length > (action === 'model' ? 2 : 1)) throw syntaxError('Invalid model or effort arguments.');
    } else targetParts = parts;
    const def = targetParts.length === 1 && targetParts[0] === 'default';
    let records;
    if (def) { const bot = db.getBot(botId); records = [{model:bot.defaultModel,effort:bot.defaultEffort}]; }
    else { const v = target(parseTarget(targetParts,{star:set})); records = Array.isArray(v) ? v : [v.a]; if (records.some(x=>!x)) throw syntaxError('Agent not found.'); }
    if (!set) { await send(records.map(a=>action === 'model' ? `Model: ${a.model}\nEffort: ${a.effort ?? 'unresolved'}` : `Effort: ${a.effort ?? 'unresolved'}`).join('\n')); return true; }
    if (action === 'model' && !catalog.some(x=>x.model===values[0])) throw syntaxError(`Model not available: ${values[0]}.`);
    if (!records.length) { await send('No agents found.'); return true; }
    const updates = records.map(a => {
      const model = action === 'model' ? values[0] : a.model;
      const entry = catalog.find(x=>x.model===model);
      if (!entry) throw syntaxError(`Model not available: ${model}.`);
      const requested = action === 'effort' ? values[0] : values[1] ?? a.effort;
      const effort = requested ?? selectModelPair(catalog,model,null)?.effort;
      if (!effort || !supportedEfforts(entry).includes(effort)) throw syntaxError(`Effort not supported for model ${model}${a.agentId ? ` (agent ${a.agentId})` : ''}.`);
      return {a,model,effort};
    });
    db.transaction(()=>{ for (const u of updates) {
      if (def) db.sql.prepare('UPDATE bots SET defaultModel=?,defaultEffort=? WHERE botId=?').run(u.model,u.effort,botId);
      else db.sql.prepare('UPDATE agents SET model=?,effort=? WHERE botId=? AND agentId=?').run(u.model,u.effort,botId,u.a.agentId);
    }});
    await send(`${action === 'model' ? 'Model and effort' : 'Effort'} saved for the next turn`);
    return true;
  }
  throw syntaxError("Unknown agent action.");
}
