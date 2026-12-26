import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../../src/storage/database.mjs';
import {createController} from '../../src/controller.mjs';
import {withPanels} from '../helpers/panel.mjs';
function fixture(t){const db=openDatabase(':memory:');db.registerBot({botId:'b',telegramId:42,username:'bot',ownerId:1});for(const id of [1,2,3])db.saveChat('b',{id,type:'private',first_name:'User'+id});db.setRole('b',2,'manager');db.setRole('b',3,'user');db.saveChat('b',{id:-1,type:'supergroup',title:'Friends'});const replies=[],calls=[],runs=[],ui=withPanels({call:async(b,method,args)=>{calls.push(method);if(method==='sendMessage')replies.push(args);return{};}});const c=createController({db,agent:{run:async(s,e)=>runs.push([s,e]),models:async()=>[{model:'m1',defaultReasoningEffort:'low',supportedReasoningEfforts:[{reasoningEffort:'low'}]},{model:'m2',defaultReasoningEffort:'low',supportedReasoningEfforts:[{reasoningEffort:'low'}]}],deleteSession:async()=>{}},telegram:ui.telegram});t.after(async()=>{c.close();await c.idle();db.close();});const send=(text,user=1,id=1)=>c.receive('b',{message:{message_id:100,date:1,from:{id:user},chat:{id,type:id<0?'supergroup':'private'},text}});return{db,c,ui,replies,calls,runs,send};}
test('structured commands reject aliases, filter help, and authorize explicit targets',async t=>{
 const f=fixture(t);await f.ui.command(f.c,'Turn on',{user:2,chat:-1});const a=f.db.agent('b',-1),own=f.db.ensureAgent('b',1);assert.ok(a);
 await f.send('/agent',2,-1);assert.match(f.ui.text(),/Enabled/);assert.doesNotMatch(f.ui.text(),/Model/);
 await f.send('/agent '+own.agentId,2,-1);assert.match(f.replies.at(-1).text,/Access denied/);
 await f.send('/help',3,3);assert.doesNotMatch(f.replies.at(-1).text,/agent model|user set|git setup/);
 await f.send('/clear',1);assert.match(f.replies.at(-1).text,/Unknown command.*\n\/help/s);
 await f.ui.command(f.c,'m2',{command:'/agent '+a.agentId});assert.equal(f.db.agent('b',-1).model,'m2');assert.equal(f.db.getChat('b',-1).agentEnabled,1);
});
test('task bulk operates in one chat, retries coalesce, and disabled retries do not start',async t=>{
 const f=fixture(t);await f.ui.command(f.c,'Turn on',{user:2,chat:-1});const a=f.db.agent('b',-1),other=f.db.ensureAgent('b',1);
 const make=agent=>f.c.scheduler.schedule(agent,{description:'test',text:'test',at:'2099-01-01T00:00:00Z'});const x=make(a),y=make(a),z=make(other);
 await f.ui.command(f.c,'Turn off',{user:2,chat:-1});await f.c.idle();f.c.scheduler.fire(x.taskId,Date.now());await f.send('/task',2,-1);assert.equal(f.db.getChat('b',-1).agentEnabled,0);assert.equal(f.ui.find('Retry all').callback_data,undefined);assert.match(f.ui.text(),/agent is off/);
 await f.ui.command(f.c,'Delete all',{user:2,chat:-1,command:'/task'});assert.equal(f.c.scheduler.task(x.taskId),undefined);assert.equal(f.c.scheduler.task(y.taskId),undefined);assert.ok(f.c.scheduler.task(z.taskId));
});
test('ownership transfer demotes previous owner and requires an authorized successor',async t=>{
 const f=fixture(t);await f.send('/owner set 99');assert.equal(f.db.getBot('b').ownerId,1);await f.send('/owner set 3');assert.equal(f.db.getBot('b').ownerId,3);assert.equal(f.db.role('b',1),'admin');await f.send('/owner set 2',1);assert.equal(f.db.getBot('b').ownerId,3);
});

test('unknown targets and extra arguments fail with section help',async t=>{const f=fixture(t);for(const text of ['/agent a123','/agent a b','/task t123','/task a b']){await f.send(text);assert.match(f.replies.at(-1).text,/\/help (agent|task)/);}});
