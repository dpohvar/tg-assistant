import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../../src/storage/database.mjs';
import {createCommandMenus} from '../../src/commands/menus.mjs';
import {menuFor} from '../../src/commands/registry.mjs';

const OWNER=1,GROUP=-100,T0=1_000_000_000;
const at=(type,extra={},language='')=>`${type}:${extra.chat_id??''}:${extra.user_id??''}:${language}`;
// Keeps command lists the way Telegram does, so tests assert on resulting lists.
function fakeTelegram(){
  const lists=new Map(),calls=[];
  const fake={lists,calls,before:()=>{},async call(botId,method,args,options){
    calls.push({botId,method,args});
    await fake.before({botId,method,args,options});
    const key=at(args.scope.type,args.scope,args.language_code);
    if(method==='setMyCommands')lists.set(key,args.commands);
    else if(method==='deleteMyCommands')lists.delete(key);
    else assert.fail('Unexpected method '+method);
    return true;
  }};
  return fake;
}
const apiError=(message,retryAfter)=>Object.assign(new Error(message),{code:'telegram_api_error',retryAfter});
function setup(t,{telegram=fakeTelegram(),...options}={}){
  const db=openDatabase(':memory:'),errors=[],clock={now:T0},services=[];
  db.registerBot({botId:'b',telegramId:42,username:'test',ownerId:OWNER});
  const service=(extra={})=>{const s=createCommandMenus({db,telegram,config:{serviceOwnerId:OWNER},now:()=>clock.now,onError:e=>errors.push(e),...options,...extra});services.push(s);return s;};
  t.after(async()=>{for(const s of services)s.close();for(const s of services)await s.idle();db.close();});
  return {db,telegram,errors,clock,service,menus:service(),
    group:(id=GROUP)=>db.saveChat('b',{id,type:'supergroup',title:'Group'}),
    rows:()=>db.sql.prepare('SELECT * FROM command_menus ORDER BY scope,chatId,userId').all()};
}
const inGroup=(userId,chatId=GROUP,extra={})=>({chat:{id:chatId,type:'supergroup'},from:{id:userId},...extra});
const inPrivate=userId=>({chat:{id:userId,type:'private'},from:{id:userId}});
const member=(user,chat=GROUP)=>at('chat_member',{chat_id:chat,user_id:user});
const personal=user=>at('chat',{chat_id:user});

test('start clears stale broad lists and publishes the public group list',async t=>{
  const {telegram,menus}=setup(t);
  for(const type of ['default','all_private_chats','all_group_chats','all_chat_administrators'])for(const language of ['','en','ru'])telegram.lists.set(at(type,{},language),[{command:'stale'}]);
  menus.start('b');await menus.idle();
  const broad=[...telegram.lists.keys()].filter(key=>!key.startsWith('chat:'));
  assert.deepEqual(broad,[at('all_group_chats')]);
  assert.deepEqual(telegram.lists.get(at('all_group_chats')),menuFor({role:null,group:true}));
});
test('broad lists are applied again on every start',async t=>{
  const {telegram,menus,service}=setup(t);
  menus.start('b');await menus.idle();telegram.lists.set(at('default'),[{command:'botfather'}]);
  const next=service();next.start('b');await next.idle();
  assert(!telegram.lists.has(at('default')));
});
test('start publishes private lists for the owner and role users once',async t=>{
  const {db,telegram,menus,service}=setup(t);
  db.setRole('b',2,'admin');db.setRole('b',3,'manager');db.setRole('b',4,'user');
  menus.start('b');await menus.idle();
  for(const [user,role] of [[1,'owner'],[2,'admin'],[3,'manager'],[4,'user']])assert.deepEqual(telegram.lists.get(personal(user)),menuFor({role}));
  telegram.calls.length=0;const next=service();next.start('b');await next.idle();
  assert.equal(telegram.calls.filter(c=>c.args.scope.type==='chat').length,0);
});
// Without a personal list, a manager's first command in a group is answered publicly.
test('managers get group lists at start, before writing there',async t=>{
  const {db,telegram,menus,group}=setup(t);group();group(-200);
  db.setRole('b',2,'admin');db.setRole('b',3,'manager');db.setRole('b',4,'user');menus.start('b');await menus.idle();
  for(const chat of [GROUP,-200])for(const [user,role] of [[OWNER,'owner'],[2,'admin'],[3,'manager']])assert.deepEqual(telegram.lists.get(member(user,chat)),menuFor({role,group:true}));
  assert(!telegram.lists.has(member(4)));
});
test('a promotion, an added group and a migrated group publish lists at once',async t=>{
  const {db,telegram,menus,group}=setup(t);group();menus.start('b');await menus.idle();
  db.setRole('b',2,'admin');menus.rolesChanged('b',[2]);await menus.idle();assert(telegram.lists.has(member(2)));
  group(-200);menus.joined('b',-200);await menus.idle();for(const user of [OWNER,2])assert(telegram.lists.has(member(user,-200)));
  group(-1007);menus.migrated('b',GROUP,-1007);await menus.idle();for(const user of [OWNER,2])assert(telegram.lists.has(member(user,-1007)));
});
test('a manager outside the group is skipped quietly and listed after the first message',async t=>{
  const {telegram,menus,group,errors,rows,clock}=setup(t);group();
  telegram.before=({args})=>{if(args.scope.type==='chat_member')throw apiError('Bad Request: user not found');};
  menus.start('b');await menus.idle();assert.deepEqual(errors,[]);assert(!rows().some(r=>r.scope==='chat_member'));
  const count=telegram.calls.length;clock.now+=600_000;menus.observe('b',inPrivate(OWNER));await menus.idle();assert.equal(telegram.calls.length,count);
  telegram.before=()=>{};menus.observe('b',inGroup(OWNER));await menus.idle();assert(telegram.lists.has(member(OWNER)));
});
test('a failed removal is finished by traffic from other people',async t=>{
  const {db,telegram,menus,clock,rows}=setup(t);db.setRole('b',2,'admin');menus.start('b');await menus.idle();
  telegram.before=()=>{throw Object.assign(new Error('lost'),{code:'telegram_transport_failed'});};
  db.sql.prepare('DELETE FROM roles').run();menus.rolesChanged('b',[2]);await menus.idle();telegram.before=()=>{};
  menus.observe('b',inPrivate(OWNER));await menus.idle();assert(telegram.lists.has(personal(2)));
  clock.now+=600_000;menus.observe('b',inPrivate(OWNER));await menus.idle();
  assert(!telegram.lists.has(personal(2)));assert(!rows().some(r=>r.userId===2));
});
test('a user who never opened the bot is not retried by other traffic',async t=>{
  const {db,telegram,menus,clock}=setup(t);db.setRole('b',2,'user');
  telegram.before=({args})=>{if(args.scope.chat_id===2)throw apiError('Bad Request: chat not found');};
  menus.start('b');await menus.idle();const count=telegram.calls.length;clock.now+=600_000;
  menus.observe('b',inPrivate(OWNER));await menus.idle();assert.equal(telegram.calls.length,count);
});
test('an unopened private chat is a normal state and is not reported; other refusals are',async t=>{
  const {db,telegram,menus,errors}=setup(t);db.setRole('b',2,'user');db.setRole('b',3,'user');
  telegram.before=({args})=>{if(args.scope.chat_id===2)throw apiError('Bad Request: chat not found');if(args.scope.chat_id===3)throw apiError('Forbidden');};
  menus.start('b');await menus.idle();assert.equal(errors.length,1);
});
test('a group list is not sent again on every message',async t=>{
  const {telegram,menus,group}=setup(t);group();
  menus.start('b');await menus.idle();
  menus.observe('b',inGroup(OWNER));await menus.idle();
  assert.deepEqual(telegram.lists.get(member(OWNER)),menuFor({role:'owner',group:true}));
  const count=telegram.calls.length;
  for(let i=0;i<20;i++){menus.observe('b',inGroup(OWNER));if(i%5===0)await menus.idle();}
  await menus.idle();assert.equal(telegram.calls.length,count);
});
test('plain users and people without a role get no personal group list',async t=>{
  const {db,telegram,menus,group,rows}=setup(t);group();db.setRole('b',4,'user');
  menus.start('b');await menus.idle();const count=telegram.calls.length;
  menus.observe('b',inGroup(4));menus.observe('b',inGroup(99));await menus.idle();
  assert.equal(telegram.calls.length,count);assert(!rows().some(r=>r.scope==='chat_member'&&r.userId!==OWNER));
});
test('anonymous, channel, senderless and unknown-group messages make no calls',async t=>{
  const {telegram,menus,group}=setup(t);group();menus.start('b');await menus.idle();const count=telegram.calls.length;
  menus.observe('b',inGroup(OWNER,GROUP,{sender_chat:{id:GROUP}}));
  menus.observe('b',{chat:{id:-5,type:'channel'},from:{id:OWNER}});
  menus.observe('b',{chat:{id:GROUP,type:'supergroup'}});
  menus.observe('b',inGroup(OWNER,-999));
  await menus.idle();assert.equal(telegram.calls.length,count);
});
test('known groups are cleaned of old lists once',async t=>{
  const {telegram,menus,service,group}=setup(t);group();
  for(const type of ['chat','chat_administrators'])for(const language of ['','en','ru'])telegram.lists.set(at(type,{chat_id:GROUP},language),[{command:'stale'}]);
  menus.start('b');await menus.idle();
  assert.deepEqual([...telegram.lists.keys()].filter(key=>key.includes(String(GROUP))),[member(OWNER)]);
  telegram.calls.length=0;const next=service();next.start('b');await next.idle();
  assert(!telegram.calls.some(c=>c.args.scope.chat_id===GROUP));
});
test('demotion shrinks lists and losing the role removes them',async t=>{
  const {db,telegram,menus,group,rows}=setup(t);group();db.setRole('b',2,'admin');
  menus.start('b');menus.observe('b',inGroup(2));await menus.idle();assert(telegram.lists.has(member(2)));
  db.setRole('b',2,'user');menus.rolesChanged('b',[2]);await menus.idle();
  assert(!telegram.lists.has(member(2)));assert.deepEqual(telegram.lists.get(personal(2)),menuFor({role:'user'}));
  db.sql.prepare('DELETE FROM roles').run();menus.rolesChanged('b',[2]);await menus.idle();
  assert(!telegram.lists.has(personal(2)));assert(!rows().some(r=>r.userId===2));
});
test('a failed demotion is completed after restart',async t=>{
  const {db,telegram,menus,service,group,rows}=setup(t);group();db.setRole('b',2,'admin');
  menus.start('b');menus.observe('b',inGroup(2));await menus.idle();
  telegram.before=({method})=>{if(method==='deleteMyCommands')throw apiError('Bad Request');};
  db.sql.prepare('DELETE FROM roles').run();menus.rolesChanged('b',[2]);await menus.idle();
  assert(telegram.lists.has(member(2)));menus.close();
  telegram.before=()=>{};const next=service();next.start('b');await next.idle();
  assert(!telegram.lists.has(member(2)));assert(!telegram.lists.has(personal(2)));assert(!rows().some(r=>r.userId===2));
});
test('a list whose first delivery was never confirmed is still removed after restart',async t=>{
  const {db,telegram,menus,service,group}=setup(t);group();db.setRole('b',2,'admin');menus.start('b');await menus.idle();
  // Telegram applies the list, but the response is lost.
  telegram.before=({args})=>{if(args.scope.type==='chat_member'){telegram.lists.set(member(2),args.commands);throw Object.assign(new Error('lost'),{code:'telegram_transport_failed'});}};
  menus.observe('b',inGroup(2));await menus.idle();menus.close();
  telegram.before=()=>{};db.sql.prepare('DELETE FROM roles').run();
  const next=service();next.start('b');await next.idle();assert(!telegram.lists.has(member(2)));
});
test('the last role wins when a request is in flight',async t=>{
  const {db,telegram,menus,group}=setup(t);group();menus.start('b');await menus.idle();
  let release,entered;const held=new Promise(resolve=>release=resolve),waiting=new Promise(resolve=>entered=resolve);
  telegram.before=async({args})=>{if(args.scope.type==='chat_member'){entered();await held;}};
  db.setRole('b',2,'admin');menus.rolesChanged('b',[2]);menus.observe('b',inGroup(2));await waiting;
  db.sql.prepare('DELETE FROM roles').run();menus.rolesChanged('b',[2]);release();await menus.idle();
  assert(!telegram.lists.has(member(2)));assert(!telegram.lists.has(personal(2)));
});
test('one failing scope does not stop the others and logs no identity',async t=>{
  const {db,telegram,menus,errors}=setup(t);db.setRole('b',2,'user');
  telegram.before=({args})=>{if(args.scope.type==='default'||args.scope.chat_id===OWNER)throw apiError('Forbidden');};
  menus.start('b');await menus.idle();
  assert(telegram.lists.has(personal(2)));assert(telegram.lists.has(at('all_group_chats')));
  assert(errors.length);for(const error of errors){assert.deepEqual(Object.keys(error).sort(),['botId','code','scope']);assert.equal(error.code,'telegram_api_error');}
});
test('failed lists retry after ten minutes; a role change does not wait',async t=>{
  const {telegram,menus,group,clock}=setup(t);menus.start('b');await menus.idle();group();
  const count=()=>telegram.calls.filter(c=>c.args.scope.type==='chat_member').length;
  telegram.before=({args})=>{if(args.scope.type==='chat_member')throw apiError('Bad Request');};
  menus.observe('b',inGroup(OWNER));await menus.idle();assert.equal(count(),1);
  clock.now=T0+599_000;menus.observe('b',inGroup(OWNER));await menus.idle();assert.equal(count(),1);
  clock.now=T0+600_000;menus.observe('b',inGroup(OWNER));await menus.idle();assert.equal(count(),2);
  menus.rolesChanged('b',[OWNER]);await menus.idle();assert.equal(count(),3);
});
test('a failed broad scope is retried by a later message',async t=>{
  const {telegram,menus,clock}=setup(t);telegram.lists.set(at('default'),[{command:'stale'}]);
  telegram.before=({args})=>{if(args.scope.type==='default')throw apiError('Bad Request');};
  menus.start('b');await menus.idle();telegram.before=()=>{};
  menus.observe('b',inPrivate(OWNER));await menus.idle();assert(telegram.lists.has(at('default')));
  clock.now+=600_000;menus.observe('b',inPrivate(OWNER));await menus.idle();assert(!telegram.lists.has(at('default')));
});
test('a user who had not opened the bot gets the list with the first message',async t=>{
  const {telegram,menus}=setup(t);
  telegram.before=({args})=>{if(args.scope.type==='chat')throw apiError('Bad Request: chat not found');};
  menus.start('b');await menus.idle();telegram.before=()=>{};
  menus.observe('b',inPrivate(OWNER));await menus.idle();assert(telegram.lists.has(personal(OWNER)));
});
test('retry_after repeats the call without delaying another bot',async t=>{
  const sleeps=[];let wake;const slept=new Promise(resolve=>wake=resolve);
  const {db,telegram,menus}=setup(t,{sleep:async ms=>{sleeps.push(ms);await slept;}});
  db.registerBot({botId:'c',telegramId:43,username:'other',ownerId:OWNER});let limited=true;
  telegram.before=({botId})=>{if(botId==='b'&&limited){limited=false;throw apiError('Too Many Requests',7);}};
  menus.start('b');menus.start('c');
  while(!db.sql.prepare("SELECT 1 FROM command_menus WHERE botId='c' AND hash IS NOT NULL").get())await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(sleeps,[7000]);assert(!db.sql.prepare("SELECT 1 FROM command_menus WHERE botId='b'").get());
  wake();await menus.idle();assert(db.sql.prepare("SELECT 1 FROM command_menus WHERE botId='b' AND hash IS NOT NULL").get());
});
test('a permanently limited call stops after three attempts',async t=>{
  const {telegram,menus}=setup(t,{sleep:async()=>{}});
  telegram.before=({args})=>{if(args.scope.type==='chat')throw apiError('Too Many Requests',1);};
  menus.start('b');await menus.idle();assert.equal(telegram.calls.filter(c=>c.args.scope.type==='chat').length,3);
});
test('rejoining a group restores current lists and drops outdated ones',async t=>{
  const {db,telegram,menus,group,rows}=setup(t);group();db.setRole('b',2,'admin');menus.start('b');
  menus.observe('b',inGroup(OWNER));menus.observe('b',inGroup(2));await menus.idle();
  db.sql.prepare('DELETE FROM chats WHERE chatId=?').run(GROUP);db.sql.prepare('DELETE FROM roles').run();telegram.calls.length=0;
  menus.rolesChanged('b',[2]);await menus.idle();
  assert(!telegram.calls.some(c=>c.args.scope.type==='chat_member'));assert(rows().some(r=>r.scope==='chat_member'&&r.userId===2&&r.hash===null));
  telegram.lists.delete(member(OWNER));group();menus.joined('b',GROUP);await menus.idle();
  assert(telegram.lists.has(member(OWNER)));assert(!telegram.lists.has(member(2)));
});
test('group migration forgets the old chat',async t=>{
  const {menus,group,rows}=setup(t);group();menus.start('b');menus.observe('b',inGroup(OWNER));await menus.idle();
  group(-1007);menus.migrated('b',GROUP,-1007);await menus.idle();assert(!rows().some(r=>r.chatId===GROUP));
});
test('removing a bot during a request leaves no rows or rejections',async t=>{
  const {db,telegram,menus,rows}=setup(t);let entered;const waiting=new Promise(resolve=>entered=resolve);
  telegram.before=({args})=>{if(args.scope.type==='chat'){entered();return new Promise(()=>{});}};
  menus.start('b');await waiting;menus.close('b');db.sql.prepare('DELETE FROM bots').run();
  await menus.idle();assert.deepEqual(rows(),[]);
  menus.observe('b',inPrivate(OWNER));menus.rolesChanged('b',[OWNER]);menus.joined('b',GROUP);menus.migrated('b',GROUP,-1007);await menus.idle();assert.deepEqual(rows(),[]);
});
test('a bot registered again after removal is synchronized',async t=>{
  const {telegram,menus}=setup(t);menus.start('b');await menus.idle();menus.close('b');telegram.lists.clear();
  menus.start('b');await menus.idle();assert(telegram.lists.has(at('all_group_chats')));
});
test('the master gets only its owner list and stores nothing',async t=>{
  const {telegram,menus,rows}=setup(t);telegram.lists.set(at('all_group_chats',{},'ru'),[{command:'stale'}]);
  menus.start('master');await menus.idle();
  assert.deepEqual([...telegram.lists],[[personal(OWNER),menuFor({master:true})]]);assert.deepEqual(rows(),[]);
  const count=telegram.calls.length;menus.observe('master',inPrivate(OWNER));await menus.idle();assert.equal(telegram.calls.length,count);
});
