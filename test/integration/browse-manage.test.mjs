import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fixture} from '../helpers/browse.mjs';
import {panelFixture,GROUP} from '../helpers/control-panel.mjs';
import os from 'node:os';

const open=(f,dir='.',options)=>f.service.open('b',f.message(),dir,options);

test('actions are laid out in short rows that fit narrow screens',async t=>{
  const f=await fixture(t);await open(f,'wiki/a.py');
  assert.deepEqual(f.rows().slice(1),[['Upload','Download','Edit'],['Copy','Cut','Rename'],['Paste','Delete']]);
  fs.writeFileSync(path.join(f.botRoot,'wiki/n.md'),'# n');await f.click('↩️');await f.click('n.md');assert.deepEqual(f.rows().at(-1),['Paste','Use as rules','Delete']);
  await f.click('↩️');assert.deepEqual(f.rows().slice(1),[['Upload','Download','Paste'],['Copy','Cut','Rename'],['New file','Delete']]);
  await f.click('Root');assert.deepEqual(f.rows().slice(1),[['Upload','Download','Paste'],['New file']]);
});

test('Cut leaves the file in place until Move here and then clears the clipboard',async t=>{
  const f=await fixture(t);await open(f,'wiki/a.py');await f.click('Cut');
  assert.equal(f.exists('wiki/a.py'),true);assert.match(f.text(),/Clipboard: ✂️ wiki\/a.py/);assert(f.disabled('Paste'));
  await f.click('Root');await f.click('target');assert.equal(f.rows()[1].includes('Paste'),false);await f.click('Move here');
  assert.equal(f.read('target/a.py'),'print("hello")');assert.equal(f.exists('wiki/a.py'),false);
  assert.match(f.text(),/Clipboard: empty/);assert.match(f.text(),/Moved: wiki\/a.py → target\/a.py/);assert.match(f.text(),/\[📄 a.py\]/);
});

test('Copy after Cut copies, and moving a folder into itself is refused',async t=>{
  const f=await fixture(t);await open(f,'wiki');await f.click('Cut');await f.click('Move here');assert.match(f.text(),/Failed: A folder cannot be moved into itself/);
  await f.click('Copy');await f.click('Root');await f.click('target');await f.click('Paste');assert.equal(f.exists('wiki/a.py'),true);assert.equal(f.exists('target/wiki/a.py'),true);
});

test('moving onto a file asks first and a file changed meanwhile is kept',async t=>{
  const f=await fixture(t);fs.writeFileSync(path.join(f.botRoot,'target/a.py'),'old');await open(f,'wiki/a.py');await f.click('Cut');await f.click('Root');await f.click('target');
  await f.click('Move here');assert.match(f.text(),/Replace file: target\/a.py\?/);await f.click('Cancel');assert.equal(f.read('target/a.py'),'old');
  await f.click('Move here');fs.writeFileSync(path.join(f.botRoot,'target/a.py'),'changed');await f.click('Confirm');assert.equal(f.read('target/a.py'),'changed');assert.equal(f.exists('wiki/a.py'),true);assert.match(f.text(),/Failed: .*changed/);
  await f.click('Move here');await f.click('Confirm');assert.equal(f.read('target/a.py'),'print("hello")');assert.equal(f.exists('wiki/a.py'),false);
});

test('Rename accepts a name or a path, creates folders and follows the clipboard',async t=>{
  const f=await fixture(t);await open(f,'wiki/a.py');await f.click('Copy');await f.click('Rename');await f.answer('план.py');
  assert.equal(f.exists('wiki/план.py'),true);assert.match(f.text(),/Path: wiki\/план.py/);assert.match(f.text(),/Clipboard: 📄 wiki\/план.py/);
  await f.click('Rename');await f.answer('archive/2026/plan.py');assert.equal(f.read('archive/2026/plan.py'),'print("hello")');assert.match(f.text(),/Path: archive\/2026\/plan.py/);
  await f.click('↩️');await f.click('Rename');await f.answer('2025');assert.equal(f.exists('archive/2025/plan.py'),true);
});

test('Rename keeps an object that was cut, even when it is the renamed one',async t=>{
  const f=await fixture(t);await open(f,'wiki/a.py');await f.click('Cut');await f.click('↩️');await f.click('b.txt');await f.click('Rename');await f.answer('c.txt');
  assert.equal(f.exists('wiki/c.txt'),true);assert.match(f.text(),/Clipboard: ✂️ wiki\/a.py/);
  await f.click('↩️');await f.click('Rename');await f.answer('docs');assert.match(f.text(),/Clipboard: ✂️ docs\/a.py/);
  await f.click('Root');await f.click('target');await f.click('Move here');assert.equal(f.exists('target/a.py'),true);assert.match(f.text(),/Clipboard: empty/);
});

test('Rename explains a bad name and asks again; an occupied file name needs confirmation',async t=>{
  const f=await fixture(t);await open(f,'wiki/a.py');await f.click('Rename');await f.answer('../x');assert.match(f.text(),/Failed: /);assert.equal(f.exists('wiki/a.py'),true);
  await f.answer('b.txt');assert.match(f.text(),/Replace file: wiki\/b.txt\?/);assert.equal(f.read('wiki/b.txt'),'second');await f.click('Confirm');assert.equal(f.read('wiki/b.txt'),'print("hello")');assert.match(f.text(),/Path: wiki\/b.txt/);
});

test('Edit writes the exact answer, keeps the final newline and ignores a file changed meanwhile',async t=>{
  const f=await fixture(t);fs.writeFileSync(path.join(f.botRoot,'wiki/b.txt'),'second\n');await open(f,'wiki/b.txt');await f.click('Edit');
  await f.answer('# new\n  text');assert.equal(f.read('wiki/b.txt'),'# new\n  text\n');assert.match(f.text(),/Saved/);
  await f.click('Edit');fs.writeFileSync(path.join(f.botRoot,'wiki/b.txt'),'by the agent');await f.answer('mine');assert.equal(f.read('wiki/b.txt'),'by the agent');assert.match(f.text(),/changed/);
});

test('Edit is unavailable for binary and long files; long text is previewed',async t=>{
  const f=await fixture(t);fs.writeFileSync(path.join(f.botRoot,'wiki/c.bin'),Buffer.from([0,255]));fs.writeFileSync(path.join(f.botRoot,'wiki/d.txt'),'x'.repeat(5000));
  await open(f,'wiki/c.bin');assert(f.disabled('Edit'));await open(f,'wiki/d.txt');assert(f.disabled('Edit'));assert.match(f.text(),/x{3000}/);assert.match(f.text(),/first 3000 characters/);
});

test('New file creates an empty file, opens it and never replaces an existing one',async t=>{
  const f=await fixture(t);await open(f,'wiki');await f.click('New file');await f.answer('a.py');assert.match(f.text(),/already exists/);assert.equal(f.read('wiki/a.py'),'print("hello")');
  await f.answer('new.md');assert.equal(f.read('wiki/new.md'),'');assert.match(f.text(),/Path: wiki\/new.md/);await f.click('Edit');await f.answer('hello');assert.equal(f.read('wiki/new.md'),'hello');
});

test('.temp shows totals and removes only expired files; the folder itself stays',async t=>{
  const f=await fixture(t);fs.mkdirSync(path.join(f.botRoot,'.temp'));fs.writeFileSync(path.join(f.botRoot,'.temp/old'),'old');fs.writeFileSync(path.join(f.botRoot,'.temp/new'),'fresh');fs.utimesSync(path.join(f.botRoot,'.temp/old'),new Date(0),new Date(0));
  await open(f,'.temp');assert.match(f.text(),/Total: 2 files, 8 B/);assert.match(f.text(),/Older than 24 hours: 1 file, 3 B/);assert(f.disabled('Cut'));assert(f.disabled('Rename'));
  await f.click('Clean up');assert.equal(f.exists('.temp/old'),false);assert.equal(f.exists('.temp/new'),true);assert.match(f.text(),/Deleted: 1 file, 3 B/);
});

test('a request is cancelled by navigation and by losing the role',async t=>{
  const f=await fixture(t);await open(f,'wiki/a.py');await f.click('Rename');const asked=f.calls.findLast(c=>c.method==='sendMessage').response;await f.click('Root');
  assert.equal(await f.service.receive('b',{...f.message('x.py'),reply_to_message:asked}),false);assert.equal(f.exists('wiki/a.py'),true);
  await open(f,'wiki/a.py');await f.click('Rename');f.db.setRole('b',2,'user');await f.answer('x.py');assert.equal(f.exists('wiki/a.py'),true);
});

test('a hidden answer without a quote is accepted only when one request is open',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'browse-peers-')),wiki=path.join(root,'bots','b');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(wiki,{recursive:true});fs.writeFileSync(path.join(wiki,'a.txt'),'a');
  const f=panelFixture(t,{config:{dataDir:root,botsDir:path.join(root,'bots')}});
  await f.send('/browse a.txt',{chat:GROUP});await f.press('Rename');const rename=structuredClone(f.prompts.at(-1));
  await f.send('/triggers',{chat:GROUP});await f.press('Add');
  await f.answer('good assistant',{chat:GROUP,reply_to_message:undefined});assert.deepEqual(JSON.parse(f.db.getChat('b',GROUP).triggers??'[]'),[]);assert.equal(fs.existsSync(path.join(wiki,'a.txt')),true);
  await f.answer('b.txt',{chat:GROUP,reply_to_message:rename});assert.equal(fs.existsSync(path.join(wiki,'b.txt')),true);
  await f.answer('good assistant',{chat:GROUP,reply_to_message:undefined});assert.deepEqual(JSON.parse(f.db.getChat('b',GROUP).triggers),['good assistant']);
});

test('an upload invitation accepts only its own user, chat and unedited messages',async t=>{
  const f=await fixture(t);await open(f,'wiki');await f.click('Upload');const invitation=f.calls.findLast(c=>c.method==='sendMessage').response;
  const upload=(quote={},extra={})=>f.service.receive('b',{...f.message(),document:{file_id:'d',file_name:'up.txt',file_size:3},reply_to_message:{...structuredClone(invitation),...quote},...extra});
  for(const [quote,extra] of [[{edit_date:5}],[{},{edit_date:5}],[{},{from:{id:9}}],[{},{chat:{id:77,type:'private'}}],[{date:999}],[{from:{id:7}}]]){await upload(quote,extra);await f.service.idle();assert.equal(f.exists('wiki/up.txt'),false);}
  await upload();await f.service.idle();assert.equal(f.read('wiki/up.txt'),'uploaded');
});
