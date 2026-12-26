import test from 'node:test';
import assert from 'node:assert/strict';
import {panelFixture,HOME,GROUP} from '../helpers/control-panel.mjs';

const rights={status:'administrator',user:{id:42},can_manage_chat:true,can_be_edited:false,can_delete_messages:true,can_pin_messages:true,can_invite_users:false};
const online=method=>method==='getChat'?{id:GROUP,type:'supergroup',title:'Семья <b>',username:'family',is_forum:true}:method==='getChatMember'?rights:undefined;
const triggers=(f,values)=>f.db.sql.prepare('UPDATE chats SET triggers=? WHERE chatId=?').run(JSON.stringify(values),GROUP);
const saved=f=>JSON.parse(f.db.getChat('b',GROUP)?.triggers??'[]');

test('/chat describes the group in words and links to its other screens',async t=>{
  const f=panelFixture(t,{reply:online});triggers(f,['Бот','Артём']);f.db.ensureAgent('b',GROUP);await f.send('/chat',{user:3,chat:GROUP});
  assert.match(f.text(),/💬 Семья <b>/);assert.match(f.text(),/Type \| supergroup · forum/);assert.match(f.text(),/Username \| @family/);assert.match(f.text(),/Agent \| 🟢 Enabled/);
  assert.match(f.text(),/Bot rights \| Administrator: delete messages, pin messages\n/);assert.match(f.text(),/Triggers \| 2/);assert.match(f.text(),/Chat ID: -100/);assert.equal(f.has('All chats'),false);
  await f.press('Agent',{user:3});assert.match(f.text(),/🤖 This chat/);await f.press('↩️',{user:3});await f.press('Tasks',{user:3});assert.match(f.text(),/⏰ Tasks/);
  await f.press('↩️',{user:3});await f.press('Triggers',{user:3});assert.match(f.text(),/🔔 Triggers/);await f.press('↩️',{user:3});assert.match(f.text(),/Username \| @family/);assert.deepEqual(f.errors,[]);
});

test('an unavailable Telegram answer leaves the rest of the chat card usable',async t=>{
  const f=panelFixture(t,{reply:m=>/^getChat/.test(m)?new Error('PRIVATE'):undefined});await f.send('/chat',{chat:GROUP});
  assert.match(f.text(),/Bot rights \| Unavailable/);assert.doesNotMatch(f.text(),/PRIVATE/);assert(f.has('Leave'));
});

test('a private chat has no leave or trigger buttons',async t=>{
  const f=panelFixture(t);await f.send('/chat',{user:2});assert.match(f.text(),/Type \| private/);
  for(const name of ['Leave','Triggers','All chats'])assert.equal(f.ui.find(name),undefined,name);assert.match(f.text(),/Chat ID: 2/);
});

test('leaving the current chat waits for confirmation and closes the panel',async t=>{
  const f=panelFixture(t,{reply:online});f.db.ensureAgent('b',GROUP);await f.send('/chat',{user:3,chat:GROUP});await f.press('Leave',{user:3});
  assert.equal(f.of('leaveChat').length,0);assert.match(f.text(),/history, context, notes, queue and tasks[^]*wiki stay/);
  await f.press('Confirm',{user:3});assert.deepEqual(f.of('leaveChat'),[{chat_id:GROUP}]);assert.equal(f.db.getChat('b',GROUP),null);assert.match(f.text(),/Leaving/);
  const before=f.calls.length;await f.press('x',{user:3,data:'cp:x:1:0'});assert.match(f.alert(),/expired/);assert.equal(f.calls.slice(before).filter(c=>/^edit/.test(c.method)).length,0);assert.deepEqual(f.errors,[]);
});

test('all chats includes channels without an agent and leaves a selected one',async t=>{
  const f=panelFixture(t,{reply:online});f.db.saveChat('b',{id:-7,type:'channel',title:'News'});f.db.saveChat('b',{id:777001,type:'private'});await f.send('/chat');await f.press('All chats');
  assert.match(f.text(),/News/);assert.match(f.text(),/Private chat/);assert.doesNotMatch(JSON.stringify(f.ui.current.rich_message),/777001/);
  await f.press('News');assert.match(f.text(),/Type \| channel/);assert.equal(f.ui.find('Triggers'),undefined);assert.equal(f.ui.find('Agent'),undefined);
  await f.press('Leave');await f.press('Confirm');assert.equal(f.db.getChat('b',-7),null);assert.match(f.text(),/Left “News”/);assert.doesNotMatch(f.text(),/\[.*News/);
});

test('/chat CHAT_ID is for admins; a role lost before Confirm keeps the chat',async t=>{
  const f=panelFixture(t,{reply:online});await f.send(`/chat ${GROUP}`,{user:2});assert.match(f.lastText(),/Access denied/);
  await f.send(`/chat ${GROUP}`,{user:4});await f.press('Leave',{user:4});f.db.setRole('b',4,'user');await f.press('Confirm',{user:4});
  assert.notEqual(f.db.getChat('b',GROUP),null);assert.match(f.alert(),/Access denied/);
  await f.send('/chat 12345');assert.match(f.lastText(),/not found/);
});

test('/triggers adds, deletes and clears phrases',async t=>{
  const f=panelFixture(t);await f.send('/triggers',{user:3,chat:GROUP});assert.match(f.text(),/No trigger phrases/);assert.equal(f.has('Delete all'),false);
  await f.press('Add',{user:3});assert.match(f.text(),/Reply to the request/);
  await f.answer('Артём\n\n добрый помощник \nартём',{user:3,chat:GROUP});assert.deepEqual(saved(f),['Артём','добрый помощник']);assert.match(f.text(),/Added: 2/);
  await f.press('Add',{user:3});await f.answer('АРТЁМ\nБот',{user:3,chat:GROUP});assert.deepEqual(saved(f),['Артём','добрый помощник','Бот']);assert.match(f.text(),/Added: 1; already present: 1/);
  await f.press('❌',{user:3});assert.deepEqual(saved(f),['добрый помощник','Бот']);assert.match(f.text(),/Deleted “Артём”/);
  await f.press('Delete all',{user:3});assert.equal(saved(f).length,2);await f.press('Confirm',{user:3});assert.deepEqual(saved(f),[]);
});

test('an invalid phrase saves nothing and names the line',async t=>{
  const f=panelFixture(t);triggers(f,['Бот']);await f.send('/triggers',{user:3,chat:GROUP});await f.press('Add',{user:3});await f.answer('Хорошая\nx',{user:3,chat:GROUP});
  assert.deepEqual(saved(f),['Бот']);assert.match(f.text(),/Failed: Trigger “x” must contain 2–50 characters/);
  await f.answer('Хорошая',{user:3,chat:GROUP});assert.deepEqual(saved(f),['Бот','Хорошая']);
  triggers(f,Array.from({length:200},(_,i)=>'t'+i));await f.press('Add',{user:3});await f.answer('more',{user:3,chat:GROUP});assert.equal(saved(f).length,200);assert.match(f.text(),/At most 200 triggers/);
});

test('answers stay out of the history and the agent',async t=>{
  const f=panelFixture(t);f.db.ensureAgent('b',GROUP);await f.send('/triggers',{user:3,chat:GROUP,ephemeral:false});await f.press('Add',{user:3});await f.answer('Бот',{user:3,chat:GROUP});
  assert.deepEqual(saved(f),['Бот']);assert.equal(f.db.sql.prepare('SELECT count(*) n FROM messages WHERE json LIKE ?').get('%reply_to_message%').n,0);
});

test('triggers belong to groups and need a manager',async t=>{
  const f=panelFixture(t);await f.send('/triggers');assert.match(f.lastText(),/only in a group/);
  await f.send('/triggers',{user:2,chat:GROUP});assert.match(f.lastText(),/Access denied/);
});

test('former chat and trigger subcommands only open the panel with a hint',async t=>{
  const f=panelFixture(t,{reply:online});triggers(f,['Бот']);
  await f.send('/chat leave',{chat:GROUP});assert.match(f.text(),/Press “Leave”/);assert.notEqual(f.db.getChat('b',GROUP),null);
  await f.send('/chat list');assert.match(f.text(),/Press “💬 All chats”/);await f.send(`/chat info ${GROUP}`);assert.match(f.text(),/Семья/);
  await f.send('/triggers set Новый',{chat:GROUP});assert.match(f.text(),/Press “➕ Add”/);assert.deepEqual(saved(f),['Бот']);
});
