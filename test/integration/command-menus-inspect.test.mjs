import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../../src/storage/database.mjs';
import {inspectMenus} from '../manual/command-menus-inspect.mjs';

function fixture(t,{recorded=true}={}){
  const db=openDatabase(':memory:');t.after(()=>db.close());
  db.registerBot({botId:'b',telegramId:42,username:'test',ownerId:1});db.setRole('b',2,'admin');
  db.saveChat('b',{id:-100,type:'supergroup',title:'Group'});db.saveChat('b',{id:-5,type:'channel',title:'News'});
  if(recorded)db.sql.prepare("INSERT INTO command_menus VALUES('b','chat_member',-100,2,NULL)").run();
  else db.sql.exec('DROP TABLE command_menus');
  const lists=new Map(),methods=new Set(),failing=new Set();
  const key=(botId,{type,chat_id='',user_id=''},language)=>[botId,type,chat_id,user_id,language].join(':');
  const telegram={async call(botId,method,{scope,language_code}){
    methods.add(method);if(failing.has(scope.type))throw Object.assign(new Error('secret detail'),{code:'telegram_api_error'});
    return lists.get(key(botId,scope,language_code))??[];
  }};
  return {lists,methods,failing,run:()=>inspectMenus({sql:db.sql,telegram,serviceOwnerId:1})};
}
test('a database without the menu table still reports stale group lists',async t=>{
  const f=fixture(t,{recorded:false});f.lists.set('b:chat:-100::ru',[{command:'old'},{command:'older'}]);
  assert.deepEqual(await f.run(),[{botId:'b',scope:'chat',chatId:-100,language:'ru',commands:['old','older']}]);
  assert.deepEqual([...f.methods],['getMyCommands']);
});
test('broad, private, recorded member and master lists are reported',async t=>{
  const f=fixture(t),list=[{command:'help'}];
  for(const key of ['b:default:::','b:chat:2::','b:chat_member:-100:2:','master:chat:1::'])f.lists.set(key,list);
  const result=await f.run();
  assert.deepEqual(result.map(r=>[r.botId,r.scope,r.chatId,r.userId]).sort(),[
    ['b','chat',2,undefined],['b','chat_member',-100,2],['b','default',undefined,undefined],['master','chat',1,undefined]].sort());
});
test('a failed scope reports its code without details and scanning continues',async t=>{
  const f=fixture(t);f.failing.add('default');f.lists.set('b:all_group_chats:::',[{command:'help'}]);
  const result=await f.run();
  assert(result.some(r=>r.scope==='default'&&r.error==='telegram_api_error'));assert(result.some(r=>r.scope==='all_group_chats'));
  assert(!JSON.stringify(result).includes('secret'));
});
