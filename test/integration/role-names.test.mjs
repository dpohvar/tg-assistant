import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openDatabase} from '../../src/storage/database.mjs';

test('a role keeps the picked name until a newer one is given',t=>{
  const db=openDatabase(':memory:');t.after(()=>db.close());db.registerBot({botId:'b',telegramId:42,username:'bot',ownerId:1});
  const row=()=>({...db.sql.prepare('SELECT role,name,username FROM roles WHERE userId=7').get()});
  db.setRole('b',7,'user',{name:'Анна',username:'anna'});assert.deepEqual(row(),{role:'user',name:'Анна',username:'anna'});
  db.setRole('b',7,'manager');assert.deepEqual(row(),{role:'manager',name:'Анна',username:'anna'});
  db.setRole('b',7,'manager',{name:'Anna'});assert.deepEqual(row(),{role:'manager',name:'Anna',username:null});
});

test('schema 24 keeps the roles of a version 23 database',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'roles-24-')),file=path.join(root,'db');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  let db=openDatabase(file);db.registerBot({botId:'b',telegramId:42,username:'bot',ownerId:1});db.setRole('b',7,'admin');db.close();
  const old=new DatabaseSync(file);old.exec('ALTER TABLE roles DROP COLUMN name;ALTER TABLE roles DROP COLUMN username;DELETE FROM schema_migrations WHERE version=24');old.close();
  db=openDatabase(file);try{assert.equal(db.role('b',7),'admin');assert.deepEqual({...db.sql.prepare('SELECT name,username FROM roles').get()},{name:null,username:null});assert.equal(db.sql.prepare('SELECT MAX(version) v FROM schema_migrations').get().v,24);}finally{db.close();}
});
