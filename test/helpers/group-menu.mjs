import {menuFor} from '../../src/commands/registry.mjs';

// Manual harnesses run without the menu service. They back up and restore exactly
// these scopes, so they publish the full administrator menu to them directly.
export async function registerGroupCommands({telegram,botId}){
  const commands=menuFor({role:'admin',group:true});
  for(const type of ['all_group_chats','all_chat_administrators'])for(const language_code of ['','en','ru'])
    await telegram.call(botId,'setMyCommands',{scope:{type},language_code,commands});
}
