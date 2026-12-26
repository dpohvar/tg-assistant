import {selectModelPair,supportedEfforts} from '../codex/model-catalog.mjs';

const fail=message=>{throw Object.assign(new Error(message),{safe:true});};
function records({db,botId,agentIds,useDefault}){
  if(useDefault){const bot=db.getBot(botId);return [{model:bot.defaultModel,effort:bot.defaultEffort}];}
  return agentIds.map(id=>db.sql.prepare('SELECT * FROM agents WHERE botId=? AND agentId=?').get(botId,id)).filter(Boolean);
}
// Applies to the next turn. All targets change together or none does.
function save({db,botId,useDefault},updates){
  if(!updates.length)fail('Agent not found.');
  db.transaction(()=>{for(const u of updates){
    if(useDefault)db.sql.prepare('UPDATE bots SET defaultModel=?,defaultEffort=? WHERE botId=?').run(u.model,u.effort,botId);
    else db.sql.prepare('UPDATE agents SET model=?,effort=? WHERE botId=? AND agentId=?').run(u.model,u.effort,botId,u.agentId);
  }});
}
export function changeModel(options){
  const {catalog,model}=options;
  if(!catalog.some(x=>x.model===model))fail(`Model not available: ${model}.`);
  let adjusted=0;
  const updates=records(options).map(a=>{
    // Keeps a supported effort, otherwise takes the one recommended for this model.
    const pair=selectModelPair(catalog.filter(x=>x.model===model),model,a.effort);
    if(!pair)fail(`Model ${model} has no available effort.`);
    if(a.effort&&pair.effort!==a.effort)adjusted++;
    return {agentId:a.agentId,...pair};
  });
  save(options,updates);return {changed:updates.length,adjusted,effort:updates[0].effort};
}
export function changeEffort(options){
  const {catalog,effort}=options;
  const updates=records(options).map(a=>{
    const entry=catalog.find(x=>x.model===a.model);
    if(!entry)fail(`Model not available: ${a.model}.`);
    if(!supportedEfforts(entry).includes(effort))fail(`Effort ${effort} is not supported by ${a.model}. Nothing was changed.`);
    return {agentId:a.agentId,model:a.model,effort};
  });
  save(options,updates);return {changed:updates.length};
}
