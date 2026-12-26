import test from 'node:test';
import assert from 'node:assert/strict';
import {panelFixture,GROUP} from '../helpers/control-panel.mjs';

function setup(t){
  const f=panelFixture(t);let n=0;
  const add=(chat,description,extra={})=>{const agentId=f.db.ensureAgent('b',chat).agentId,id='w'+(++n);
    f.c.websockets.records.set(id,{connectionId:id,scope:{botId:'b',chatId:chat,agentId},description,origin:'wss://feed.test',url:'wss://feed.test/?token=canary',status:'open',openedAt:Date.UTC(2026,11,26,14,3),receivedBytes:2048,sentBytes:10,buffer:[{}, {}],queuedBytes:300,serial:0,files:{size:()=>0,remove(){}},socket:{terminate(){}},...extra});return id;};
  return {...f,add,state:id=>f.c.websockets.records.get(id)?.status};
}

test('/ws shows this chat and a card without the full address',async t=>{
  const f=setup(t);await f.send('/ws');assert.match(f.text(),/🌐 WebSocket · This chat/);assert.match(f.text(),/No connections/);
  const id=f.add(1,'Price feed');f.add(1,'Old stream',{status:'closed',closedAt:Date.now(),buffer:[]});f.add(GROUP,'Group feed');
  await f.send('/ws');assert.match(f.text(),/🟢 Price feed\].*2 queued/);assert.match(f.text(),/⚪ Old stream\].*closed/);assert.doesNotMatch(f.text(),/Group feed/);
  await f.press('Price feed');assert.match(f.text(),/Server \| wss:\/\/feed.test/);assert.match(f.text(),/Opened \| 2026-12-26 14:03 UTC/);assert.match(f.text(),/Queue \| 2 messages · 300 B/);assert.match(f.text(),new RegExp(id));assert.equal(JSON.stringify(f.calls).includes('canary'),false);
});

test('closing and deleting ask first, and a closed connection can only be deleted',async t=>{
  const f=setup(t),id=f.add(1,'Feed');await f.send('/ws '+id);await f.press('Close');assert.match(f.text(),/one hour/);await f.press('Cancel');assert.equal(f.state(id),'open');
  await f.press('Close');await f.press('Confirm');assert.equal(f.state(id),'closed');assert.equal(f.has('Close'),false);await f.press('Delete');await f.press('Confirm');assert.equal(f.state(id),undefined);assert.match(f.text(),/WebSocket · This chat/);
});

test('other chats lists only chats with connections and leads back',async t=>{
  const f=setup(t);f.add(GROUP,'Group feed');await f.send('/ws');await f.press('Other chats');assert.match(f.text(),/Семья <b>\].*1/);assert.doesNotMatch(f.text(),/User 2/);
  await f.press('Семья');assert.match(f.text(),/Group feed/);await f.press('Group feed');await f.press('↩️');await f.press('↩️');await f.press('↩️');assert.match(f.text(),/WebSocket · This chat/);
});

test('roles, foreign IDs, vanished records and former subcommands are safe',async t=>{
  const f=setup(t),id=f.add(1,'Feed');await f.send('/ws',{user:3,chat:GROUP});assert.match(f.lastText(),/Access denied/);await f.send('/ws nope');assert.match(f.lastText(),/not found/);
  for(const word of ['close','delete']){await f.send(`/ws ${word} ${id}`);assert.equal(f.state(id),'open');assert.match(f.text(),new RegExp(`Press “${word==='close'?'Close':'Delete'}”`));}
  await f.send('/ws '+id);f.c.websockets.records.delete(id);await f.press('🔄');assert.match(f.text(),/no longer exists/);
  await f.send('/ws list in '+GROUP);assert.match(f.text(),/WebSocket · Семья/);
});
