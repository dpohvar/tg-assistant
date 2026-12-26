import {syntaxError} from './arguments.mjs';

const hint=button=>`Subcommands were replaced by buttons. Press “${button}”.`;
const hints={list:'',show:'',retry:hint('Retry'),delete:hint('Delete')};
export async function handleTask({parts,db,botId,m,target,scheduler,panels}){
  const old=Object.hasOwn(hints,parts[0]??'')?parts[0]:null;
  const find=id=>{const task=scheduler.task(id);return task&&db.sql.prepare('SELECT chatId,? AS taskId FROM agents WHERE botId=? AND agentId=?').get(id,botId,task.agentId);};
  let selected;
  if(old)for(const part of parts.slice(1))selected??=find(part);
  else if(parts.length){
    if(parts.length>1)throw syntaxError('Use /task [TASK_ID].');
    selected=find(parts[0]);if(!selected)throw syntaxError('Task not found.');
  }
  if(!selected)target({kind:'current'});
  await panels.open(botId,m,{section:'task',target:selected&&{chatId:selected.chatId,taskId:selected.taskId},hint:old?hints[old]:''});
  return true;
}
