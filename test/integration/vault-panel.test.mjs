import test from 'node:test';
import assert from 'node:assert/strict';
import {panelFixture,GROUP} from '../helpers/control-panel.mjs';
import {createVault} from '../../src/storage/vault.mjs';

const setup=t=>{const f=panelFixture(t);const vault=createVault(f.db);return {...f,vault,value:name=>vault.get('b',name).value};};

test('/vault lists names and a card never shows the value',async t=>{
  const f=setup(t);await f.send('/vault');assert.match(f.text(),/No secrets/);assert.match(f.text(),/\/vault set NAME VALUE/);
  f.vault.set('b','github_token','canary-1');await f.send('/vault',{user:4});assert.match(f.text(),/github_token/);await f.press('github_token',{user:4});assert.match(f.text(),/\/vault set github_token VALUE/);
  await f.send('/vault github_token');assert.match(f.text(),/🔑 github_token/);assert.equal(JSON.stringify(f.calls).includes('canary-1'),false);
});

test('a new secret is saved at once, after its command is deleted and without quoting it',async t=>{
  const f=setup(t);await f.send('/vault set KEY canary-2');assert.equal(f.value('KEY'),'canary-2');assert.match(f.text(),/Secret saved/);
  const order=f.calls.map(c=>c.method).filter(m=>['deleteMessage','sendRichMessage'].includes(m));assert.deepEqual(order,['deleteMessage','sendRichMessage']);
  assert.equal(f.calls.find(c=>c.method==='sendRichMessage').args.reply_parameters,undefined);assert.equal(JSON.stringify(f.calls).includes('canary-2'),false);
  assert.equal(f.db.sql.prepare('SELECT count(*) n FROM messages').get().n,0);
});

test('an existing secret is replaced only after Confirm and a dismissed value is forgotten',async t=>{
  const f=setup(t);f.vault.set('b','KEY','old');
  for(const leave of [()=>f.press('Cancel'),()=>f.send('/vault')]){await f.send('/vault set KEY canary-3');assert.match(f.text(),/Replace the value of KEY\?/);assert.equal(f.value('KEY'),'old');await leave();assert.equal(f.has('Confirm'),false);}
  await f.send('/vault set KEY canary-3');await f.press('Confirm');assert.equal(f.value('KEY'),'canary-3');assert.equal(JSON.stringify(f.calls).includes('canary-3'),false);
});

test('a role lost before Confirm keeps the old value',async t=>{
  const f=setup(t);f.vault.set('b','KEY','old');await f.send('/vault set KEY new',{user:4});f.db.setRole('b',4,'user');await f.press('Confirm',{user:4});assert.equal(f.value('KEY'),'old');
});

test('invalid or misplaced secrets are not saved, not echoed and still deleted',async t=>{
  const f=setup(t);
  for(const [text,options] of [['/vault set 1bad canary-4'],['/vault set KEY canary-4 extra'],['/vault set KEY'],['/vault set KEY canary-4',{chat:GROUP}],['/vault set KEY canary-4',{user:3,chat:GROUP}],['/vault set KEY canary-4',{user:2}]]){
    const before=f.calls.length;await f.send(text,options);const calls=f.calls.slice(before);assert(calls.some(c=>/^delete/.test(c.method)),text);assert.equal(JSON.stringify(calls).includes('canary-4'),false);
  }
  assert.deepEqual(f.vault.list('b'),[]);
});

test('a command that cannot be deleted is reported',async t=>{
  const f=panelFixture(t,{reply:m=>m==='deleteMessage'?new Error('no rights'):undefined});await f.send('/vault set KEY canary-5');assert.match(f.text(),/could not be deleted/);assert.match(f.text(),/Secret saved/);
  await f.send('/vault set KEY a b');assert.match(f.lastText(),/could not be deleted/);
});

test('deletion needs a confirmation; a vanished secret returns to the list',async t=>{
  const f=setup(t);f.vault.set('b','A','1');f.vault.set('b','B','2');await f.send('/vault A');await f.press('Delete');assert.equal(f.value('A'),'1');assert.match(f.text(),/lose access/);await f.press('Confirm');assert.deepEqual(f.vault.list('b'),['B']);assert.match(f.text(),/🔑 Secrets/);
  await f.press('B');f.vault.delete('b','B');await f.press('🔄');assert.match(f.text(),/no longer exists/);assert.match(f.text(),/No secrets/);
});

test('former subcommands change nothing',async t=>{
  const f=setup(t);f.vault.set('b','A','1');await f.send('/vault delete A');assert.equal(f.value('A'),'1');assert.match(f.text(),/🔑 A/);assert.match(f.text(),/Press “Delete”/);await f.send('/vault list');assert.match(f.text(),/🔑 Secrets/);
});
