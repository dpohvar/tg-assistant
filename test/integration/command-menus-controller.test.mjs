import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {openDatabase} from '../../src/storage/database.mjs';
import {createController} from '../../src/controller.mjs';
import {createCommandMenus} from '../../src/commands/menus.mjs';

const GROUP=-100,NOW=1_791_383_000_000;
function fixture(t,{menus}={}){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'command-menus-')),db=openDatabase(':memory:'),log=[],calls=[];
  db.registerBot({botId:'b',telegramId:42,username:'test',ownerId:1});db.setRole('b',2,'admin');db.setRole('b',3,'user');
  db.saveChat('b',{id:GROUP,type:'supergroup',title:'Group'});
  const telegram={call:async(botId,method,args)=>{
    if(/MyCommands$/.test(method))return new Promise(()=>{});
    calls.push({botId,method,args});return {message_id:900+calls.length,date:NOW/1000,chat:{id:args.chat_id}};
  }};
  const recorder=Object.fromEntries(['observe','rolesChanged','joined','migrated'].map(name=>[name,(...args)=>log.push([name,...args])]));
  const commandMenus=menus?.({db,telegram})??recorder;
  const controller=createController({db,telegram,agent:{run:async()=>{}},clock:()=>NOW,config:{serviceOwnerId:1,dataDir:root,botsDir:path.join(root,'bots')},commandMenus});
  t.after(async()=>{commandMenus.close?.();controller.close();await controller.idle();await commandMenus.idle?.();db.close();fs.rmSync(root,{recursive:true,force:true});});
  let id=1;
  const message=(from,text,chat={id:from,type:'private'},extra={})=>({message:{message_id:++id,date:NOW/1000,chat,from:{id:from,first_name:'U'},text,...extra}});
  return {db,log,calls,controller,message,of:name=>log.filter(entry=>entry[0]===name).map(entry=>entry.slice(1))};
}

test('role commands report changed users after the change is stored',async t=>{
  const f=fixture(t),run=text=>f.controller.receive('b',f.message(1,text));
  await run('/user set 7 manager');await run('/user delete 7');await run('/user set 1 user');await run('/user set 7 king');
  assert.deepEqual(f.of('rolesChanged'),[['b',[7]],['b',[7]]]);assert.equal(f.db.role('b',7),null);
});
test('child ownership transfer reports both owners; transfer to self reports nothing',async t=>{
  const f=fixture(t);
  await f.controller.receive('b',f.message(1,'/owner set 1'));assert.deepEqual(f.of('rolesChanged'),[]);
  await f.controller.receive('b',f.message(1,'/owner set 2'));
  assert.deepEqual(f.of('rolesChanged').map(([bot,ids])=>[bot,[...ids].sort()]),[['b',[1,2]]]);assert.equal(f.db.role('b',2),'owner');
});
test('master ownership assignment reports both owners; the same owner reports nothing',async t=>{
  const f=fixture(t);
  await f.controller.receive('master',f.message(1,'/bot owner set @test 1'));assert.deepEqual(f.of('rolesChanged'),[]);
  await f.controller.receive('master',f.message(1,'/bot owner set @test 7'));
  assert.deepEqual(f.of('rolesChanged').map(([bot,ids])=>[bot,[...ids].sort()]),[['b',[1,7]]]);
});
test('ordinary, ephemeral and command messages are observed once; strangers in private are not',async t=>{
  const f=fixture(t),chat={id:GROUP,type:'supergroup'};
  await f.controller.receive('b',f.message(2,'hello',chat));
  await f.controller.receive('b',f.message(2,'/agent status',chat,{message_id:0,ephemeral_message_id:5,receiver_user:{id:42}}));
  await f.controller.receive('b',f.message(3,'/help'));
  await f.controller.receive('b',f.message(99,'/help'));
  assert.deepEqual(f.of('observe').map(([bot,m])=>[bot,m.chat.id,m.from.id]),[['b',GROUP,2],['b',GROUP,2],['b',3,3]]);
});
test('an authorized addition is reported, an unauthorized one is not',async t=>{
  const f=fixture(t),added=(from,id)=>f.controller.receive('b',{my_chat_member:{chat:{id,type:'supergroup',title:'New'},from:{id:from},new_chat_member:{status:'member'}}});
  await added(2,-200);await added(3,-300);
  assert.deepEqual(f.of('joined'),[['b',-200]]);
});
test('group migration reports the old and new chat IDs',async t=>{
  const f=fixture(t);f.db.saveChat('b',{id:-7,type:'group',title:'Old'});
  await f.controller.receive('b',f.message(2,undefined,{id:-7,type:'group'},{migrate_to_chat_id:-1007}));
  assert.deepEqual(f.of('migrated'),[['b',-7,-1007]]);
});
test('commands are answered while a menu request hangs',{timeout:10000},async t=>{
  const f=fixture(t,{menus:({db,telegram})=>createCommandMenus({db,telegram,now:()=>NOW})});
  await f.controller.receive('b',f.message(1,'/agent status'));
  assert(f.calls.some(c=>c.method==='sendMessage'&&c.args.chat_id===1));
});
test('a controller without the service makes no menu calls',async t=>{
  const db=openDatabase(':memory:'),methods=[];db.registerBot({botId:'b',telegramId:42,username:'test',ownerId:1});
  const controller=createController({db,telegram:{call:async(_b,method)=>{methods.push(method);return {message_id:1,chat:{id:1}};}},agent:{run:async()=>{}},clock:()=>NOW,config:{}});
  t.after(async()=>{controller.close();await controller.idle();db.close();});
  await controller.receive('b',{message:{message_id:1,date:NOW/1000,chat:{id:1,type:'private'},from:{id:1},text:'/help'}});
  assert(methods.length);assert(!methods.some(m=>/MyCommands$/.test(m)));
});
