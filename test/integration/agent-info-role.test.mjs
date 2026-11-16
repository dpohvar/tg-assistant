import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../../src/storage/database.mjs';
import { createController } from '../../src/controller.mjs';
import { dynamicTools } from '../../src/codex/threads.mjs';

function fixture(t) {
  const db = openDatabase(':memory:');
  db.registerBot({botId:'b', telegramId:42, username:'bot', ownerId:1});
  db.registerBot({botId:'other', telegramId:43, username:'other', ownerId:9});
  for (const [id,role] of [[2,'admin'],[3,'manager'],[4,'user']]) db.setRole('b',id,role);
  db.setRole('other',5,'admin');
  const chats = [
    ...[1,2,3,4,5].map(id=>({id,type:'private',first_name:'Private'})),
    {id:-10,type:'group',title:'Group'},
    {id:-11,type:'supergroup',title:'Supergroup'},
    {id:-12,type:'channel',title:'Channel'},
  ];
  for (const chat of chats) db.saveChat('b',chat);
  const agents = new Map(chats.map(chat=>[chat.id,db.ensureAgent('b',chat.id)]));
  db.saveChat('other',{id:5,type:'private',first_name:'Other bot'});
  const foreign = db.ensureAgent('other',5);
  const calls=[],events=[];
  const telegram = {call:async (_bot,method,args)=>{
    calls.push(method);
    if (method==='getChat') return {...chats.find(c=>c.id===args.chat_id),role:'admin'};
    if (method==='getChatMemberCount') return 1;
    if (method==='getChatMember') return {status:'member'};
    throw Error(`Unexpected Telegram method: ${method}`);
  }};
  const c = createController({db,telegram,agent:{run:async (_scope,batch)=>{events.push(...batch);}}});
  const scope = id=>c.lifecycle.scope({botId:'b',chatId:id,agentId:agents.get(id).agentId});
  t.after(async()=>{c.close();await c.idle();db.close();});
  return {db,c,calls,events,agents,foreign,scope};
}

test('agent_info exposes private peer role without foreign IDs and omits it for public chats',async t=>{
  const f=fixture(t),ids=[1,2,3,4,5,-10,-11,-12].map(id=>f.agents.get(id).agentId);
  const result=await f.c.invoke(f.scope(-10),'agent_info',{agentIds:[...ids,'missing',f.foreign.agentId]});
  assert.deepEqual(result.agents.slice(0,5).map(a=>a.role),['owner','admin','manager','user',null]);
  for(const a of result.agents.slice(0,5)){
    assert.equal(a.chatType,'private');
    assert.equal(Object.hasOwn(a,'chatId'),false);
    assert.equal(Object.hasOwn(a,'userId'),false);
    assert.equal(Object.hasOwn(a,'id'),false);
  }
  for(const a of result.agents.slice(5,8)) assert.equal(Object.hasOwn(a,'role'),false);
  assert.equal(result.agents[8].error,'agent_not_found');
  assert.equal(result.agents[9].error,'agent_not_found');
  const own=await f.c.invoke(f.scope(2),'agent_info',{agentIds:[f.agents.get(2).agentId]});
  assert.equal(own.agents[0].chatId,2);
  assert.equal(own.agents[0].role,'admin');
});

test('agent_info resolves current role after changes, revocation and ownership transfer',async t=>{
  const f=fixture(t),lookup=async id=>(await f.c.invoke(f.scope(-10),'agent_info',{agentIds:[f.agents.get(id).agentId]})).agents[0].role;
  assert.equal(await lookup(2),'admin');
  f.db.setRole('b',2,'manager');
  assert.equal(await lookup(2),'manager');
  f.db.sql.prepare('DELETE FROM roles WHERE botId=? AND userId=?').run('b',2);
  assert.equal(await lookup(2),null);
  f.db.setRole('b',1,'admin');
  f.db.sql.prepare('UPDATE bots SET ownerId=? WHERE botId=?').run(2,'b');
  assert.equal(await lookup(1),'admin');
  assert.equal(await lookup(2),'owner');
  assert.equal(await lookup(5),null);
  assert.equal(f.calls.length,0,'private role lookup must not call Telegram');
});

test('recipient can resolve the role of a private agent_message sender without an ID',async t=>{
  const f=fixture(t),sender=f.agents.get(2),recipient=f.agents.get(-10);
  f.db.sql.prepare('UPDATE chats SET agentEnabled=1 WHERE botId=? AND chatId=?').run('b',-10);
  assert.deepEqual(await f.c.invoke(f.scope(2),'agent_message',{agentId:recipient.agentId,text:'request'}),{status:'queued'});
  await f.c.idle();
  const event=f.events.find(e=>e.eventType==='agent_message');
  assert.deepEqual(event.from,{agentId:sender.agentId});
  const result=await f.c.invoke(f.scope(-10),'agent_info',{agentIds:[event.from.agentId]});
  assert.equal(result.agents[0].role,'admin');
  assert.equal(Object.hasOwn(result.agents[0],'chatId'),false);
  assert.equal(Object.hasOwn(result.agents[0],'userId'),false);
});

test('agent_info tool description explains the fresh private role',()=>{
  const tool=dynamicTools.find(x=>x.name==='agent_info');
  assert.ok(tool);
  assert.match(tool.description,/private/i);
  assert.match(tool.description,/current|fresh/i);
  assert.match(tool.description,/role/i);
});
