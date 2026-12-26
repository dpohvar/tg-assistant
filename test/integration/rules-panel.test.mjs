import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {panelFixture,GROUP} from '../helpers/control-panel.mjs';

function setup(t,rules){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'rules-panel-')),file=path.join(root,'rules','b','AGENTS.md'),wiki=path.join(root,'bots','b');
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(path.dirname(file),{recursive:true});fs.mkdirSync(wiki,{recursive:true});if(rules!==undefined)fs.writeFileSync(file,rules);
  let body=Buffer.from('');t.mock.method(globalThis,'fetch',async()=>new Response(body));
  const f=panelFixture(t,{config:{dataDir:root,botsDir:path.join(root,'bots')},reply:m=>m==='getFile'?{file_path:'x'}:undefined});
  return {...f,wiki,read:()=>fs.existsSync(file)?fs.readFileSync(file,'utf8'):null,file:bytes=>{body=bytes;},version:()=>f.db.getBot('b').rulesVersion};
}

test('/rules previews the beginning of the current rules',async t=>{
  const f=setup(t,Array.from({length:30},(_,i)=>'line '+(i+1)).join('\n'));await f.send('/rules',{user:4});
  assert.match(f.text(),/📜 Bot rules/);assert.match(f.text(),/Size \| 2\d\d B/);assert.match(f.text(),/line 20/);assert.doesNotMatch(f.text(),/line 21/);assert.match(f.text(),/Preview/);
  await f.send('/rules',{user:4,chat:GROUP});assert.match(f.text(),/line 20/);await f.send('/rules',{user:3,chat:GROUP});assert.match(f.lastText(),/Access denied/);
});

test('download sends the exact file to the same audience',async t=>{
  const f=setup(t,'# Rules');await f.send('/rules',{chat:GROUP});await f.press('Download');
  const sent=f.calls.findLast(c=>c.method==='sendDocument');assert.equal(sent.options.uploads[0].bytes.toString(),'# Rules');assert.equal(sent.options.uploads[0].filename,'AGENTS.md');assert.equal(sent.args.ephemeral_message_parameters.receiver_user_id,1);
});

test('missing rules can be created from text after a preview and a confirmation',async t=>{
  const f=setup(t);f.db.ensureAgent('b',1);f.db.sql.prepare("UPDATE agents SET threadId='t'").run();await f.send('/rules');assert.match(f.text(),/No rules/);assert.equal(f.has('Download'),false);
  await f.press('Replace');await f.answer('  Be helpful.\n\nKeep spaces.  ');assert.match(f.text(),/Be helpful/);assert.match(f.text(),/contexts of all agents/);assert.equal(f.read(),null);
  await f.press('Cancel');assert.match(f.text(),/No rules/);
  await f.press('Replace');await f.answer('  Be helpful.\n\nKeep spaces.  ');await f.press('Confirm');assert.equal(f.read(),'  Be helpful.\n\nKeep spaces.  ');assert.equal(f.db.agent('b',1).threadId,null);assert.match(f.text(),/Rules updated/);
});

test('a document replaces the rules; invalid ones are rejected before confirmation',async t=>{
  const f=setup(t,'old');await f.send('/rules');await f.press('Replace');const document={file_id:'d',file_name:'r.md'};
  for(const bytes of [Buffer.from([0xff,0xfe]),Buffer.from(' \n'),Buffer.alloc(256*1024+1,65)]){f.file(bytes);await f.answer(undefined,{document});assert.match(f.text(),/Failed: /);assert.equal(f.has('Confirm'),false);}
  await f.answer(undefined,{document:{...document,file_size:9e6}});assert.match(f.text(),/256 KiB/);
  f.file(Buffer.from('\ufeffnew'));await f.answer(undefined,{document});await f.press('Confirm');assert.equal(f.read(),'\ufeffnew');
});

test('a role lost before Confirm keeps the rules',async t=>{
  const f=setup(t,'old');await f.send('/rules',{user:4});await f.press('Replace',{user:4});await f.answer('new',{user:4});f.db.setRole('b',4,'manager');await f.press('Confirm',{user:4});assert.equal(f.read(),'old');
});

test('Browse offers a Markdown file as rules and copies it once',async t=>{
  const f=setup(t,'old');fs.writeFileSync(path.join(f.wiki,'policy.md'),'wiki rules');fs.writeFileSync(path.join(f.wiki,'a.txt'),'x');
  await f.send('/browse');await f.press('a.txt');assert.equal(f.ui.find('Use as rules'),undefined);
  await f.send('/browse');await f.press('policy.md');assert.equal(f.text().split('\n').find(x=>x.includes('[Use as rules]')),'[Paste] [Use as rules] [Delete]');await f.press('Use as rules');assert.match(f.text(),/contexts of all agents/);assert.equal(f.read(),'old');await f.press('Confirm');assert.equal(f.read(),'wiki rules');assert.equal(f.version(),2);
  fs.writeFileSync(path.join(f.wiki,'policy.md'),'later');assert.equal(f.read(),'wiki rules');
});

test('Browse does not use a file that changed after the question',async t=>{
  const f=setup(t,'old');const file=path.join(f.wiki,'policy.md');fs.writeFileSync(file,'one');await f.send('/browse');await f.press('policy.md');await f.press('Use as rules');fs.writeFileSync(file,'changed later');await f.press('Confirm');
  assert.equal(f.read(),'old');assert.match(f.text(),/changed/i);
  fs.writeFileSync(file,Buffer.from([0xff]));await f.send('/browse');await f.press('policy.md');await f.press('Use as rules');assert.equal(f.has('Confirm'),false);assert.match(f.text(),/UTF-8/);
});

test('former /rules set forms open the panel and change nothing',async t=>{
  const f=setup(t,'old');
  await f.send('/rules set');assert.match(f.text(),/Press “Replace”/);
  await f.send('/rules set new',{entities:[{type:'pre',offset:11,length:3}]});assert.match(f.text(),/Press “Replace”/);
  await f.send('/rules set policy.md');assert.match(f.text(),/Press “Replace”/);
  await f.send(undefined,{document:{file_id:'d'},reply_to_message:{message_id:3,date:1,from:{id:1},chat:{id:1,type:'private'},text:'/rules set'}});assert.match(f.text(),/Press “Replace”/);
  assert.equal(f.read(),'old');
});
