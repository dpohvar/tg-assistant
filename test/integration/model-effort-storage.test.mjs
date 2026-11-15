import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../../src/storage/database.mjs';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('new agents copy model and effort and remain independent of later defaults', () => {
  const db = openDatabase(':memory:');
  try {
    db.registerBot({botId:'b',telegramId:42,username:'test',ownerId:1,defaultModel:'m1',defaultEffort:'high'});
    db.saveChat('b',{id:1,type:'private'});
    const first = db.ensureAgent('b',1);
    assert.deepEqual([first.model,first.effort],['m1','high']);
    db.sql.prepare('UPDATE bots SET defaultModel=?,defaultEffort=? WHERE botId=?').run('m2','low','b');
    db.saveChat('b',{id:2,type:'private'});
    assert.deepEqual([db.agent('b',1).model,db.agent('b',1).effort],['m1','high']);
    const second = db.ensureAgent('b',2);
    assert.deepEqual([second.model,second.effort],['m2','low']);
  } finally { db.close(); }
});

test('unresolved default is copied without inventing an effort', () => {
  const db = openDatabase(':memory:');
  try {
    db.registerBot({botId:'b',telegramId:42,username:'test',ownerId:1,defaultModel:'m1'});
    db.saveChat('b',{id:1,type:'private'});
    assert.equal(db.ensureAgent('b',1).effort,null);
  } finally { db.close(); }
});

test('schema 21 migration preserves saved model and thread and is idempotent',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'effort-migration-')),file=path.join(root,'db');
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const old=new DatabaseSync(file);
  for(let n=1;n<=21;n++) old.exec(fs.readFileSync(new URL(`../../src/storage/migrations/${String(n).padStart(3,'0')}.sql`,import.meta.url),'utf8'));
  old.prepare('INSERT INTO bots(botId,telegramId,username,ownerId,defaultModel) VALUES(?,?,?,?,?)').run('b',42,'bot',1,'m1');
  old.prepare('INSERT INTO chats(botId,chatId,chatType,name,json) VALUES(?,?,?,?,?)').run('b',1,'private','test','{}');
  old.prepare('INSERT INTO agents(agentId,botId,chatId,model,threadId,createdAt) VALUES(?,?,?,?,?,?)').run('a1','b',1,'m2','thread',1);
  old.close();
  let db=openDatabase(file);
  assert.deepEqual([db.getBot('b').defaultModel,db.getBot('b').defaultEffort],['m1',null]);
  assert.deepEqual([db.agent('b',1).model,db.agent('b',1).effort,db.agent('b',1).threadId],['m2',null,'thread']);
  db.close();db=openDatabase(file);assert.equal(db.sql.prepare('SELECT MAX(version) AS v FROM schema_migrations').get().v,22);db.close();
});
