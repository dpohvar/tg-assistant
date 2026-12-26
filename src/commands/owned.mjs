import {parseTarget,pagination} from './contract.mjs';
import {syntaxError} from './arguments.mjs';

// /ws and /widget open the records of one chat's agent.
const press=button=>`Subcommands were replaced by buttons. Press “${button}”.`;
const SPEC={
  ws:{key:'socket',usage:'Use /ws [CONNECTION_ID].',missing:'WebSocket not found.',old:{list:'',close:press('Close'),delete:press('Delete')}},
  widget:{key:'widget',usage:'Use /widget [WIDGET_ID].',missing:'Widget not found.',old:{list:'',show:press('Details'),delete:press('Delete')}},
};
export const ownedSections=new Set(Object.keys(SPEC));

export async function handleOwned({section,parts,botId,m,requireAdmin,target,panels,db,websockets,widgets}){
  requireAdmin();
  if(botId==='master')throw syntaxError(section==='ws'?'WebSockets are available only for child bots.':'Widgets are available only for child bots.');
  if(section==='widget'&&!widgets)throw syntaxError('Widget storage is not configured.');
  const {key,usage,missing,old}=SPEC[section],[word,...rest]=parts,former=Object.hasOwn(old,word??'');
  target({kind:'current'});
  const open=(where,hint='')=>panels.open(botId,m,{section,target:where,hint});
  const record=id=>{const r=section==='ws'?websockets?.records.get(id):widgets.store.get(id),owner=r?.scope??r;if(owner?.botId!==botId)throw syntaxError(missing);return {[key]:id,chatId:db.sql.prepare('SELECT chatId FROM agents WHERE agentId=?').get(owner.agentId).chatId};};
  if(!former){if(rest.length)throw syntaxError(usage);await open(word===undefined?undefined:record(word));return true;}
  const all=word==='delete'&&rest[0]==='*';if(all)rest.shift();
  if(word==='list')pagination(rest);
  if(word==='list'||all){
    if(rest.length===1&&rest[0]==='all'){await open({owners:true});return true;}
    const selector=rest[0]==='agent'?rest.slice(1):rest;
    await open({chatId:target(parseTarget(selector)).chat.chatId},all?press('Delete all'):old[word]);return true;
  }
  if(rest.length!==1)throw syntaxError(usage);
  await open(record(rest[0]),old[word]);return true;
}
