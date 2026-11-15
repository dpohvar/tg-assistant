import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {openDatabase} from '../../src/storage/database.mjs';
import {CodexAgent} from '../../src/codex/threads.mjs';

test('each new turn sends the latest saved model and effort as one pair',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'effort-turn-')),out=path.join(root,'turn.json'),db=openDatabase(':memory:');
 db.registerBot({botId:'b',telegramId:42,username:'bot',ownerId:1,defaultModel:'m1',defaultEffort:'high'});db.saveChat('b',{id:1,type:'private'});const scope=db.ensureAgent('b',1);
 const agent=new CodexAgent({db,config:{botsDir:root,codexHome:root,codexExecutable:process.execPath},spawnArgs:[path.resolve('test/fixtures/codex-server.mjs'),'capture-turn',out]});
 t.after(async()=>{await agent.close();db.close();fs.rmSync(root,{recursive:true,force:true})});
 await agent.run(scope,[{textPlain:'fixture'}],async()=>({}));
 assert.deepEqual(JSON.parse(fs.readFileSync(out,'utf8')),{model:'m1',effort:'high'});
 db.sql.prepare('UPDATE agents SET model=?,effort=? WHERE agentId=?').run('m2','low',scope.agentId);
 await agent.run(scope,[{textPlain:'fixture'}],async()=>({}));
 assert.deepEqual(JSON.parse(fs.readFileSync(out,'utf8')),{model:'m2',effort:'low'});
});

test('a resumed migrated thread attempts its saved model without inventing effort',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'effort-resume-')),out=path.join(root,'turn.json'),db=openDatabase(':memory:');
 db.registerBot({botId:'b',telegramId:42,username:'bot',ownerId:1,defaultModel:'m1'});db.saveChat('b',{id:1,type:'private'});const scope=db.ensureAgent('b',1);
 db.sql.prepare('UPDATE agents SET threadId=? WHERE agentId=?').run('thread1',scope.agentId);
 const agent=new CodexAgent({db,config:{botsDir:root,codexHome:root,codexExecutable:process.execPath},spawnArgs:[path.resolve('test/fixtures/codex-server.mjs'),'capture-turn',out]});
 t.after(async()=>{await agent.close();db.close();fs.rmSync(root,{recursive:true,force:true})});
 await agent.run(scope,[{textPlain:'fixture'}],async()=>({}));
 assert.deepEqual(JSON.parse(fs.readFileSync(out,'utf8')),{model:'m1'});
 assert.equal(db.agent('b',1).effort,null);
});
