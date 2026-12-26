import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {openDatabase} from '../../src/storage/database.mjs';
import {createController} from '../../src/controller.mjs';
import {CodexAgent} from '../../src/codex/threads.mjs';
import {RpcProcess} from '../../src/codex/rpc.mjs';
import {waitFor} from '../helpers/wait-for.mjs';

test('resume skips saved turns and gets five minutes; other requests keep the default limit',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'session-resume-')),db=openDatabase(':memory:');
  db.registerBot({botId:'b',telegramId:42,username:'bot',ownerId:1});db.saveChat('b',{id:1,type:'private'});db.saveChat('b',{id:2,type:'private'});
  const seen=[],original=RpcProcess.prototype.request;
  t.mock.method(RpcProcess.prototype,'request',function(method,params,timeout){seen.push({method,params,timeout});return original.call(this,method,params,timeout);});
  const agent=new CodexAgent({db,config:{botsDir:root,codexHome:root,codexExecutable:process.execPath,defaultTimezone:'UTC'},spawnArgs:[path.resolve('test/fixtures/codex-server.mjs'),'normal']});
  t.after(async()=>{await agent.close();db.close();fs.rmSync(root,{recursive:true,force:true});});
  const saved=db.ensureAgent('b',1),fresh=db.ensureAgent('b',2);
  db.sql.prepare('UPDATE agents SET threadId=?,threadRulesVersion=(SELECT rulesVersion FROM bots WHERE botId=?) WHERE agentId=?').run('saved-thread','b',saved.agentId);
  await agent.session({botId:'b',chatId:1,agentId:saved.agentId},async()=>({}));
  await agent.session({botId:'b',chatId:2,agentId:fresh.agentId},async()=>({}));
  const resume=seen.find(x=>x.method==='thread/resume'),start=seen.find(x=>x.method==='thread/start');
  assert.equal(resume.params.excludeTurns,true);assert.equal(resume.timeout,300000);
  assert.equal(Object.hasOwn(start.params,'excludeTurns'),false);assert.equal(start.timeout,undefined);
  assert(seen.filter(x=>x!==resume).every(x=>x.timeout===undefined||x.timeout<=30000));
});

for(const [name,error,expected] of [
  ['an unexpected failure',new Error('PRIVATE detail'),'The agent could not respond. Waiting messages were dropped; please send them again.'],
  ['a session that opens too slowly',Object.assign(new Error('PRIVATE detail'),{code:'codex_rpc_timeout',diagnostic:{rpcMethod:'thread/resume',stage:'thread_resume'}}),"The agent's saved session took too long to open. Waiting messages were dropped; please send them again."],
])test(`the chat gets a clear notice after ${name}`,async t=>{
  const db=openDatabase(':memory:');db.registerBot({botId:'b',telegramId:42,username:'bot',ownerId:1});db.saveChat('b',{id:1,type:'private'});db.ensureAgent('b',1);
  const sent=[],c=createController({db,agent:{run:async()=>{throw error;}},telegram:{call:async(_b,m,a)=>{if(m==='sendMessage')sent.push(a.text);return {};}}});
  t.after(async()=>{c.close();await c.idle();db.close();});
  await c.receive('b',{message:{message_id:1,date:1,chat:{id:1,type:'private'},from:{id:1},text:'hello'}});await waitFor(()=>sent.length);await c.idle();
  assert.deepEqual(sent,[expected]);
});

test('a failed scheduled action is reported in English and points to its task',async t=>{
  const db=openDatabase(':memory:');db.registerBot({botId:'b',telegramId:42,username:'bot',ownerId:1});db.saveChat('b',{id:1,type:'private'});const a=db.ensureAgent('b',1);
  const sent=[],c=createController({db,agent:{run:async()=>{throw new Error('boom');}},telegram:{call:async(_b,m,x)=>{if(m==='sendMessage')sent.push(x.text);return {};}}});
  t.after(async()=>{c.close();await c.idle();db.close();});
  const {taskId}=c.scheduler.schedule(a,{description:'Проверка',text:'do',at:'2099-01-01T00:00:00Z'});c.scheduler.fire(taskId,Date.UTC(2026,0,1));await c.idle();
  const notice=sent.find(x=>x.includes(taskId));assert.match(notice,/^Scheduled task failed\.\nПроверка\n/);assert.match(notice,/Missed: 1 since 2026-01-01T00:00:00\.000Z/);
  assert(notice.endsWith(`/task ${taskId}`));assert.doesNotMatch(notice,/\/task (retry|delete)/);
});
