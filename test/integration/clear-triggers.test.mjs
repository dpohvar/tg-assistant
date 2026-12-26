import {waitFor} from '../helpers/wait-for.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTriggers, matchesTrigger } from '../../src/telegram/triggers.mjs';
import {openDatabase} from '../../src/storage/database.mjs';
import {createController} from '../../src/controller.mjs';
import {withPanels} from '../helpers/panel.mjs';
test('literal triggers use Unicode letter boundaries and exact internal spacing',()=>{
 const list=normalizeTriggers(['Артём','АРТЁМ','добрый помощник']);assert.equal(list.length,2);
 for(const text of ['Артём!','мой_АРТЁМ','Артём123','🙂Артём','Артёмка, Артём!'])assert.equal(matchesTrigger(text,list),true,text);
 for(const text of ['Артёмка','суперАртём','Артем','добрый  помощник'])assert.equal(matchesTrigger(text,list),false,text);
 assert.throws(()=>normalizeTriggers(['a']));assert.throws(()=>normalizeTriggers(Array.from({length:201},(_,i)=>'t'+i)));
});
function setup(t,agent){const db=openDatabase(':memory:');db.registerBot({botId:'b',telegramId:42,username:'bot',ownerId:1});db.saveChat('b',{id:1,type:'private'});db.saveChat('b',{id:-1,type:'group',title:'Group'});db.ensureAgent('b',-1);db.setRole('b',2,'manager');const a=db.ensureAgent('b',1);db.sql.prepare('UPDATE agents SET threadRulesVersion=1,threadId=?,notes=? WHERE agentId=?').run('old','keep',a.agentId);const replies=[],ui=withPanels({call:async(_b,method,args)=>{if(method==='sendMessage')replies.push(args);return{};}});const c=createController({db,agent,telegram:ui.telegram});t.after(async()=>{c.close();await c.idle();db.close();});return{db,a,c,ui,replies,send:(id,text,chatId=1,userId=1)=>c.receive('b',{message:{message_id:id,date:1791383000,chat:{id:chatId,type:chatId>0?'private':'group'},from:{id:userId},text}})};}
test('clear waits for root and background, preserves queue and identity',async t=>{
 let finishRoot,finishChild;const root=new Promise(r=>finishRoot=r),child=new Promise(r=>finishChild=r);const batches=[],deleted=[];
 const f=setup(t,{run:async(s,e)=>{batches.push(e);if(batches.length===1){await root;return{settled:child};}},deleteSession:async(id,thread)=>deleted.push([id,thread])});
 t.after(()=>{finishRoot();finishChild();});
 await f.send(1,'hello');await waitFor(()=>batches.length===1);await f.ui.command(f.c,'Clear');await f.send(3,'queued');
 assert.equal(deleted.length,0);finishRoot();await new Promise(r=>setImmediate(r));assert.equal(deleted.length,0);assert.equal(batches.length,1);
 finishChild();await f.c.idle();assert.equal(deleted.length,1);assert.equal(batches.length,2);assert.equal(batches[1][0].messageId,3);
 const current=f.db.agent('b',1);assert.equal(current.agentId,f.a.agentId);assert.equal(current.notes,'keep');assert.equal(current.threadId,null);
});
test('a trigger activates loud mode and a manager clears the group context',async t=>{
 const batches=[];const f=setup(t,{run:async(s,e)=>batches.push(e),deleteSession:async()=>{}});
 f.db.sql.prepare('UPDATE chats SET triggers=? WHERE chatId=-1').run(JSON.stringify(['Артём']));await f.send(2,'Артём, привет',-1,2);await f.c.idle();assert.equal(batches.length,1);
 await f.send(3,'ещё вопрос',-1,2);await f.c.idle();assert.equal(batches.length,2);
 await f.ui.command(f.c,'Clear',{user:2,chat:-1});assert.match(f.ui.text(),/Context cleared/);
});

test('clear all is bot-scoped and pending resets recover after restart',async t=>{
 const deleted=[];const f=setup(t,{run:async()=>{},deleteSession:async id=>deleted.push(id)});
 const group=f.db.ensureAgent('b',-1);f.db.registerBot({botId:'other',telegramId:99,username:'other',ownerId:1});f.db.saveChat('other',{id:1,type:'private'});const foreign=f.db.ensureAgent('other',1);
 await f.ui.command(f.c,'All chats');await f.ui.press(f.c,'Clear all');await f.ui.press(f.c,'Confirm');await f.c.idle();assert.deepEqual(new Set(deleted),new Set([f.a.agentId,group.agentId]));assert.equal(deleted.includes(foreign.agentId),false);
 f.c.close();await f.c.idle();
 f.db.sql.prepare('UPDATE agents SET contextResetPending=1,threadId=? WHERE agentId=?').run('restart-thread',f.a.agentId);
 const recovered=[];const c=createController({db:f.db,agent:{deleteSession:async(id,thread)=>recovered.push([id,thread])},telegram:{call:async()=>({})}});
 await c.idle();assert.deepEqual(recovered,[[f.a.agentId,'restart-thread']]);assert.equal(f.db.agent('b',1).contextResetPending,0);c.close();await c.idle();
});
test('triggers persist across message updates',async t=>{
 const f=setup(t,{run:async()=>{}});f.db.sql.prepare('UPDATE chats SET triggers=? WHERE chatId=-1').run(JSON.stringify(['Бот']));
 await f.send(3,'Бот, привет',-1,2);await f.c.idle();assert.deepEqual(JSON.parse(f.db.getChat('b',-1).triggers),['Бот']);
});

test('failed clear retains queued events and can be retried without losing them',async t=>{
 let attempts=0;const batches=[];const f=setup(t,{run:async(s,e)=>batches.push(e),deleteSession:async()=>{if(++attempts===1)throw new Error('temporary');}});
 await f.ui.command(f.c,'Clear');assert.match(f.ui.text(),/could not be cleared/);assert.equal(f.db.agent('b',1).contextResetPending,1);
 await f.send(2,'queued after error');await f.c.idle();assert.equal(batches.length,0);
 await f.ui.command(f.c,'Clear');await f.c.idle();assert.equal(attempts,2);assert.equal(batches.length,1);assert.equal(batches[0][0].messageId,2);
});
