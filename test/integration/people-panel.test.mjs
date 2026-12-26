import test from 'node:test';
import assert from 'node:assert/strict';
import {panelFixture,HOME,GROUP} from '../helpers/control-panel.mjs';

const role=(f,id)=>f.db.role('b',id);

test('/user lists people by role with names and IDs only when nothing else is known',async t=>{
  const f=panelFixture(t);f.db.setRole('b',12345,'user');f.db.setRole('b',8,'manager',{name:'Анна',username:'anna'});await f.send('/user');
  const rows=f.text().split('\n').filter(x=>/^\[/.test(x));
  assert.deepEqual(rows.slice(0,6),['[👑 User 1]  owner','[🛡 User 4]  admin','[🔧 User 3]  manager','[🔧 Анна · @anna]  manager','[👤 User 2]  user','[👤 12345]  user']);
});

test('opening /user or /owner connects the caller\'s own chat, so the caller has a name',async t=>{
  for(const command of ['/user','/owner']){const f=panelFixture(t);f.db.sql.prepare('DELETE FROM chats WHERE chatId=1').run();await f.send(command);assert.match(f.text(),/User 1/);}
});

test('a picked person gets no access until a role is chosen, then keeps the name',async t=>{
  const f=panelFixture(t);await f.send('/user');await f.press('Add');assert.match(f.prompts.at(-1).text,/numeric user ID/);
  await f.pick({user_id:7,first_name:'Анна',username:'anna'});assert.match(f.text(),/👤 Анна · @anna/);assert.match(f.text(),/@anna · not authorized/);assert.equal(role(f,7),null);assert.equal(f.has('Delete'),false);
  await f.press('manager');assert.equal(role(f,7),'manager');assert.match(f.text(),/✓ manager/);
  await f.press('↩️');assert.match(f.text(),/Анна · @anna\]  manager/);
});

test('a person can be added by a numeric ID',async t=>{
  const f=panelFixture(t);await f.send('/user');await f.press('Add');
  for(const text of ['abc','-5','42']){await f.answer(text);assert.match(f.text(),/Failed: /,text);}
  await f.answer(' 777 ');assert.match(f.text(),/User ID: 777/);await f.press('user');assert.equal(role(f,777),'user');
  await f.send('/user 778');assert.match(f.text(),/User ID: 778/);assert.match(f.text(),/not authorized/);
});

test('an admin manages only users and managers; the owner manages admins too',async t=>{
  const f=panelFixture(t);
  await f.send('/user 2',{user:4});assert(f.has('manager'));assert.equal(f.has('admin'),false);await f.press('manager',{user:4});assert.equal(role(f,2),'manager');
  for(const id of [4,1]){await f.send('/user '+id,{user:4});for(const name of ['user','manager','admin','Delete'])assert.equal(f.ui.buttons().some(b=>b.text===name&&b.callback_data),false,id+name);}
  f.db.setRole('b',5,'admin');await f.send('/user 5',{user:4});assert.equal(f.has('Delete'),false);
  await f.send('/user 5');await f.press('user');assert.equal(role(f,5),'user');await f.send('/user 1');assert.equal(f.has('Delete'),false);assert.match(f.text(),/owner/);
});

test('a card opened before a promotion cannot demote the new admin',async t=>{
  const f=panelFixture(t);await f.send('/user 2',{user:4});f.db.setRole('b',2,'admin');await f.press('manager',{user:4});
  assert.equal(role(f,2),'admin');assert.match(f.text(),/Only the owner/);
  f.db.setRole('b',2,'user');await f.send('/user 2',{user:4});await f.press('Delete',{user:4});f.db.setRole('b',2,'admin');await f.press('Confirm',{user:4});assert.equal(role(f,2),'admin');
});

test('deleting a person asks first and removes the role and the private agent',async t=>{
  const f=panelFixture(t);f.db.ensureAgent('b',2);await f.send('/user');await f.press('User 2');assert.match(f.text(),/Dialog \| connected/);await f.press('Delete');
  assert.match(f.text(),/lose access[^]*dialog, context, notes and tasks/);assert.equal(role(f,2),'user');
  await f.press('Confirm');assert.equal(role(f,2),null);assert.equal(f.db.getChat('b',2),null);assert.match(f.text(),/👥 Users/);assert.doesNotMatch(f.text(),/\[.*User 2/);assert.equal(f.of('leaveChat').length,0);
});

test('user and owner screens are private and need an admin',async t=>{
  const f=panelFixture(t);for(const command of ['/user','/owner']){await f.send(command,{chat:GROUP});assert.match(f.lastText(),/private chat/);await f.send(command,{user:2});assert.match(f.lastText(),/Access denied/);}
});

test('only the owner transfers ownership, to an authorized person, after confirmation',async t=>{
  const f=panelFixture(t);await f.send('/owner',{user:4});assert.match(f.text(),/User 1/);assert.equal(f.ui.find('Transfer'),undefined);
  await f.send('/owner');await f.press('Transfer');assert.doesNotMatch(f.text(),/\[.*User 1/);await f.press('User 3');assert.match(f.text(),/Transfer ownership to User 3\?/);assert.equal(f.db.getBot('b').ownerId,HOME);
  await f.press('Confirm');assert.equal(f.db.getBot('b').ownerId,3);assert.equal(role(f,HOME),'admin');assert.equal(f.db.sql.prepare('SELECT count(*) n FROM roles WHERE userId=3').get().n,1);
  assert.match(f.text(),/User 3/);assert.equal(f.ui.find('Transfer'),undefined);await f.press('🔄');assert.equal(f.alert(),undefined);
});

test('ownership is not transferred to someone who lost access or by a former owner',async t=>{
  const f=panelFixture(t);await f.send('/owner');await f.press('Transfer');await f.press('User 3');f.db.sql.prepare('DELETE FROM roles WHERE userId=3').run();await f.press('Confirm');
  assert.equal(f.db.getBot('b').ownerId,HOME);assert.match(f.text(),/no longer authorized/);
  await f.press('User 4');f.db.sql.prepare('UPDATE bots SET ownerId=9').run();f.db.setRole('b',HOME,'admin');await f.press('Confirm');assert.equal(f.db.getBot('b').ownerId,9);assert.match(f.alert(),/owner role/);
});

test('former user and owner subcommands change nothing',async t=>{
  const f=panelFixture(t);
  await f.send('/user set 2 admin');assert.equal(role(f,2),'user');assert.match(f.text(),/Choose a role/);assert.match(f.text(),/User ID: 2/);
  await f.send('/user delete 2');assert.equal(role(f,2),'user');assert.match(f.text(),/Press “Delete”/);
  await f.send('/user list 2-4');assert.match(f.text(),/👥 Users/);await f.send('/owner set 3');assert.equal(f.db.getBot('b').ownerId,HOME);assert.match(f.text(),/Press “Transfer ownership”/);
});
