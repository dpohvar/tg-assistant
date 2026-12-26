import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {panelFixture,GROUP} from '../helpers/control-panel.mjs';

function setup(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'widget-panel-'));
  const f=panelFixture(t,{config:{dataDir:path.join(root,'data'),botsDir:path.join(root,'bots')}}),sql=f.db.sql;t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const add=(id,chat,description,{status='active',lastError=null,views=[]}={})=>{const agentId=f.db.ensureAgent('b',chat).agentId;
    sql.prepare("INSERT INTO widgets(widgetId,botId,agentId,status,handler,description,state,createdAt,lastError) VALUES(?,?,?,?,?,?,?,?,?)").run(id,'b',agentId,status,'game.tsx',description,'{"secret":"canary"}',Date.UTC(2026,11,20,10,15),lastError&&JSON.stringify(lastError));
    views.forEach((v,i)=>sql.prepare("INSERT INTO widget_views(viewId,widgetId,botId,agentId,targetKind,chatId,messageId,receiverUserId,ephemeralMessageId,chatType,exportName,props,bindingEpoch,createdAt,activeAt,parentViewId) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(id+'v'+i,id,'b',agentId,v.kind??'message',v.chat,v.message??null,v.receiver??null,v.hidden??null,'supergroup','Board',JSON.stringify({size:i}),'e',1,1,v.receiver?id+'v0':null));};
  return {...f,add,ids:()=>sql.prepare('SELECT widgetId FROM widgets ORDER BY widgetId').all().map(r=>r.widgetId)};
}

test('/widget lists this chat and a card links public messages only',async t=>{
  const f=setup(t);await f.send('/widget');assert.match(f.text(),/No widgets/);
  f.db.saveChat('b',{id:-1001234,type:'supergroup',title:'Club'});
  f.add('w1',1,'Wordle',{views:[{chat:-1001234,message:7},{kind:'ephemeral',chat:-1001234,receiver:5,hidden:9}]});f.add('w2',1,'Poll',{status:'error',lastError:{code:'render_failed',message:'Boom'}});f.add('w3',GROUP,'Group game');
  await f.send('/widget');assert.match(f.text(),/Wordle\].*active/);assert.match(f.text(),/Poll\].*error/);assert.doesNotMatch(f.text(),/Group game/);
  await f.press('Wordle');assert.match(f.text(),/Views \| 2/);assert.match(f.text(),/Created \| 2026-12-20 10:15 UTC/);assert.match(f.text(),/Owner \| This chat/);assert.match(f.text(),/Private view for 5 in Club/);
  const links=JSON.stringify(f.ui.current.rich_message).match(/https:\/\/t\.me\/[^"]+/g);assert.deepEqual(links,['https://t.me/c/1234/7']);
  await f.press('Details');assert.match(f.text(),/game\.tsx/);assert.match(f.text(),/"size":0/);assert.equal(JSON.stringify(f.calls).includes('canary'),false);
  await f.send('/widget w2');assert.match(f.text(),/render_failed: Boom/);
});

test('deleting one widget or all widgets of a chat asks first and spares other chats',async t=>{
  const f=setup(t);for(const id of ['w1','w2','w3'])f.add(id,1,'Game '+id);f.add('w4',GROUP,'Other');
  await f.send('/widget w1');await f.press('Delete');assert.match(f.text(),/messages stay/);await f.press('Cancel');assert.equal(f.ids().length,4);await f.press('Delete');await f.press('Confirm');assert.deepEqual(f.ids(),['w2','w3','w4']);assert.match(f.text(),/🧩 Widgets/);
  await f.press('Delete all');assert.match(f.text(),/2 widgets/);await f.press('Confirm');assert.deepEqual(f.ids(),['w4']);assert.match(f.text(),/Deleted: 2/);assert.equal(f.has('Delete all'),false);
});

test('Delete all reports partial failures',async t=>{
  const f=setup(t);f.add('w1',1,'A');f.add('w2',1,'B');const manager=f.c.widgets,remove=manager.delete;manager.delete=function(w,...rest){if(w.widgetId==='w1')throw new Error('busy');return remove.call(this,w,...rest);};
  await f.send('/widget');await f.press('Delete all');await f.press('Confirm');assert.deepEqual(f.ids(),['w1']);assert.match(f.text(),/Deleted: 1; failed: 1/);
});

test('other chats, roles and former subcommands',async t=>{
  const f=setup(t);f.add('w4',GROUP,'Group game');await f.send('/widget');await f.press('Other chats');await f.press('Семья');assert.match(f.text(),/Group game/);
  await f.send('/widget',{user:3,chat:GROUP});assert.match(f.lastText(),/Access denied/);
  for(const text of ['/widget delete w4','/widget delete * in '+GROUP,'/widget delete *']){await f.send(text);assert.deepEqual(f.ids(),['w4']);assert.match(f.text(),/Press “Delete/);}
  await f.send('/widget list all');assert.match(f.text(),/Семья <b>\].*1/);await f.send('/widget list 1-5 in '+GROUP);assert.match(f.text(),/Group game/);await f.send('/widget show w4');assert.match(f.text(),/🧩 Group game/);await f.send('/widget nope');assert.match(f.lastText(),/not found/);
});
