import {waitFor} from '../helpers/wait-for.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../../src/storage/database.mjs';
import {createCommands} from '../../src/commands/router.mjs';
import {helpSections,helpMessages} from '../../src/commands/help.mjs';
import {WIKI_URL,WIDGETS_DOC_URL} from '../../src/documentation-links.mjs';
import {createController} from '../../src/controller.mjs';
import {withPanels} from '../helpers/panel.mjs';
import {panelFixture} from '../helpers/control-panel.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function fixture(t) {
  const db=openDatabase(':memory:'); t.after(()=>db.close());
  db.registerBot({botId:'b',telegramId:42,username:'bot',ownerId:1});
  db.setRole('b',2,'admin'); db.setRole('b',3,'manager'); db.setRole('b',4,'user');
  const calls=[], writes=[];
  const router=createCommands({db,config:{dataDir:'.',serviceOwnerId:1},telegram:{call:async(b,method,p)=>{calls.push({method,...p});return {};}},updateRules:async(...args)=>writes.push(args)});
  const send=(text,extra={})=>router.handle('b',{message_id:8,from:{id:1},chat:{id:1,type:'private'},text,...extra});
  return {router,send,calls,writes};
}
test('group admin help exposes the complete file and rules sections',()=>{
  const sections=helpSections({role:'admin',group:true});
  assert.deepEqual(sections.file.commands.map(c=>c.syntax),['/browse [DIR]','/ls [PATH]','/cat PATH','/download PATH','/upload PATH','/edit PATH PRE_BLOCK','/mv FROM TO','/rm PATH']);
  assert.deepEqual(sections.rules.commands.map(c=>c.syntax),['/rules']);
  assert.equal(helpSections({role:'manager',group:true}).file,undefined);
});

test('help command names resolve to their complete available section without duplicate index entries',async t=>{
  const f=fixture(t);await f.send('/help file');const expected=f.calls.map(c=>({text:c.text,entities:c.entities}));
  for(const command of ['ls','cat','download','upload','edit','mv','rm']){
    f.calls.length=0;await f.send('/help '+command);assert.deepEqual(f.calls.map(c=>({text:c.text,entities:c.entities})),expected,command);
  }
  f.calls.length=0;await f.send('/help');const index=f.calls.map(c=>c.text).join('\n');
  assert.match(index,/\/help file/);assert.doesNotMatch(index,/\/help ls/);
});

test('help aliases only resolve available commands and reject unavailable or inherited names',async t=>{
  const f=fixture(t);
  for(const name of ['ls','mv','download','file','constructor','__proto__','unknown']){
    f.calls.length=0;await f.send('/help '+name,{from:{id:4},chat:{id:-1,type:'supergroup'}});
    assert.match(f.calls.at(-1).text,/Unknown or unavailable section/);assert.doesNotMatch(f.calls.at(-1).text,/Manage files/);
  }
});
test('help is a formatted English section index and detailed role-aware command guide',async t=>{
  const f=fixture(t); await f.send('/help');
  const index=f.calls.map(x=>x.text).join('\n');
  assert.match(index,/\/help agent/); assert.match(index,/spoiler/); assert.doesNotMatch(index,/\/agent AGENT_ID/);
  assert.ok(f.calls[0].entities.some(x=>x.type==='code'));
  f.calls.length=0; await f.send('/help user');
  const users=f.calls.map(x=>x.text).join('\n');
  for(const role of ['user','manager','admin','owner']) assert.match(users,new RegExp(role));
  assert.match(users,/inherit/i);assert.match(users,/BotFather|Telegram administrator/i);
  assert.doesNotMatch(users,/[А-Яа-я]{3}/);
  f.calls.length=0; await f.send('/help agent',{from:{id:4}});
  assert.doesNotMatch(f.calls.map(x=>x.text).join('\n'),/\/agent AGENT_ID/);
});
test('long help stays complete, splits at entries and replies to the command',async t=>{
  const f=fixture(t); await f.send('/help file');
  assert.ok(f.calls.length);for(const x of f.calls)assert.equal(x.reply_parameters.message_id,8);
  const commands=Array.from({length:80},(_,i)=>({syntax:`/cmd${i}`,description:`Entry ${i}. `+'word '.repeat(25)}));
  const messages=helpMessages({long:{description:'Long section.',commands}},'long'),all=messages.map(x=>x.text).join('\n');
  assert.ok(messages.length>1);
  for(const x of messages){assert.ok(x.text.length<=4000);assert.doesNotMatch(x.text,/truncated/);for(const e of x.entities)assert.match(x.text.slice(e.offset,e.offset+e.length),/^\/cmd\d+$/);}
  for(const c of commands)assert.ok(all.includes(c.description.trim()));
});
test('every role/chat and master help has complete descriptions and valid formatted chunks',()=>{
  for(const role of [undefined,'user','manager','admin','owner'])for(const group of [false,true])for(const master of [false,true]){
    const sections=helpSections({role,group,master});
    if(master)assert.deepEqual(Object.keys(sections),['usage','bot']);
    if(group)assert.equal(sections.user,undefined);
    for(const [name,s] of Object.entries(sections)){
      assert.ok(s.description);
      for(const c of s.commands){assert.ok(c.description,`${name}: ${c.syntax}`);assert.ok(c.description.length>60);}
    }
    for(const section of [undefined,...Object.keys(sections)])for(const m of helpMessages(sections,section)){
      assert.ok(m.text.length<=4000);assert.doesNotMatch(m.text,/undefined|[А-Яа-я]{3}/);
      for(const e of m.entities)assert.ok(m.text.slice(e.offset,e.offset+e.length).startsWith('/'));
    }
  }
});
test('help links to the project wiki and widget authoring handbook',()=>{
  const sections=helpSections({role:'admin',group:false});
  assert.match(helpMessages(sections).map(m=>m.text).join('\n'),new RegExp(WIKI_URL.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
  assert.match(helpMessages(sections,'widget').map(m=>m.text).join('\n'),new RegExp(WIDGETS_DOC_URL.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
});
test('new rules are saved exactly, raise the version and remove idle context without downloading',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'rules-text-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const f=panelFixture(t,{config:{dataDir:root,botsDir:root}}),a=f.db.ensureAgent('b',1);f.db.sql.prepare("UPDATE agents SET threadId='old',threadRulesVersion=1").run();
  const value='  Be helpful.\nKeep accents: café 😎.  ',before=f.db.getBot('b').rulesVersion;
  await f.send('/rules');await f.press('Replace');await f.answer(value);await f.press('Confirm');
  assert.equal(fs.readFileSync(path.join(root,'rules','b','AGENTS.md'),'utf8'),value);assert.equal(f.db.getBot('b').rulesVersion,before+1);
  assert.equal(f.db.agent('b',1).agentId,a.agentId);assert.equal(f.db.agent('b',1).threadId,null);assert.equal(f.of('getFile').length,0);
});
test('new rules wait for root and subagents before queued work uses fresh context',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'rules-busy-')),db=openDatabase(':memory:');
  db.registerBot({botId:'b',telegramId:42,username:'bot',ownerId:1});db.saveChat('b',{id:1,type:'private'});
  const a=db.ensureAgent('b',1),version=db.getBot('b').rulesVersion;
  db.sql.prepare('UPDATE agents SET threadId=?,threadRulesVersion=?,notes=? WHERE agentId=?').run('old',version,'keep notes',a.agentId);
  let finish,finishChild;const turn=new Promise(r=>finish=r),child=new Promise(r=>finishChild=r),order=[];
  const ui=withPanels(),controller=createController({db,clock:()=>1000,config:{dataDir:root,botsDir:root},agent:{
    run:async()=>{order.push('run');if(order.length===1){await turn;return {settled:child};}},
    waitBackground:async()=>child,deleteSession:async()=>order.push('delete'),
  },telegram:ui.telegram});
  t.after(async()=>{finish();finishChild();controller.close();await controller.idle();db.close();fs.rmSync(root,{recursive:true,force:true});});
  const send=(text,id,entities=[])=>controller.receive('b',{message:{message_id:id,date:1,from:{id:1},chat:{id:1,type:'private'},text,entities}});
  await send('first',1);await waitFor(()=>order.length===1);
  let quote;const call=ui.telegram.call;ui.telegram.call=async(...args)=>{const m=await call(...args);if(/THIS message/.test(args[2]?.text))quote=structuredClone(m);return m;};
  await ui.command(controller,'Replace',{command:'/rules'});await controller.receive('b',{message:{message_id:2,date:1,from:{id:1},chat:{id:1,type:'private'},text:'New rules',reply_to_message:quote}});await ui.press(controller,'Confirm');await send('next',3);
  assert.deepEqual(order,['run']);assert.equal(db.agent('b',1).threadId,'old');
  finish();await new Promise(r=>setImmediate(r));assert.deepEqual(order,['run']);
  finishChild();await controller.idle();assert.deepEqual(order,['run','delete','run']);
  assert.equal(db.agent('b',1).notes,'keep notes');assert.equal(db.agent('b',1).threadId,null);
});
