import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fixture} from '../helpers/browse.mjs';
import {gitRun} from '../../src/git/operations.mjs';
import {createGitAccess} from '../../src/browse/git.mjs';

const who=['-c','user.name=Test','-c','user.email=test@localhost'];
// A bot directory connected to a real local repository.
async function repo(t,{ephemeral=false,configured=true,setup}={}){
  let env;const f=await fixture(t,{ephemeral,git:value=>{env=value;return createGitAccess({...value,setup});}});
  const remote=path.join(path.dirname(path.dirname(f.botRoot)),'remote');
  if(configured){
    fs.mkdirSync(remote);await gitRun(remote,['init','--bare','-b','main']);await gitRun(f.botRoot,['init','-b','main']);await gitRun(f.botRoot,['add','.']);await gitRun(f.botRoot,[...who,'commit','-m','initial']);
    await gitRun(f.botRoot,['remote','add','origin',remote]);await gitRun(f.botRoot,['push','-u','origin','main']);
    f.db.sql.prepare('INSERT INTO git_settings VALUES(?,?,?,?)').run('b','main','https://example.com/me/wiki',null);
  }
  return {...f,get current(){return f.current;},remote,env,open:async(dir,options)=>{await f.service.open('b',f.message(),dir??'.',options);await f.service.idle();},press:async(...args)=>{await f.click(...args);await f.service.idle();},reply:async text=>{await f.answer(text);await f.service.idle();}};
}

test('the root counts changes and the Git screen lists them with readable names',async t=>{
  const f=await repo(t);fs.writeFileSync(path.join(f.botRoot,'wiki/план.md'),'x');fs.writeFileSync(path.join(f.botRoot,'wiki/a.py'),'changed');
  await f.open();assert.deepEqual(f.rows().at(-1),['New file','🌿 Git · 2 changes']);
  await f.press('🌿 Git');assert.match(f.text(),/Branch \| main/);assert.match(f.text(),/Remote \| https:\/\/example.com\/me\/wiki/);assert.match(f.text(),/Token \| absent/);assert.match(f.text(),/Changed files: 2/);assert.match(f.text(),/план\.md/);assert.match(f.text(),/\/git setup BRANCH/);
  await f.press('↩️');assert.match(f.text(),/🏠 Root/);
});

test('groups have no Git button and an unconfigured bot explains the command',async t=>{
  const g=await repo(t,{ephemeral:true});await g.open();assert.deepEqual(g.rows().at(-1),['New file']);
  const f=await repo(t,{configured:false});await f.open();assert.deepEqual(f.rows().at(-1),['New file','🌿 Git · not set up']);await f.press('🌿 Git');assert.match(f.text(),/not set up/);assert(f.disabled('Sync'));
});

test('Sync asks for a commit message, pushes and reports an already synced state',async t=>{
  const f=await repo(t);fs.writeFileSync(path.join(f.botRoot,'wiki/n.md'),'n');await f.open('.',{screen:'git'});await f.press('Sync');
  await f.reply('Title\n\nBody');assert.equal(await gitRun(f.remote,['log','-1','--format=%B','main']),'Title\n\nBody');assert.match(f.text(),/Synced\. Commit [0-9a-f]+/);assert.match(f.text(),/Changed files: 0/);
  await f.press('Sync');assert.match(f.text(),/already synced/);
});

test('ready commits are pushed without a message and a failed push names the local commit',async t=>{
  const f=await repo(t);fs.writeFileSync(path.join(f.botRoot,'wiki/n.md'),'n');await gitRun(f.botRoot,['add','.']);await gitRun(f.botRoot,[...who,'commit','-m','ready']);
  await f.open('.',{screen:'git'});assert.match(f.text(),/Unpushed commits: 1/);await f.press('Sync');assert.equal(await gitRun(f.remote,['log','-1','--format=%s','main']),'ready');
  fs.renameSync(f.remote,f.remote+'-gone');fs.writeFileSync(path.join(f.botRoot,'wiki/m.md'),'m');await f.press('Sync');await f.reply('later');
  assert.match(f.text(),/Failed: .*push/i);assert.match(f.text(),/local commit [0-9a-f]+/);assert.match(f.text(),/Unpushed commits: 1/);
});

test('git setup names the losses, hides the token and changes nothing before Confirm',async t=>{
  const done=[];const f=await repo(t,{setup:async(botId,parts)=>{done.push([botId,parts]);}});fs.writeFileSync(path.join(f.botRoot,'wiki/n.md'),'n');
  const order=[];await f.open('.',{setup:['dev','https://example.com/new','hidden-token'],drop:async()=>{order.push(f.calls.length);return true;}});
  assert.deepEqual(order,[0],'the command is deleted before the panel opens');assert.equal(f.calls[0].args.reply_parameters,undefined);
  assert.match(f.text(),/dev/);assert.match(f.text(),/https:\/\/example.com\/new/);assert.match(f.text(),/1 changed file and 0 unpushed commits/);assert.match(f.text(),/contexts of all agents/);assert.deepEqual(done,[]);
  await f.press('Confirm');assert.deepEqual(done,[['b',['dev','https://example.com/new','hidden-token']]]);assert.equal(JSON.stringify(f.calls).includes('hidden-token'),false);
});

test('a pending token disappears on Cancel, navigation and a new command',async t=>{
  const done=[];const f=await repo(t,{setup:async()=>{done.push(1);}});const setup={setup:['dev','https://example.com/new','hidden-token'],drop:async()=>false};
  for(const leave of [()=>f.press('Cancel'),()=>f.press('↩️'),()=>f.open('.',{screen:'git'})]){await f.open('.',setup);assert.match(f.text(),/could not be deleted/);await leave();assert.equal(f.buttons().some(b=>b.text==='Confirm'),false);}
  assert.deepEqual(done,[]);
});

test('bad setup arguments fail before the panel opens and a failed clone keeps the files',async t=>{
  const f=await repo(t,{setup:async()=>{throw new Error('Git branch not found.');}});
  for(const setup of [['-x','https://e.com/r'],['main','http://e.com/r'],['main','https://user:pw@e.com/r'],['main','nonsense'],['a','https://e.com/r','t','extra']])await assert.rejects(async()=>f.service.open('b',f.message(),'.',{setup,drop:async()=>true}));
  assert.equal(f.calls.length,0);await f.open('.',{setup:['dev'],drop:async()=>true});await f.press('Confirm');assert.match(f.text(),/Failed: Git branch not found/);assert.equal(f.exists('wiki/a.py'),true);
});
