// Read-only report of the command lists Telegram currently serves.
// node test/manual/command-menus-inspect.mjs CONFIG
// Opens the database read-only, never migrates it, and calls only getMyCommands.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {createTelegram} from '../../src/telegram/api.mjs';
import {loadConfig} from '../../src/config.mjs';

const LANGUAGES=['','en','ru'],BROAD=['default','all_private_chats','all_chat_administrators','all_group_chats'];

export async function inspectMenus({sql,telegram,serviceOwnerId}){
  const recorded=!!sql.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='command_menus'").get();
  const inspect=async botId=>{
    const scopes=BROAD.map(type=>({type})),result=[];
    if(botId==='master')scopes.push({type:'chat',chat_id:serviceOwnerId});
    else{
      const users=new Set([sql.prepare('SELECT ownerId FROM bots WHERE botId=?').get(botId).ownerId,...sql.prepare('SELECT userId FROM roles WHERE botId=?').all(botId).map(r=>r.userId)]);
      for(const chat_id of users)scopes.push({type:'chat',chat_id});
      for(const {chatId:chat_id} of sql.prepare("SELECT chatId FROM chats WHERE botId=? AND chatType IN ('group','supergroup')").all(botId))scopes.push({type:'chat',chat_id},{type:'chat_administrators',chat_id});
      if(recorded)for(const r of sql.prepare("SELECT chatId,userId FROM command_menus WHERE botId=? AND scope='chat_member'").all(botId))scopes.push({type:'chat_member',chat_id:r.chatId,user_id:r.userId});
    }
    for(const scope of scopes)await Promise.all(LANGUAGES.map(async language_code=>{
      const entry={botId,scope:scope.type,...(scope.chat_id?{chatId:scope.chat_id}:{}),...(scope.user_id?{userId:scope.user_id}:{}),language:language_code||'any'};
      try{const commands=await telegram.call(botId,'getMyCommands',{scope,language_code},{signal:AbortSignal.timeout(10000)});if(commands.length)result.push({...entry,commands:commands.map(c=>c.command)});}
      catch(error){result.push({...entry,error:error?.code??'internal_error'});}
    }));
    return result;
  };
  // Bots have separate Telegram limits, so they are read side by side.
  const bots=['master',...sql.prepare('SELECT botId FROM bots ORDER BY botId').all().map(r=>r.botId)];
  return (await Promise.all(bots.map(inspect))).flat();
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  if(!process.argv[2])throw new Error('Controller configuration path required.');
  const config=loadConfig(process.argv[2]),sql=new DatabaseSync(path.join(config.dataDir,'controller.sqlite'),{readOnly:true,timeout:5000});
  const initial=new Map((config.initialBots??[]).map(bot=>[bot.botId,bot.tokenFile]));
  const getToken=botId=>{
    const file=botId==='master'?config.masterTokenFile:initial.get(botId)??sql.prepare('SELECT secretRef FROM bots WHERE botId=?').get(botId)?.secretRef;
    return file?fs.readFileSync(file,'utf8').trim():null;
  };
  try{for(const line of await inspectMenus({sql,telegram:createTelegram({getToken}),serviceOwnerId:config.serviceOwnerId}))console.log(JSON.stringify(line));}
  finally{sql.close();}
}
