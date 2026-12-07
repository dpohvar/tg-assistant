import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../../src/storage/database.mjs';
import {createController} from '../../src/controller.mjs';
import {listModels} from '../../src/codex/model-catalog.mjs';
import {reconcileModelSettings} from '../../src/codex/model-reconcile.mjs';

function fixture(t) {
 const db=openDatabase(':memory:');db.registerBot({botId:'b',telegramId:42,username:'bot',ownerId:1,defaultModel:'m1',defaultEffort:'low'});
 db.saveChat('b',{id:1,type:'private'});db.saveChat('b',{id:2,type:'private'});db.setRole('b',2,'user');
 db.ensureAgent('b',1);db.ensureAgent('b',2);
 const replies=[];
 const catalog=[{model:'m1',defaultReasoningEffort:'low',supportedReasoningEfforts:[{reasoningEffort:'low'},{reasoningEffort:'high'}]}, {model:'m2',isDefault:true,defaultReasoningEffort:'medium',supportedReasoningEfforts:[{reasoningEffort:'medium'}]}, {model:'hidden-model',hidden:true,defaultReasoningEffort:'low',supportedReasoningEfforts:[{reasoningEffort:'low'},{reasoningEffort:'high'}]}];
 const models=()=>listModels({request:async(_method,params)=>({data:catalog.filter(m=>params.includeHidden||!m.hidden)})});
 const c=createController({db,agent:{run:async()=>{},models,deleteSession:async()=>{}},telegram:{call:async(_b,m,a)=>{if(m==='sendMessage')replies.push(a);return{};}}});
 t.after(async()=>{c.close();await c.idle();db.close()});
 const send=async(text,user=1)=>c.receive('b',{message:{message_id:100,date:1,from:{id:user},chat:{id:user,type:'private'},text}});
 return {db,replies,send,models};
}
test('hidden models are labeled, selectable and retained at startup',async t=>{
 const f=fixture(t);
 await f.send('/agent models');const reply=f.replies.at(-1);
 assert.match(reply.text,/hidden-model \(hidden\): low, high/);
 assert.ok(reply.entities.some(x=>x.type==='code'&&reply.text.slice(x.offset,x.offset+x.length)==='hidden-model'));
 const position=reply.text.indexOf('hidden-model');
 assert.ok(reply.entities.some(x=>x.type==='underline'&&x.offset>position&&reply.text.slice(x.offset,x.offset+x.length)==='low'));
 await f.send('/agent model set hidden-model high');
 assert.deepEqual([f.db.agent('b',1).model,f.db.agent('b',1).effort],['hidden-model','high']);
 await reconcileModelSettings({db:f.db,models:f.models,log:()=>{}});
 assert.deepEqual([f.db.agent('b',1).model,f.db.agent('b',1).effort],['hidden-model','high']);
});
test('model and effort commands store compatible pairs and report them',async t=>{
 const f=fixture(t);await f.send('/agent model set m1 high');assert.deepEqual([f.db.agent('b',1).model,f.db.agent('b',1).effort],['m1','high']);
 await f.send('/agent model');assert.match(f.replies.at(-1).text,/m1/);assert.match(f.replies.at(-1).text,/high/);
 await f.send('/agent effort');assert.match(f.replies.at(-1).text,/high/);assert.doesNotMatch(f.replies.at(-1).text,/m1/);
 await f.send('/agent model set m2');assert.deepEqual([f.db.agent('b',1).model,f.db.agent('b',1).effort],['m1','high']);
 await f.send('/agent model set m2 medium');assert.deepEqual([f.db.agent('b',1).model,f.db.agent('b',1).effort],['m2','medium']);
});
test('bulk effort changes are atomic and defaults only affect future agents',async t=>{
 const f=fixture(t);f.db.sql.prepare('UPDATE agents SET model=?,effort=? WHERE chatId=2').run('m2','medium');
 await f.send('/agent effort set * high');assert.deepEqual([f.db.agent('b',1).effort,f.db.agent('b',2).effort],['low','medium']);
 await f.send('/agent model set * m1');assert.deepEqual([f.db.agent('b',1).model,f.db.agent('b',2).model],['m1','m2']);
 await f.send('/agent model set * m1 high');assert.deepEqual([f.db.agent('b',1).effort,f.db.agent('b',2).effort],['high','high']);
 await f.send('/agent effort set default high');assert.equal(f.db.getBot('b').defaultEffort,'high');assert.equal(f.db.agent('b',1).effort,'high');
});
test('model catalog includes underlined recommendation and permission checks',async t=>{
 const f=fixture(t);await f.send('/agent models');const r=f.replies.at(-1);assert.match(r.text,/m1: low, high/);assert.ok(r.entities.some(x=>x.type==='code' && r.text.slice(x.offset,x.offset+x.length)==='m1'));assert.ok(r.entities.some(x=>x.type==='underline'));
 await f.send('/agent effort',2);assert.match(f.replies.at(-1).text,/Access denied/);
});
test('explicit agent and chat targets and default model enforce effort compatibility',async t=>{
 const f=fixture(t), id=f.db.agent('b',2).agentId;
 await f.send(`/agent effort set ${id} high`);assert.equal(f.db.agent('b',2).effort,'high');
 await f.send('/agent model set in 2 m2 medium');assert.deepEqual([f.db.agent('b',2).model,f.db.agent('b',2).effort],['m2','medium']);
 await f.send('/agent model set default m2');assert.deepEqual([f.db.getBot('b').defaultModel,f.db.getBot('b').defaultEffort],['m1','low']);
 await f.send('/agent model set default m2 medium');assert.deepEqual([f.db.getBot('b').defaultModel,f.db.getBot('b').defaultEffort],['m2','medium']);
 await f.send('/agent effort set default high');assert.equal(f.db.getBot('b').defaultEffort,'medium');
});
test('an unknown model cannot report success even when no agents exist',async t=>{
 const f=fixture(t);f.db.sql.prepare('DELETE FROM agents').run();
 await f.send('/agent model set * missing');
 assert.match(f.replies.at(-1).text,/not available/i);
});
