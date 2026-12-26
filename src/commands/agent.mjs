import {syntaxError} from './arguments.mjs';

// Former subcommands never take effect; they open the panel and name the button.
const press=button=>`Subcommands were replaced by buttons. Press “${button}”.`;
const hints={
  status:'',start:press('Turn on'),stop:press('Turn off'),clear:press('Clear'),cancel:press('Cancel work'),
  context:'Subcommands were replaced by buttons. See “Context”.',compact:press('Compact'),list:press('💬 All chats'),messages:press('Messages'),
  models:'Subcommands were replaced by buttons. See “Model”.',model:'Subcommands were replaced by buttons. Choose in “Model”.',effort:'Subcommands were replaced by buttons. Choose in “Effort”.',
};
export async function handleAgent({parts,db,botId,m,target,panels}){
  const old=Object.hasOwn(hints,parts[0]??'')?parts[0]:null;
  const find=id=>db.sql.prepare('SELECT chatId FROM agents WHERE botId=? AND agentId=?').get(botId,id);
  let selected;
  if(old)for(const part of parts.slice(1))selected??=find(part);
  else if(parts.length){
    if(parts.length>1)throw syntaxError('Use /agent [AGENT_ID].');
    selected=find(parts[0]);if(!selected)throw syntaxError('Agent not found.');
  }
  // Checks the local role and connects the caller's own private chat when it is new.
  if(!selected)target({kind:'current'});
  await panels.open(botId,m,{section:'agent',target:selected&&{chatId:selected.chatId},hint:old?hints[old]:''});
  return true;
}
