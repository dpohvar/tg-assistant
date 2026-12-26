import {syntaxError} from './arguments.mjs';

// Commands that only open a panel screen. Former subcommands never take effect; they
// open the matching screen and name the button that replaced them.
const press=button=>`Subcommands were replaced by buttons. Press “${button}”.`;
const OLD={
  chat:{info:'',list:press('💬 All chats'),leave:press('Leave')},
  triggers:{set:press('➕ Add')},
  user:{list:'',set:'Subcommands were replaced by buttons. Choose a role in “Role”.',delete:press('Delete')},
  owner:{set:press('Transfer ownership')},
  rules:{set:press('Replace')+' For a wiki file open it in /browse and press “Use as rules”.'},
};
const USAGE={chat:'Use /chat [CHAT_ID].',triggers:'Use /triggers.',user:'Use /user [USER_ID].',owner:'Use /owner.',rules:'Use /rules.'};
const TAKES_ID=new Set(['chat','user']);
export const panelSections=new Set(Object.keys(OLD));

export async function handlePanelSection({section,parts,botId,m,group,requireAdmin,target,panels}){
  if(section==='triggers'&&!group)throw syntaxError('This command is available only in a group.');
  if(['user','owner','rules'].includes(section))requireAdmin();
  if(['user','owner'].includes(section)&&group)throw syntaxError('This command is available only in a private chat.');
  const old=Object.hasOwn(OLD[section],parts[0]??'')?parts[0]:null;
  const word=old?parts[1]:parts[0],id=Number(word);let selected;
  if(!old&&(parts.length>1||parts.length&&!TAKES_ID.has(section)))throw syntaxError(USAGE[section]);
  // The local role is checked first and the caller's own private chat is connected.
  if(['chat','triggers'].includes(section))target({kind:'current'});
  if(TAKES_ID.has(section)&&word!==undefined){
    if(!Number.isSafeInteger(id)||id===0||section==='user'&&id<0){if(!old)throw syntaxError(USAGE[section]);}
    else if(section==='user')selected={userId:id};
    else{if(id!==m.chat.id)target({kind:'chat',id});selected={chatId:id};}
  }
  await panels.open(botId,m,{section,target:selected,hint:old?OLD[section][old]:''});
  return true;
}
