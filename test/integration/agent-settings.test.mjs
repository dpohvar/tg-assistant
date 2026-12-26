import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../../src/storage/database.mjs';
import {changeModel,changeEffort} from '../../src/agents/settings.mjs';

const model=(name,recommended,...efforts)=>({model:name,defaultReasoningEffort:recommended,supportedReasoningEfforts:efforts.map(reasoningEffort=>({reasoningEffort}))});
const catalog=[model('m1','low','low','high'),model('m2','medium','medium'),{model:'broken'}];
function fixture(t){
  const db=openDatabase(':memory:');t.after(()=>db.close());
  db.registerBot({botId:'b',telegramId:42,username:'bot',ownerId:1,defaultModel:'m1',defaultEffort:'low'});db.registerBot({botId:'other',telegramId:43,username:'other',ownerId:1,defaultModel:'m1',defaultEffort:'low'});
  for(const id of [1,2])db.saveChat('b',{id,type:'private'});db.saveChat('other',{id:1,type:'private'});
  const a=db.ensureAgent('b',1),b=db.ensureAgent('b',2),foreign=db.ensureAgent('other',1);
  const pair=id=>{const r=db.sql.prepare('SELECT model,effort FROM agents WHERE agentId=?').get(id);return [r.model,r.effort];};
  return {db,a,b,foreign,pair,run:(fn,x)=>fn({db,botId:'b',catalog,...x})};
}
test('a model keeps a supported effort and otherwise takes the recommended one',t=>{
  const f=fixture(t);f.run(changeEffort,{agentIds:[f.a.agentId],effort:'high'});assert.deepEqual(f.pair(f.a.agentId),['m1','high']);
  assert.deepEqual(f.run(changeModel,{agentIds:[f.a.agentId],model:'m1'}),{changed:1,adjusted:0,effort:'high'});
  assert.deepEqual(f.run(changeModel,{agentIds:[f.a.agentId],model:'m2'}),{changed:1,adjusted:1,effort:'medium'});
  assert.deepEqual(f.pair(f.a.agentId),['m2','medium']);assert.deepEqual(f.pair(f.b.agentId),['m1','low']);
});
test('a mass effort change is atomic and never reaches another bot',t=>{
  const f=fixture(t),ids=[f.a.agentId,f.b.agentId];f.run(changeModel,{agentIds:[f.b.agentId],model:'m2'});
  assert.throws(()=>f.run(changeEffort,{agentIds:ids,effort:'high'}),/not supported by m2\. Nothing was changed/);assert.deepEqual(f.pair(f.a.agentId),['m1','low']);
  assert.equal(f.run(changeModel,{agentIds:[...ids,f.foreign.agentId],model:'m1'}).changed,2);assert.deepEqual(f.pair(f.foreign.agentId),['m1','low']);
});
test('the default changes only new agents; unavailable choices change nothing',t=>{
  const f=fixture(t);f.run(changeModel,{useDefault:true,model:'m2'});
  assert.deepEqual([f.db.getBot('b').defaultModel,f.db.getBot('b').defaultEffort],['m2','medium']);assert.deepEqual(f.pair(f.a.agentId),['m1','low']);
  assert.throws(()=>f.run(changeModel,{agentIds:[f.a.agentId],model:'missing'}),/Model not available: missing/);
  assert.throws(()=>f.run(changeModel,{agentIds:[f.a.agentId],model:'broken'}),/no available effort/);
  assert.throws(()=>f.run(changeModel,{agentIds:['gone'],model:'m1'}),/Agent not found/);
});
