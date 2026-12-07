import test from 'node:test';
import assert from 'node:assert/strict';
import { selectModelPair, listModels } from '../../src/codex/model-catalog.mjs';

const catalog = [
  { model: 'm1', isDefault: false, defaultReasoningEffort: 'medium', supportedReasoningEfforts: [{reasoningEffort:'low'}, {reasoningEffort:'medium'}] },
  { model: 'm2', isDefault: true, defaultReasoningEffort: 'high', supportedReasoningEfforts: [{reasoningEffort:'high'}] },
];

test('preserves valid pairs and repairs incompatible or absent model pairs', () => {
  assert.deepEqual(selectModelPair(catalog, 'm1', 'low'), {model:'m1',effort:'low'});
  assert.deepEqual(selectModelPair(catalog, 'm1', 'high'), {model:'m1',effort:'medium'});
  assert.deepEqual(selectModelPair(catalog, 'gone', 'low'), {model:'m2',effort:'high'});
  assert.deepEqual(selectModelPair([{...catalog[0],isDefault:true}], 'gone', 'low'), {model:'m1',effort:'medium'});
  assert.equal(selectModelPair([], 'm1', 'low'), null);
  assert.equal(selectModelPair([{model:'m1',supportedReasoningEfforts:[]}], 'm1', null), null);
  assert.deepEqual(selectModelPair([{...catalog[0],defaultReasoningEffort:'unknown'}], 'm1', null), {model:'m1',effort:'low'});
  assert.deepEqual(selectModelPair([catalog[0]], 'gone', null), {model:'m1',effort:'medium'});
});

test('reads all pages and fails if a later page fails or cursor repeats', async () => {
  const rpc = { request: async (_method, {cursor}) => cursor ? {data:[catalog[1]],nextCursor:null} : {data:[catalog[0]],nextCursor:'next'} };
  assert.deepEqual(await listModels(rpc),catalog);
  await assert.rejects(listModels({request:async(_m,{cursor})=>{if(cursor)throw Error('offline');return {data:[catalog[0]],nextCursor:'next'};}}),/offline/);
  await assert.rejects(listModels({request:async()=>({data:[],nextCursor:'next'})}),/cursor/i);
  let page=0;
  await assert.rejects(listModels({request:async()=>{if(++page>101) throw Error('uncapped');return {data:[],nextCursor:String(page)}}}),/cursor|limit/i);
  assert.ok(page<=100);
  await assert.rejects(listModels({request:async()=>({data:[catalog[0],catalog[0]],nextCursor:null})}),/catalog/i);
});

test('includes hidden models from every catalog page and preserves a hidden selection', async () => {
  const hidden = {model:'hidden-model',hidden:true,defaultReasoningEffort:'low',supportedReasoningEfforts:[{reasoningEffort:'low'}]};
  const rpc = {request:async (_method,params) => params.cursor
    ? {data:params.includeHidden ? [hidden] : [],nextCursor:null}
    : {data:[catalog[0]],nextCursor:'next'}};
  const models = await listModels(rpc);
  assert.deepEqual(models,[catalog[0],hidden]);
  assert.deepEqual(selectModelPair(models,'hidden-model','low'),{model:'hidden-model',effort:'low'});
});
