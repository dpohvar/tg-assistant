import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../../src/storage/database.mjs';
import {createPanelHost,PANEL_TTL} from '../../src/panels/host.mjs';
import {createInputRequests,PICKER_CANCEL} from '../../src/panels/input.mjs';

const GROUP=-100;
function fixture(t,{chat=1,ephemeral=chat<0}={}){
  const db=openDatabase(':memory:');db.registerBot({botId:'b',telegramId:42,username:'bot',ownerId:1});
  let next=100,at=1000000,denied=false;const calls=[],values=[],sent=[];let fail=null,hold=null;
  const telegram={call:async(_b,method,args)=>{
    calls.push({method,args});
    if(!method.startsWith('send'))return true;
    const hidden=args.ephemeral_message_parameters,m={message_id:hidden?0:++next,...(hidden?{ephemeral_message_id:++next,receiver_user:{id:hidden.receiver_user_id}}:{}),date:1000,from:{id:42,is_bot:true},chat:{id:args.chat_id,type:args.chat_id<0?'supergroup':'private'},text:args.text};
    if(method==='sendMessage')sent.push(m);return structuredClone(m);
  }};
  let input;
  const host=createPanelHost({db,telegram,now:()=>at,prefix:'cp',name:'Panel',again:'Again.',authorize:()=>{if(denied)throw new Error('Access denied.');},draw:(s,button)=>({rich:{blocks:[button('x',{})]}}),act:async()=>{},errorText:(_s,e)=>e.message,onDispose:s=>input.cancel(s)});
  input=createInputRequests({db,telegram,host,now:()=>at});
  t.after(async()=>{host.close();await host.idle();db.close();});
  const source={message_id:ephemeral?0:5,...(ephemeral?{ephemeral_message_id:5,receiver_user:{id:42}}:{}),date:1000,from:{id:1},chat:{id:chat,type:chat<0?'supergroup':'private'},text:'/user'};
  const session=()=>host.get('b',1);
  const run=async value=>{if(hold)await hold;if(fail)throw new Error(fail);values.push(value);return 'Saved.';};
  return {db,host,input,calls,values,sent,session,run,
    open:()=>host.open('b',source,()=>({screen:{name:'s'}}),()=>()=>{}),
    ask:options=>input.ask(session(),{id:'cb'},{text:'Reply to THIS message with a value.',run,...options}),
    prompt:()=>sent.findLast(m=>/THIS message/.test(m.text)),
    answer:(extra={},quote=sent.findLast(m=>/THIS message/.test(m.text)))=>({message_id:ephemeral?0:++next,...(ephemeral?{ephemeral_message_id:++next,receiver_user:{id:42}}:{}),date:1001,from:{id:1},chat:source.chat,text:'hello',...(quote?{reply_to_message:structuredClone(quote)}:{}),...extra}),
    fail:text=>fail=text,hold:p=>hold=p,deny:value=>denied=value,advance:ms=>at+=ms};
}

test('a private prompt opens the reply field, accepts one answer and disappears',async t=>{
  const f=fixture(t);await f.open();await f.ask();const prompt=f.prompt();
  assert.deepEqual(f.calls.findLast(c=>c.method==='sendMessage').args.reply_markup,{force_reply:true});
  assert.equal(await f.input.receive('b',f.answer()),true);assert.deepEqual(f.values,[{text:'hello'}]);assert.equal(f.session().status,'Saved.');
  await f.host.idle();assert(f.calls.some(c=>c.method==='deleteMessage'&&c.args.message_id===prompt.message_id));
  assert.equal(await f.input.receive('b',f.answer({},prompt)),false);assert.equal(f.values.length,1);
});

test('a hidden prompt accepts a hidden answer with or without a quote, never an ordinary message',async t=>{
  const f=fixture(t,{chat:GROUP});await f.open();await f.ask();
  assert.equal(f.calls.findLast(c=>c.method==='sendMessage').args.ephemeral_message_parameters.receiver_user_id,1);
  const visible=f.answer({},null);delete visible.ephemeral_message_id;delete visible.receiver_user;visible.message_id=77;
  assert.equal(await f.input.receive('b',visible),false);
  assert.equal(await f.input.receive('b',f.answer({},null)),true);assert.equal(f.values.length,1);
  await f.ask();assert.equal(await f.input.receive('b',f.answer()),true);assert.equal(f.values.length,2);
});

test('an ordinary group prompt does not open the reply field for everyone',async t=>{
  const f=fixture(t,{chat:GROUP,ephemeral:false});await f.open();await f.ask();
  assert.equal(f.calls.findLast(c=>c.method==='sendMessage').args.reply_markup,undefined);
  assert.equal(await f.input.receive('b',f.answer({},null)),false);assert.equal(await f.input.receive('b',f.answer()),true);
});

for(const [name,change] of Object.entries({
  'another user':m=>{m.from.id=2;},'another chat':m=>{m.chat={id:9,type:'private'};},'another topic':m=>{m.is_topic_message=true;m.message_thread_id=7;m.chat={...m.chat,is_forum:true};},
  'a forwarded message':m=>{m.forward_origin={};},'an edited message':m=>{m.edit_date=2;},'a message sent as a chat':m=>{m.sender_chat={id:3};},
  'another quoted message':m=>{m.reply_to_message.message_id++;},'a reused message ID':m=>{m.reply_to_message.text='other';},'a missing quote':m=>{delete m.reply_to_message;},
}))test(`the prompt ignores ${name}`,async t=>{
  const f=fixture(t);await f.open();await f.ask();const m=f.answer();change(m);assert.equal(await f.input.receive('b',m),false);assert.deepEqual(f.values,[]);
  assert.equal(await f.input.receive('b',f.answer()),true);
});

test('a known command typed into the reply field stays a command',async t=>{
  const f=fixture(t);await f.open();await f.ask();
  for(const text of ['/agent','/user@bot 7'])assert.equal(await f.input.receive('b',f.answer({text})),false);
  assert.equal(await f.input.receive('b',f.answer({text:'/unknown words'})),true);
});

test('a rejected answer explains why and asks again',async t=>{
  const f=fixture(t);await f.open();await f.ask();const first=f.prompt();f.fail('Too short.');
  assert.equal(await f.input.receive('b',f.answer()),true);assert.equal(f.session().status,'Failed: Too short.');
  const again=f.prompt();assert.notEqual(again.message_id,first.message_id);assert.match(again.text,/^Too short\.\nReply to THIS message/);
  assert.equal(await f.input.receive('b',f.answer({},first)),false);
  f.fail(null);assert.equal(await f.input.receive('b',f.answer()),true);assert.equal(f.values.length,1);
});

test('two simultaneous answers have one effect',async t=>{
  const f=fixture(t);await f.open();await f.ask();let release;f.hold(new Promise(r=>release=r));
  const quote=f.prompt(),one=f.input.receive('b',f.answer({text:'1'},quote));await new Promise(r=>setImmediate(r));
  assert.equal(await f.input.receive('b',f.answer({text:'2'},quote)),true);release();await one;assert.deepEqual(f.values,[{text:'1'}]);
});

test('a lost role, a cancelled request and an hour of waiting reject the answer',async t=>{
  const f=fixture(t);await f.open();await f.ask();f.deny(true);assert.equal(await f.input.receive('b',f.answer()),true);assert.deepEqual(f.values,[]);assert.match(f.sent.at(-1).text,/Access denied/);
  f.deny(false);await f.ask();const quote=f.prompt();f.input.cancel(f.session());assert.equal(await f.input.receive('b',f.answer({},quote)),false);
  await f.ask();f.advance(PANEL_TTL);assert.equal(await f.input.receive('b',f.answer()),true);assert.match(f.sent.at(-1).text,/expired/);assert.deepEqual(f.values,[]);
});

test('only one request is open; documents are accepted only when asked for',async t=>{
  const f=fixture(t);await f.open();await f.ask();const first=f.prompt();await f.ask({documents:true});
  assert.equal(await f.input.receive('b',f.answer({},first)),false);
  const document={file_id:'d'};assert.equal(await f.input.receive('b',f.answer({text:undefined,document})),true);assert.deepEqual(f.values,[{document}]);
  await f.ask();assert.equal(await f.input.receive('b',f.answer({text:undefined,document})),true);assert.equal(f.values.length,1);assert.match(f.session().status,/Send text/);
});

test('the person picker delivers a chosen person and its keyboard is removed',async t=>{
  const f=fixture(t);await f.open();await f.ask({picker:true});
  const button=f.calls.findLast(c=>c.args.reply_markup?.keyboard).args.reply_markup.keyboard[0][0];assert.equal(button.request_users.max_quantity,1);assert.equal(button.request_users.user_is_bot,false);
  const users=[{user_id:7,first_name:'Анна',last_name:'К',username:'anna'}],shared={text:undefined,users_shared:{request_id:button.request_users.request_id,users}};
  assert.equal(await f.input.receive('b',f.answer(shared,null)),true);assert.deepEqual(f.values,[{user:{id:7,name:'Анна К',username:'anna'}}]);
  await f.host.idle();assert(f.calls.some(c=>c.args.reply_markup?.remove_keyboard));
  assert.equal(await f.input.receive('b',f.answer(shared,null)),true,'a late press is not passed on');assert.equal(f.values.length,1);
  assert.equal(await f.input.receive('b',f.answer({text:undefined,users_shared:{request_id:3,users}},null)),false,'pickers of the agent are left alone');
});

test('the picker can be cancelled from its keyboard, even after a restart',async t=>{
  const f=fixture(t);await f.open();await f.ask({picker:true});assert.equal(await f.input.receive('b',f.answer({text:PICKER_CANCEL},null)),true);
  assert.match(f.session().status,/cancelled/i);await f.host.idle();const before=f.calls.length;
  assert.equal(await f.input.receive('b',f.answer({text:PICKER_CANCEL},null)),true);assert(f.calls.slice(before).some(c=>c.args.reply_markup?.remove_keyboard));
});
