import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../../src/storage/database.mjs';
import {createCommands} from '../../src/commands/router.mjs';
import {createControlPanel} from '../../src/panels/control.mjs';
import {createMcpActions} from '../../src/mcp/actions.mjs';
import {createMcpStore} from '../../src/mcp/store.mjs';
import {withPanels} from '../helpers/panel.mjs';

function setup(t,{testMcp=async()=>({authStatus:'oAuth',tools:['search','create']}),oauth={}}={}){
  const db=openDatabase(':memory:');db.registerBot({botId:'b',telegramId:42,username:'bot',ownerId:1});db.setRole('b',2,'admin');db.setRole('b',3,'user');db.saveChat('b',{id:1,type:'private'});
  const calls=[],refresh=[],log=[],store=createMcpStore(db);
  const ui=withPanels({call:async(_b,method,args)=>{calls.push({method,args});return {};}});
  const mcpOAuth={cancel:async()=>log.push('cancel'),logout:async(_b,e)=>{log.push('logout '+e.name);},withConnection:(_b,_n,fn)=>fn(),...oauth};
  const mcp=createMcpActions({db,mcpOAuth,requestMcpRefresh:b=>refresh.push(b)});
  const panels=createControlPanel({db,telegram:ui.telegram,scheduler:{},agentControl:{},models:async()=>[],testMcp,mcp,vault:null,config:{}});
  const router=createCommands({db,telegram:ui.telegram,panels,mcpOAuth,mcp,clock:()=>1000});
  t.after(async()=>{panels.close();await panels.idle();db.close();});let id=10;
  const send=async(text,{user=1,entities,chat={id:user,type:'private'}}={})=>{await router.handle('b',{message_id:++id,date:1,from:{id:user},chat,text,entities});await panels.idle();};
  return {db,store,calls,refresh,log,ui,panels,text:()=>ui.text(),has:n=>Boolean(ui.find(n)?.callback_data),press:async(n,o)=>{await ui.press({callback:panels.callback},n,o);await panels.idle();},send,
    set:(name,config,options)=>{const text=`/mcp set ${name} ${config}`;return send(text,{entities:[{type:'pre',offset:text.length-config.length,length:config.length}],...options});}};
}
const URL='url="https://mcp.test/path?key=canary"\n[http_headers]\nAuthorization="Bearer canary"';

test('the list opens before the checks finish and shows each state without errors or secrets',async t=>{
  let release;const wait=new Promise(r=>release=r);
  const f=setup(t,{testMcp:async(_b,e)=>{await wait;if(e.name==='down')throw Error('canary');if(e.name==='login')throw Object.assign(Error('canary'),{code:'mcp_auth_required'});return {authStatus:e.name==='half'?'notLoggedIn':'oAuth',tools:['x']};}});
  for(const name of ['ok','off','login','half','down'])f.store.set('b',name,{url:'https://mcp.test/p?key=canary',...(name==='off'?{enabled:false}:{})});
  const opening=f.send('/mcp');await new Promise(r=>setTimeout(r,20));assert.match(f.text(),/ok\].*checking…/);assert.match(f.text(),/off\].*disabled/);release();await opening;
  assert.match(f.text(),/ok\].*connected/);assert.match(f.text(),/login\].*authorization required/);assert.match(f.text(),/half\].*authorization required/);assert.match(f.text(),/down\].*unavailable/);assert.equal(JSON.stringify(f.calls).includes('canary'),false);
});

test('one slow server does not hide the answers of the others',async t=>{
  let release;const wait=new Promise(r=>release=r);const f=setup(t,{testMcp:async(_b,e)=>{if(e.name==='slow')await wait;return {tools:[]};}});f.store.set('b','fast',{url:'https://a.test'});f.store.set('b','slow',{url:'https://b.test'});
  const opening=f.send('/mcp');for(let i=0;i<50&&!/fast\].*connected/.test(f.text());i++)await new Promise(r=>setTimeout(r,5));assert.match(f.text(),/fast\].*connected/);assert.match(f.text(),/slow\].*checking/);await f.ui.press({callback:f.panels.callback},'fast');assert.match(f.text(),/🔌 fast/);release();await opening;assert.match(f.text(),/🔌 fast/);
});

test('the card shows tools and settings with hidden values',async t=>{
  const f=setup(t);await f.set('linear',URL);assert.match(f.text(),/Server \| https:\/\/mcp.test/);assert.match(f.text(),/Status \| connected/);assert.match(f.text(),/Tools \| 2/);
  await f.press('Tools');assert.match(f.text(),/search/);await f.press('↩️');await f.press('Settings');assert.match(f.text(),/\[hidden\]/);assert.equal(JSON.stringify(f.calls).includes('canary'),false);
});

test('set saves a new server, deletes the command first and asks before replacing',async t=>{
  const f=setup(t);await f.set('linear',URL);assert.equal(f.store.get('b','linear').config.http_headers.Authorization,'Bearer canary');assert.deepEqual(f.refresh,['b']);
  const order=f.calls.map(c=>c.method).filter(m=>['deleteMessage','sendRichMessage'].includes(m));assert.deepEqual(order,['deleteMessage','sendRichMessage']);
  await f.set('linear','url="https://new.test"');assert.match(f.text(),/Replace the settings of linear\?/);assert.equal(new globalThis.URL(f.store.get('b','linear').config.url).host,'mcp.test');await f.press('Cancel');assert.equal(f.has('Confirm'),false);
  await f.set('linear','url="https://new.test"');await f.press('Confirm');assert.equal(f.store.get('b','linear').config.url,'https://new.test');assert.deepEqual(f.log.filter(x=>x!=='cancel'),['logout linear']);
});

test('invalid settings keep the old ones and are never echoed',async t=>{
  const f=setup(t);await f.set('linear',URL);const before=f.calls.length;
  await f.set('linear','badcanary');await f.send('/mcp set linear canary');await f.set('1bad',URL);await f.set('linear',URL,{user:3});await f.set('linear',URL,{chat:{id:-5,type:'group'}});
  const calls=f.calls.slice(before);assert.equal(calls.filter(c=>c.method==='deleteMessage').length,5);assert.equal(JSON.stringify(calls).includes('canary'),false);assert.equal(f.store.revision('b'),1);
});

test('log out and delete ask first; failed credential cleanup keeps the server',async t=>{
  const f=setup(t);f.store.set('b','linear',{url:'https://mcp.test'});await f.send('/mcp linear');await f.press('Log out');assert.deepEqual(f.log,[]);await f.press('Confirm');assert(f.log.includes('logout linear'));
  await f.press('Delete');await f.press('Confirm');assert.equal(f.store.get('b','linear'),null);assert.match(f.text(),/MCP connections/);
  const g=setup(t,{oauth:{logout:async()=>{throw Object.assign(Error('Cleanup failed'),{safe:true});}}});g.store.set('b','linear',{url:'https://mcp.test'});await g.send('/mcp linear');await g.press('Delete');await g.press('Confirm');assert(g.store.get('b','linear'));assert.match(g.text(),/Failed: Cleanup failed/);
});

test('a card that needs a login names the command, and former subcommands only open screens',async t=>{
  const f=setup(t,{testMcp:async()=>{throw Object.assign(Error('x'),{code:'mcp_auth_required'});}});f.store.set('b','linear',{url:'https://mcp.test'});
  await f.send('/mcp show linear');assert.match(f.text(),/\/mcp auth linear/);assert.match(f.text(),/Press “Settings”/);
  for(const [text,hint] of [['/mcp delete linear',/Press “Delete”/],['/mcp logout linear',/Press “Log out”/],['/mcp test linear',/🔌 linear/],['/mcp list',/MCP connections/]]){await f.send(text);assert.match(f.text(),hint);}
  assert(f.store.get('b','linear'));assert.deepEqual(f.log,[]);await f.send('/mcp missing');assert.match(f.calls.findLast(c=>c.method==='sendMessage').args.text,/not found/);
});
