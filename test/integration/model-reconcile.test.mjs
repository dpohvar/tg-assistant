import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../../src/storage/database.mjs';
import {reconcileModelSettings} from '../../src/codex/model-reconcile.mjs';

const catalog = [
 {model:'m1',defaultReasoningEffort:'low',supportedReasoningEfforts:[{reasoningEffort:'low'},{reasoningEffort:'high'}]},
 {model:'m2',isDefault:true,defaultReasoningEffort:'medium',supportedReasoningEfforts:[{reasoningEffort:'medium'}]}
];
function fixture() {
 const db=openDatabase(':memory:');
 db.registerBot({botId:'b',telegramId:42,username:'test',ownerId:1,defaultModel:'m1'});
 db.saveChat('b',{id:1,type:'private'});db.ensureAgent('b',1);
 return db;
}
test('startup repairs missing and unsupported values without disturbing valid pairs',async()=>{
 const db=fixture();try{
  db.sql.prepare('UPDATE agents SET model=?,effort=?').run('gone','high');
  const log=[];await reconcileModelSettings({db,models:async()=>catalog,log:x=>log.push(x)});
  assert.deepEqual([db.getBot('b').defaultModel,db.getBot('b').defaultEffort],['m1','low']);
  assert.deepEqual([db.agent('b',1).model,db.agent('b',1).effort],['m2','medium']);
  assert.equal(log.length,2);
 }finally{db.close()}
});
test('catalog failure leaves saved settings intact and retry does not overwrite newer selection',async()=>{
 const db=fixture();try{
  await assert.rejects(reconcileModelSettings({db,models:async()=>{throw Error('offline')},log:()=>{}}),/offline/);
  assert.equal(db.agent('b',1).effort,null);
  await reconcileModelSettings({db,models:async()=>{db.sql.prepare('UPDATE agents SET effort=?').run('high');return catalog},log:()=>{}});
  assert.equal(db.agent('b',1).effort,'high');
 }finally{db.close()}
});
test('background resolution fills missing efforts without rewriting later explicit selections',async()=>{
 const db=fixture();try{
  db.sql.prepare('UPDATE agents SET model=?,effort=?').run('m1','unsupported');
  await reconcileModelSettings({db,models:async()=>catalog,log:()=>{},onlyUnresolved:true});
  assert.equal(db.getBot('b').defaultEffort,'low');
  assert.equal(db.agent('b',1).effort,'unsupported');
 }finally{db.close()}
});
test('startup snapshot cannot overwrite a concurrent administrator update',async()=>{
 const db=fixture();try{
  await reconcileModelSettings({db,models:async()=>{db.sql.prepare('UPDATE agents SET model=?,effort=?').run('new-model','new-effort');return catalog},log:()=>{}});
  assert.deepEqual([db.agent('b',1).model,db.agent('b',1).effort],['new-model','new-effort']);
 }finally{db.close()}
});
test('incomplete metadata is retried without overwriting newer choices',async()=>{
 const db=fixture();try{
  db.sql.prepare('UPDATE agents SET effort=?').run('high');
  const first=await reconcileModelSettings({db,models:async()=>[{model:'m1',supportedReasoningEfforts:[]}],log:()=>{}});
  assert.equal(first.unresolved,2);
  const second=await reconcileModelSettings({db,models:async()=>[{model:'m1',defaultReasoningEffort:'low',supportedReasoningEfforts:[{reasoningEffort:'low'}]}],log:()=>{},onlyUnresolved:true,pending:first.pending});
  assert.equal(second.unresolved,0);assert.equal(db.agent('b',1).effort,'low');
 }finally{db.close()}
});
