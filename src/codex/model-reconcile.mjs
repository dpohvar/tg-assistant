import {selectModelPair} from './model-catalog.mjs';

export async function reconcileModelSettings({db, models, log = () => {}, onlyUnresolved = false, pending = []}) {
  const bots = db.sql.prepare('SELECT botId, defaultModel AS model, defaultEffort AS effort FROM bots').all();
  const agents = db.sql.prepare('SELECT botId, agentId, model, effort FROM agents').all();
  const catalog = await models();
  if (!Array.isArray(catalog) || !catalog.length) throw new Error('Model catalog unavailable.');
  let updated = 0, unresolved = 0;
  const changes = [], nextPending = [];
  db.transaction(() => {
    for (const row of [...bots, ...agents]) {
      const previouslyPending = pending.some(p => p.botId===row.botId && p.agentId===row.agentId && p.model===row.model && p.effort===row.effort);
      if (onlyUnresolved && row.effort !== null && !previouslyPending) continue;
      const current = row.agentId
        ? db.sql.prepare('SELECT model,effort FROM agents WHERE botId=? AND agentId=?').get(row.botId,row.agentId)
        : db.sql.prepare('SELECT defaultModel AS model,defaultEffort AS effort FROM bots WHERE botId=?').get(row.botId);
      if (!current || current.model !== row.model || current.effort !== row.effort) continue;
      const pair = selectModelPair(catalog,row.model,row.effort);
      if (!pair) { unresolved++; nextPending.push(row); continue; }
      if (pair.model === row.model && pair.effort === row.effort) continue;
      if (row.agentId) db.sql.prepare('UPDATE agents SET model=?,effort=? WHERE agentId=?').run(pair.model,pair.effort,row.agentId);
      else db.sql.prepare('UPDATE bots SET defaultModel=?,defaultEffort=? WHERE botId=?').run(pair.model,pair.effort,row.botId);
      changes.push({botId:row.botId, ...(row.agentId ? {agentId:row.agentId} : {target:'default'}), oldModel:row.model, oldEffort:row.effort, model:pair.model, effort:pair.effort});
      updated++;
    }
  });
  for (const change of changes) log(change);
  return {updated,unresolved,pending:nextPending};
}
