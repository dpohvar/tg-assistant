import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../../src/storage/database.mjs';
import {createController} from '../../src/controller.mjs';
import {withPanels} from '../helpers/panel.mjs';
import {listModels} from '../../src/codex/model-catalog.mjs';
import {reconcileModelSettings} from '../../src/codex/model-reconcile.mjs';

function fixture(t) {
 const db=openDatabase(':memory:');db.registerBot({botId:'b',telegramId:42,username:'bot',ownerId:1,defaultModel:'m1',defaultEffort:'low'});
 db.saveChat('b',{id:1,type:'private'});db.saveChat('b',{id:2,type:'private'});db.setRole('b',2,'user');
 db.ensureAgent('b',1);db.ensureAgent('b',2);
  const catalog=[{model:'m1',defaultReasoningEffort:'low',supportedReasoningEfforts:[{reasoningEffort:'low'},{reasoningEffort:'high'}]}, {model:'m2',isDefault:true,defaultReasoningEffort:'medium',supportedReasoningEfforts:[{reasoningEffort:'medium'}]}, {model:'hidden-model',hidden:true,defaultReasoningEffort:'low',supportedReasoningEfforts:[{reasoningEffort:'low'},{reasoningEffort:'high'}]}];
 const models=()=>listModels({request:async(_method,params)=>({data:catalog.filter(m=>params.includeHidden||!m.hidden)})});
 const ui=withPanels(),c=createController({db,agent:{run:async()=>{},models,deleteSession:async()=>{}},telegram:ui.telegram});
 t.after(async()=>{c.close();await c.idle();db.close()});
 return {db,c,ui,models};
}
test('hidden models are selectable and retained at startup',async t=>{
 const f=fixture(t);
 await f.ui.command(f.c,'More…');await f.ui.press(f.c,'hidden-model');await f.ui.press(f.c,'high');
 assert.deepEqual([f.db.agent('b',1).model,f.db.agent('b',1).effort],['hidden-model','high']);
 await reconcileModelSettings({db:f.db,models:f.models,log:()=>{}});
 assert.deepEqual([f.db.agent('b',1).model,f.db.agent('b',1).effort],['hidden-model','high']);
});
