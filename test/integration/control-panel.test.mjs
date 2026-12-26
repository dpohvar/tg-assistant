import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../../src/storage/database.mjs';
import {createController} from '../../src/controller.mjs';
import {withPanels} from '../helpers/panel.mjs';
import {waitFor} from '../helpers/wait-for.mjs';

const model=(name,recommended,efforts,extra={})=>({model:name,defaultReasoningEffort:recommended,supportedReasoningEfforts:efforts.map(reasoningEffort=>({reasoningEffort})),...extra});
const CATALOG=[model('m1','low',['low','high']),model('m2','medium',['medium'],{isDefault:true}),model('secret','low',['low'],{hidden:true})];
const HOME=1,GROUP=-100;
function fixture(t,{agent={},models=async()=>CATALOG,time=()=>1000}={}){
  const db=openDatabase(':memory:');db.registerBot({botId:'b',telegramId:42,username:'bot',ownerId:1,defaultModel:'m1',defaultEffort:'low'});
  db.setRole('b',2,'user');db.setRole('b',3,'manager');db.setRole('b',4,'admin');
  for(const id of [1,2,3,4])db.saveChat('b',{id,type:'private',first_name:'User '+id});db.saveChat('b',{id:GROUP,type:'supergroup',title:'Семья <b>'});
  const sent=[],calls=[],errors=[],deleted=[];
  const ui=withPanels({call:async(bot,method,args)=>{calls.push({method,args});if(method==='sendMessage')sent.push(args);return ui?.reply?.(method,args)??{};}});
  const c=createController({db,clock:time,onError:e=>errors.push(e),telegram:ui.telegram,agent:{run:async()=>{},deleteSession:async id=>{deleted.push(id);},models,...agent}});
  t.after(async()=>{c.close();await c.idle();db.close();});
  let id=100;
  const send=async(text,{user=1,chat=user,ephemeral=chat<0}={})=>{await c.receive('b',{message:{message_id:ephemeral?0:++id,...(ephemeral?{ephemeral_message_id:++id,receiver_user:{id:42}}:{}),date:1,from:{id:user},chat:{id:chat,type:chat<0?'supergroup':'private'},text}});await c.idle();};
  const press=async(name,options)=>{await ui.press(c,name,options);await c.idle();};
  const alert=()=>calls.filter(x=>x.method==='answerCallbackQuery'&&x.args.text).at(-1)?.args.text;
  const has=name=>Boolean(ui.find(name)?.callback_data);
  return {db,c,ui,send,press,sent,calls,errors,deleted,alert,has,text:()=>ui.text()};
}

test('/agent shows the current chat agent and changes model and effort in one press',async t=>{
  const f=fixture(t);const a=f.db.ensureAgent('b',HOME);await f.send('/agent');
  assert.match(f.text(),/🤖 This chat/);assert.match(f.text(),/Status \| 🟢 Enabled · idle \[Turn off\]/);assert.match(f.text(),/Queue \| 0\/10/);
  assert.match(f.text(),/Model \| \[✓ m1\] \[m2\] \[More…\]/);assert.match(f.text(),/Effort \| \[✓ low\] \[high\]/);assert.match(f.text(),/Context \| Usage unknown \[Compact\] \[Clear\]/);
  const table=f.ui.current.rich_message.blocks.find(b=>b.type==='table');assert.equal(table.cells.length,5);
  await f.press('high');assert.deepEqual([f.db.agent('b',HOME).model,f.db.agent('b',HOME).effort],['m1','high']);assert.match(f.text(),/Applies from the next turn/);
  await f.press('m2');assert.deepEqual([f.db.agent('b',HOME).model,f.db.agent('b',HOME).effort],['m2','medium']);assert.match(f.text(),/Effort changed to medium/);
  await f.press('More…');assert(f.has('secret'));await f.press('secret');assert.equal(f.db.agent('b',HOME).model,'secret');
  await f.press('🔄');assert.match(f.text(),/✓ secret/);assert.equal(f.db.agent('b',HOME).agentId,a.agentId);assert.deepEqual(f.errors,[]);
});

test('turning off and clearing wait for confirmation; turning on does not',async t=>{
  const f=fixture(t);f.db.ensureAgent('b',HOME);f.db.sql.prepare("UPDATE agents SET threadId='t' WHERE chatId=1").run();const on=()=>f.db.getChat('b',HOME).agentEnabled;
  await f.send('/agent');await f.press('Clear');assert.deepEqual(f.deleted,[]);assert.match(f.text(),/forget the current conversation/);
  await f.press('Cancel');assert.deepEqual(f.deleted,[]);assert.equal(f.has('Confirm'),false);
  await f.press('Clear');await f.press('Confirm');assert.equal(f.deleted.length,1);assert.match(f.text(),/Context cleared\./);
  await f.press('Turn off');assert.equal(on(),1);assert.match(f.text(),/context and waiting messages will be discarded/);
  await f.press('More…');assert.equal(f.has('Confirm'),false,'another action withdraws the confirmation');
  await f.press('Turn off');await f.press('Confirm');assert.equal(on(),0);assert.match(f.text(),/⚪ Off/);
  await f.press('Turn on');assert.equal(on(),1);assert.match(f.text(),/🟢 Enabled/);
});

test('a chat without an agent offers the defaults but no model choice until it is turned on',async t=>{
  const f=fixture(t);await f.send('/agent',{user:4,chat:GROUP});
  assert.match(f.text(),/not created yet/);assert.match(f.text(),/✓ m1/);assert.equal(f.has('m2'),false);assert.equal(f.has('Clear'),false);assert.equal(f.db.agent('b',GROUP),null);
  await f.press('Turn on',{user:4});assert.equal(f.db.getChat('b',GROUP).agentEnabled,1);assert(f.has('m2'));
});

test('users and managers get only local controls; the group panel is private to its caller',async t=>{
  const f=fixture(t);f.db.ensureAgent('b',2);await f.send('/agent',{user:2});
  for(const hidden of ['m2','Compact','Messages','All chats'])assert.equal(f.ui.find(hidden),undefined,hidden);assert.doesNotMatch(f.text(),/Model|Effort|Usage/);assert(f.has('Turn off'));assert(f.has('Clear'));
  await f.send('/agent',{user:2,chat:GROUP});assert.match(f.sent.at(-1).text,/required role|Access denied/);
  await f.send('/agent',{user:3,chat:GROUP});const open=f.calls.findLast(x=>x.method==='sendRichMessage').args;assert.equal(open.ephemeral_message_parameters.receiver_user_id,3);
  const before=f.text();await f.press('Turn on',{user:2});assert.equal(f.text(),before);assert.notEqual(f.db.getChat('b',GROUP).agentEnabled,1);
  await f.press('Turn on',{user:3});assert.equal(f.db.getChat('b',GROUP).agentEnabled,1);
});

test('a role removed while the panel is open blocks buttons and a pending confirmation',async t=>{
  const f=fixture(t);f.db.ensureAgent('b',4);f.db.ensureAgent('b',HOME);await f.send('/agent',{user:4});
  const modelButton=f.ui.find('m2').callback_data,view=structuredClone(f.ui.current);
  f.db.setRole('b',4,'user');await f.press('m2',{user:4,data:modelButton,view});assert.equal(f.db.agent('b',4).model,'m1');assert.match(f.text(),/Access denied/);assert.equal(f.ui.find('m2'),undefined);
  f.db.setRole('b',4,'admin');await f.send(`/agent ${f.db.agent('b',HOME).agentId}`,{user:4});await f.press('Turn off',{user:4});
  f.db.setRole('b',4,'user');await f.press('Confirm',{user:4});assert.equal(f.db.getChat('b',HOME).agentEnabled,1);assert.match(f.alert(),/Access denied/);
});

test('all chats lists chats with and without agents and opens the same card',async t=>{
  const f=fixture(t);f.db.saveChat('b',{id:-7,type:'channel',title:'News'});f.db.ensureAgent('b',HOME);const other=f.db.ensureAgent('b',2);await f.send('/agent');await f.press('All chats');
  assert.match(f.text(),/🟢 User 2\]  m1/);assert.match(f.text(),/➖ Семья <b>\]  no agent/);assert.doesNotMatch(f.text(),/News/);
  await f.press('User 2');assert(f.text().includes(other.agentId));await f.press('high');assert.equal(f.db.agent('b',2).effort,'high');assert.equal(f.db.agent('b',HOME).effort,'low');
  await f.press('↩️');await f.press('↩️');assert.match(f.text(),/🤖 This chat/);
});

test('numeric IDs of other private chats are never shown, group IDs are',async t=>{
  const f=fixture(t);f.db.saveChat('b',{id:777001,type:'private'});f.db.ensureAgent('b',777001);f.db.ensureAgent('b',GROUP);
  const shown=()=>JSON.stringify(f.ui.current.rich_message);
  await f.send('/agent');await f.press('All chats');assert.doesNotMatch(shown(),/777001/);
  await f.press('Private chat');assert.match(f.text(),/🤖 Private chat/);assert.doesNotMatch(shown(),/777001/);
  await f.press('↩️');await f.press('Семья');assert.match(f.text(),/Chat ID: -100/);
});

test('mass actions confirm and touch only the agents shown at confirmation',async t=>{
  const f=fixture(t);for(const id of [1,2])f.db.ensureAgent('b',id);await f.send('/agent');await f.press('All chats');
  await f.press('Model for all');await f.press('m2');assert.match(f.text(),/Set model m2 for 2 agents\?/);assert.equal(f.db.agent('b',1).model,'m1');
  f.db.ensureAgent('b',3);await f.press('Confirm');assert.deepEqual([1,2,3].map(id=>f.db.agent('b',id).model),['m2','m2','m1']);
  await f.press('high');await f.press('Confirm');assert.match(f.text(),/Nothing was changed/);assert.equal(f.db.agent('b',3).effort,'low');
  await f.press('↩️');await f.press('Default model');await f.press('high');assert.deepEqual([f.db.getBot('b').defaultModel,f.db.getBot('b').defaultEffort],['m1','high']);await f.press('m2');assert.equal(f.db.getBot('b').defaultModel,'m2');assert.equal(f.db.agent('b',3).model,'m1');
  await f.press('↩️');await f.press('Clear all');await f.press('Confirm');assert.match(f.text(),/Cleared or scheduled: 3\./);
  await f.press('Stop all');await f.press('Confirm');assert.deepEqual([1,2,3].map(id=>f.db.getChat('b',id).agentEnabled),[0,0,0]);assert.match(f.text(),/Turned off: 3\./);
});

test('a slow or failing model catalog never blocks the card',async t=>{
  let release,fail=true;const f=fixture(t,{models:()=>fail?Promise.reject(new Error('PRIVATE')):new Promise(r=>{release=()=>r(CATALOG);})});f.db.ensureAgent('b',HOME);
  await f.send('/agent');assert.match(f.text(),/m1  Model list unavailable/);assert.doesNotMatch(f.text(),/PRIVATE/);
  await f.press('Turn off');assert(f.has('Confirm'));await f.press('Cancel');
  fail=false;const job=f.ui.press(f.c,'🔄');await waitFor(()=>release);assert.match(f.text(),/Loading the model list/);assert(f.has('Turn off'));release();await job;await f.c.idle();assert(f.has('m2'));
});

test('buttons shown before the model list arrives keep working after it does',async t=>{
  let release;const f=fixture(t,{models:()=>new Promise(r=>{release=()=>r(CATALOG);})});f.db.ensureAgent('b',HOME);
  await f.c.receive('b',{message:{message_id:7,date:1,from:{id:1},chat:{id:HOME,type:'private'},text:'/agent'}});await waitFor(()=>release);
  const data=f.ui.find('Turn off').callback_data,view=structuredClone(f.ui.current);release();await f.c.idle();assert(f.has('m2'));
  await f.ui.press(f.c,'',{data,view});assert.equal(f.alert(),undefined);assert(f.has('Confirm'));
  await f.ui.press(f.c,'',{data,view});assert.match(f.alert(),/no longer active/);
});

test('a catalog failure while choosing a model is explained without internal details',async t=>{
  let fail=false;const f=fixture(t,{models:async()=>{if(fail)throw new Error('PRIVATE path');return CATALOG;}});f.db.ensureAgent('b',HOME);
  await f.send('/agent');fail=true;await f.press('m2');
  assert.match(f.text(),/Failed: The model list is unavailable/);assert.doesNotMatch(f.text(),/PRIVATE/);assert.equal(f.db.agent('b',HOME).model,'m1');
});

test('an agent opened by ID from a new private chat leads back to a working home card',async t=>{
  const f=fixture(t);f.db.setRole('b',5,'admin');const a=f.db.ensureAgent('b',GROUP);
  await f.send('/agent '+a.agentId,{user:5});assert.match(f.text(),/Семья/);await f.press('↩️',{user:5});await f.press('↩️',{user:5});
  assert.match(f.text(),/🤖 This chat/);assert.equal(f.alert(),undefined);
});

test('two quick presses have one effect and an expired panel asks for a new command',async t=>{
  let time=1000;const f=fixture(t,{time:()=>time});f.db.ensureAgent('b',HOME);await f.send('/agent');await f.press('Clear');
  const data=f.ui.find('Confirm').callback_data,view=structuredClone(f.ui.current);f.db.sql.prepare("UPDATE agents SET threadId='t'").run();
  await Promise.all([f.ui.press(f.c,'',{data,view}),f.ui.press(f.c,'',{data,view})]);await f.c.idle();assert.equal(f.deleted.length,1);
  time+=3600001;await f.press('🔄');assert.match(f.alert(),/Panel expired\. Send the command again\./);
});

test('cancel and compact report their result in a separate message',async t=>{
  let release;const f=fixture(t,{agent:{run:()=>new Promise(r=>{release=r;}),interrupt:async()=>{release();return {state:'interrupted'};},compact:async()=>({state:'completed'})}});const a=f.db.ensureAgent('b',HOME);
  await f.send('/agent');assert.equal(f.has('Cancel work'),false);assert.equal(f.has('Compact'),false,'nothing to compact without a thread');
  f.db.sql.prepare("UPDATE agents SET threadId='t'").run();await f.press('🔄');await f.press('Compact');assert(f.sent.some(x=>x.text==='Compaction queued.'));
  await waitFor(()=>f.calls.some(x=>x.method==='editMessageText'&&x.args.text==='Context compacted.'));
  await f.c.receive('b',{message:{message_id:5,date:1,from:{id:1},chat:{id:1,type:'private'},text:'work'}});await waitFor(()=>release);
  await f.ui.press(f.c,'🔄');await f.ui.press(f.c,'Cancel work');await f.c.control.idle();await f.c.idle();
  assert(f.calls.some(x=>x.method==='editMessageText'&&/Work cancelled/.test(x.args.text??'')));assert.equal(f.c.control.status(a.agentId).phase,'paused');
  await f.press('🔄');assert.match(f.text(),/paused/);await f.press('Resume');assert.equal(f.c.control.status(a.agentId).phase,'running');
});

test('messages between agents are filtered, paged and shown literally',async t=>{
  const f=fixture(t),a=f.db.ensureAgent('b',HOME),b=f.db.ensureAgent('b',2);
  const add=f.db.sql.prepare('INSERT INTO agent_messages(botId,fromAgentId,toAgentId,text,date) VALUES(?,?,?,?,?)');
  for(let i=0;i<6;i++)add.run('b',a.agentId,b.agentId,`out ${i} <b>`,1000+i);add.run('b',b.agentId,a.agentId,'in 😀',5000);
  await f.send('/agent');await f.press('Messages');assert.match(f.text(),/User 2 → This chat/);assert.match(f.text(),/1-5\/7/);assert.match(f.text(),/out 5 <b>/);
  await f.press('To');assert.match(f.text(),/in 😀/);assert.doesNotMatch(f.text(),/out/);await f.press('From');assert.match(f.text(),/1-5\/6/);await f.press('▶️');assert.match(f.text(),/out 0/);
});

test('/task lists, retries and deletes tasks with confirmation for removal',async t=>{
  const f=fixture(t),a=f.db.ensureAgent('b',HOME);f.db.ensureAgent('b',2);
  const add=(scope,description,text='do')=>f.c.scheduler.schedule(scope,{description,text,at:'2099-01-01T00:00:00Z'}).taskId;
  const one=add(a,'Первая','<i>буквально</i>'+'😀'.repeat(4000)),two=add(a,'Second'),foreign=add(f.db.agent('b',2),'Foreign');
  await f.send('/task');assert.match(f.text(),/Первая\]  2099-01-01T00:00:00Z/);assert.doesNotMatch(f.text(),/Foreign/);assert.equal(f.has('Retry all'),false);
  f.db.sql.prepare("INSERT INTO task_firings(taskId,state,firstAt,lastAt,count,failed) VALUES(?,'pending',1,1,2,1)").run(one);
  await f.press('🔄');assert.match(f.text(),/⚠️ Первая\].*missed 2/);await f.press('Первая');
  assert.match(f.text(),/<i>буквально<\/i>/);assert.match(f.text(),/Shortened to 3500/);assert(f.text().includes(one));assert.match(f.text(),/Missed \| 2/);
  await f.press('Retry');assert.match(f.text(),/Queued for another attempt|no longer exists/);await f.c.idle();
  await f.send(`/task ${two}`);await f.press('Delete');assert(f.c.scheduler.task(two));await f.press('Confirm');assert.equal(f.c.scheduler.task(two),undefined);assert.match(f.text(),/Task deleted\./);assert.match(f.text(),/Tasks · This chat/);
  const three=add(a,'Third');await f.press('🔄');await f.press('Delete all');const late=add(a,'Late');await f.press('Confirm');
  assert.equal(f.c.scheduler.task(three),undefined);assert(f.c.scheduler.task(late));assert(f.c.scheduler.task(foreign));
});

test('a task that disappears returns to the list; a disabled agent explains why retry is off',async t=>{
  const f=fixture(t),a=f.db.ensureAgent('b',HOME);const id=f.c.scheduler.schedule(a,{description:'Gone',text:'do',at:'2099-01-01T00:00:00Z'}).taskId;
  await f.send(`/task ${id}`);assert.match(f.text(),/Nothing was missed/);f.c.scheduler.cancel(a,[id]);await f.press('🔄');assert.match(f.text(),/This task no longer exists\./);assert.match(f.text(),/No scheduled tasks/);
  const off=f.c.scheduler.schedule(a,{description:'Off',text:'do',at:'2099-01-01T00:00:00Z'}).taskId;await f.c.setAgentState?.('b',HOME,false);f.db.sql.prepare('UPDATE chats SET agentEnabled=0 WHERE chatId=1').run();
  f.db.sql.prepare("INSERT INTO task_firings(taskId,state,firstAt,lastAt,count,missedReason) VALUES(?,'pending',1,1,1,'agent_disabled')").run(off);
  await f.send(`/task ${off}`);assert.equal(f.has('Retry'),false);assert.match(f.text(),/Turn it on to retry/);
});

test('tasks of another chat need an admin, by list and by ID',async t=>{
  const f=fixture(t),a=f.db.ensureAgent('b',HOME);f.db.ensureAgent('b',2);const id=f.c.scheduler.schedule(a,{description:'Private plan',text:'do',at:'2099-01-01T00:00:00Z'}).taskId;
  await f.send(`/task ${id}`,{user:2});assert.match(f.sent.at(-1).text,/Access denied/);assert.equal(f.ui.current,undefined);
  await f.send('/task',{user:2});assert.equal(f.ui.find('All chats'),undefined);
  await f.send('/task',{user:4});await f.press('All chats',{user:4});await f.press('User 1',{user:4});assert.match(f.text(),/Private plan/);
});

test('old subcommands change nothing and point to the button',async t=>{
  const f=fixture(t),a=f.db.ensureAgent('b',HOME);const id=f.c.scheduler.schedule(a,{description:'Keep',text:'do',at:'2099-01-01T00:00:00Z'}).taskId;
  for(const [text,hint] of [['/agent stop',/“Turn off”/],['/agent stop *',/“Stop all”|“Turn off”/],['/agent clear',/“Clear”/],['/agent model set m2',/“Model”/],[`/task delete ${id}`,/“Delete”/],['/task delete *',/“Delete”/]]){
    await f.send(text);assert.match(f.text(),hint,text);assert.equal(f.has('Confirm'),false,text);
  }
  assert.equal(f.db.getChat('b',HOME).agentEnabled,1);assert.equal(f.db.agent('b',HOME).model,'m1');assert(f.c.scheduler.task(id));assert.deepEqual(f.deleted,[]);
  await f.send(`/task retry ${id}`);assert.match(f.text(),/⏰ Keep/);
  await f.send('/agent nonsense');assert.match(f.sent.at(-1).text,/Agent not found/);await f.send('/task nonsense');assert.match(f.sent.at(-1).text,/Task not found/);
});
