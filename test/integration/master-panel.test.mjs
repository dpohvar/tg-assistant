import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {openDatabase} from '../../src/storage/database.mjs';
import {createController} from '../../src/controller.mjs';
import {createUsageStore} from '../../src/storage/usage.mjs';
import {withPanels} from '../helpers/panel.mjs';

const MASTER=99,OWNER=1,now=Date.parse('2026-12-26T20:40:00Z');
const TOKEN=id=>`${id}:canary_${'x'.repeat(30)}`;
const apiError=text=>Object.assign(new Error(text),{code:'telegram_api_error'});
// Two registered bots with real files; `me` answers getMe by token.
function setup(t,{reply=()=>undefined,me={}}={}){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'tg-master-panel-')),db=openDatabase(path.join(root,'db'));
  const config={dataDir:root,botsDir:path.join(root,'bots'),codexHome:path.join(root,'codex'),serviceOwnerId:OWNER,masterTelegramId:MASTER,masterUsername:'master_bot',defaultModel:'m1',events:[]};
  config.onBotAdded=id=>config.events.push(['added',id]);config.onBotRemoved=async id=>{config.events.push(['removed',id]);};
  fs.mkdirSync(path.join(root,'secrets'),{recursive:true});
  const file=id=>path.join(root,'secrets',`b${id}.token`);
  for(const [id,username,ownerId] of [[42,'alpha',7],[43,'beta',OWNER]]){db.registerBot({botId:'b'+id,telegramId:id,username,ownerId,defaultModel:'m1'});fs.writeFileSync(file(id),'old-'+id);db.sql.prepare('UPDATE bots SET secretRef=? WHERE botId=?').run(file(id),'b'+id);fs.mkdirSync(path.join(config.botsDir,'b'+id),{recursive:true});fs.writeFileSync(path.join(config.botsDir,'b'+id,'index.md'),'wiki');}
  db.saveChat('b42',{id:7,type:'private',first_name:'Анна',username:'anna'});db.saveChat('b42',{id:-5,type:'supergroup',title:'Group'});db.ensureAgent('b42',7);db.sql.prepare("UPDATE chats SET agentEnabled=1 WHERE botId='b42' AND chatId=7").run();
  const calls=[],prompts=[];
  const ui=withPanels({getToken:async()=>'T',call:async(bot,method,args,options)=>{calls.push({bot,method,args});const r=await reply(method,args,bot);if(r instanceof Error)throw r;return r??(method==='getMe'?{id:Number(bot.slice(1)),first_name:'Name '+bot}:{});}},{botUserId:MASTER});
  const inner=ui.telegram.call;ui.telegram.call=async(bot,method,args,options)=>{const m=await inner(bot,method,args,options);if(method==='sendMessage'&&/THIS message/.test(args.text))prompts.push(structuredClone(m));return m;};
  const c=createController({db,config,clock:()=>now,onError:()=>{},telegram:ui.telegram,probeToken:async token=>{const r=me[token.split(':')[0]];if(r instanceof Error)throw r;return r??{id:Number(token.split(':')[0]),username:'new_'+token.split(':')[0]};},agent:{run:async()=>{},deleteSession:async()=>{},models:async()=>[]}});
  t.after(async()=>{c.close();await c.idle();db.close();fs.rmSync(root,{recursive:true,force:true});});
  let id=100;const receive=async message=>{await c.receive('master',{message});await c.idle();};
  const base=(user=OWNER,chat=user)=>({message_id:++id,date:1,from:{id:user},chat:{id:chat,type:chat>0?'private':'supergroup'}});
  return {db,c,ui,calls,config,file,prompts,root,
    send:(text,{user,chat,...extra}={})=>receive({...base(user,chat),text,...extra}),
    answer:(text,extra={})=>receive({...base(),text,reply_to_message:structuredClone(prompts.at(-1)),...extra}),
    pick:person=>{const k=calls.findLast(x=>x.args?.reply_markup?.keyboard).args.reply_markup.keyboard[0][0].request_users;return receive({...base(),users_shared:{request_id:k.request_id,users:[person]}});},
    press:async(name,options={})=>{await ui.press(c,name,{bot:'master',...options});await c.idle();},
    has:name=>Boolean(ui.find(name)?.callback_data),text:()=>ui.text(),of:m=>calls.filter(x=>x.method===m),
    lastText:()=>calls.findLast(x=>x.method==='sendMessage')?.args.text,output:()=>JSON.stringify(calls)};
}

test('/bot lists bots and opens a card with counts, owner and token state',async t=>{
  const f=setup(t);await f.send('/bot');assert.match(f.text(),/Bots/);assert.match(f.text(),/\[@alpha\].*Анна.*2 chats/);assert.match(f.text(),/\[@beta\].*you.*0 chats/);
  await f.press('@alpha');assert.match(f.text(),/Name b42/);assert.match(f.text(),/Анна · @anna/);assert.match(f.text(),/Token \| works/);assert.match(f.text(),/Chats \| 2/);assert.match(f.text(),/Agents \| 1 on, 0 off/);assert.match(f.text(),/42/);
  await f.press('↩️');assert.match(f.text(),/Bots/);await f.send('/bot BETA');assert.match(f.text(),/@beta/);await f.press('↩️');assert.match(f.text(),/@alpha/);
});

test('a revoked or silent token does not break the card',async t=>{
  for(const [error,expected] of [[apiError('Unauthorized'),/Token \| rejected by Telegram/],[Object.assign(new Error('x'),{code:'telegram_transport_failed'}),/Token \| not checked/]]){
    const f=setup(t,{reply:m=>m==='getMe'?error:undefined});await f.send('/bot @alpha');assert.match(f.text(),/@alpha/);assert.match(f.text(),expected);assert.match(f.text(),/\/bot token TOKEN/);
  }
});

test('others get nothing from the master and cannot press its buttons',async t=>{
  const f=setup(t);await f.send('/bot',{user:7});await f.send('/usage',{user:7});await f.send('/bot',{chat:-5});assert.equal(f.calls.length,0);
  await f.send('/bot @alpha');const before=f.text();await f.press('Delete',{user:7});assert.equal(f.text(),before);
  f.config.serviceOwnerId=8;await f.press('Delete');assert.equal(f.has('Keep files'),false);
});

test('the owner changes by picker or by ID, only after Confirm',async t=>{
  const f=setup(t);await f.send('/bot @alpha');await f.press('Change owner');
  await f.answer('zero');assert.equal(f.db.getBot('b42').ownerId,7);await f.answer('42');assert.equal(f.db.getBot('b42').ownerId,7);
  await f.pick({user_id:8,first_name:'Boris'});assert.match(f.text(),/Boris/);assert.equal(f.db.getBot('b42').ownerId,7);
  await f.press('Cancel');assert.equal(f.db.getBot('b42').ownerId,7);
  await f.press('Change owner');await f.answer('8');await f.press('Confirm');assert.equal(f.db.getBot('b42').ownerId,8);assert.equal(f.db.role('b42',7),'admin');assert.match(f.text(),/Owner changed/);assert.match(f.text(),/Owner \| 8\n/);
  await f.press('Change owner');await f.answer('8');assert.equal(f.has('Confirm'),false);assert.match(f.text(),/already/);
});

test('deletion needs the exact numeric ID and keeps files when asked',async t=>{
  const f=setup(t);await f.send('/bot @alpha');await f.press('Delete');assert.match(f.text(),/cannot be restored/);assert(f.db.getBot('b42'));
  await f.press('Keep files');for(const wrong of ['43','@alpha','yes','42 all'])await f.answer(wrong);assert(f.db.getBot('b42'));assert(f.db.getBot('b43'));
  await f.answer('42');assert.equal(f.db.getBot('b42'),null);assert.deepEqual(f.config.events,[['removed','b42']]);assert.equal(fs.existsSync(f.file(42)),false);
  assert.equal(fs.readFileSync(path.join(f.config.botsDir,'b42','index.md'),'utf8'),'wiki');assert.match(f.text(),/@alpha deleted/);assert.match(f.text(),/\[@beta\]/);
});

test('Delete everything removes the files of that bot only',async t=>{
  const f=setup(t);await f.send('/bot @alpha');await f.press('Delete');await f.press('Delete everything');await f.answer('42');
  assert.equal(fs.existsSync(path.join(f.config.botsDir,'b42')),false);assert.equal(fs.existsSync(path.join(f.config.botsDir,'b43','index.md')),true);
});

test('an old deletion request is dead after navigation',async t=>{
  const f=setup(t);await f.send('/bot @alpha');await f.press('Delete');await f.press('Keep files');const old=f.prompts.at(-1);
  await f.send('/bot @beta');await f.answer('42',{reply_to_message:old});await f.answer('43',{reply_to_message:old});assert(f.db.getBot('b42'));assert(f.db.getBot('b43'));
});

test('/bot add registers a bot, deletes its command first and never shows the token',async t=>{
  const f=setup(t);await f.send(`/bot add ${TOKEN(50)} 8`);const bot=f.db.getBot('b50');assert.equal(bot.ownerId,8);assert.equal(bot.defaultModel,'m1');assert.equal(fs.readFileSync(f.file(50),'utf8'),TOKEN(50));
  assert.deepEqual(f.config.events,[['added','b50']]);assert.match(f.text(),/@new_50/);assert.match(f.text(),/registered/i);
  const order=f.calls.map(x=>x.method).filter(m=>['deleteMessage','sendRichMessage'].includes(m));assert.equal(order[0],'deleteMessage');assert.equal(f.output().includes('canary'),false);
});

test('invalid additions change nothing and still delete the command',async t=>{
  const f=setup(t,{me:{60:apiError('Unauthorized')}});
  for(const text of [`/bot add ${TOKEN(42)}`,`/bot add ${TOKEN(99)}`,`/bot add ${TOKEN(60)}`,'/bot add','/bot add canary_bad',`/bot add ${TOKEN(50)} 0`,`/bot add ${TOKEN(50)} 1 2`,`/bot ${TOKEN(50)}`]){
    const from=f.calls.length;await f.send(text);assert(f.calls.slice(from).some(x=>x.method==='deleteMessage'),text);assert(f.calls.slice(from).some(x=>x.method==='sendMessage'),text);
  }
  assert.equal(f.db.sql.prepare('SELECT count(*) n FROM bots').get().n,2);assert.equal(f.output().includes('canary'),false);assert.equal(fs.readFileSync(f.file(42),'utf8'),'old-42');
});

test('/bot token replaces only the token of the bot it belongs to',async t=>{
  const f=setup(t,{me:{60:apiError('Unauthorized')}});await f.send(`/bot token ${TOKEN(42)}`);
  assert.equal(fs.readFileSync(f.file(42),'utf8'),TOKEN(42));assert.equal(fs.readFileSync(f.file(43),'utf8'),'old-43');assert.match(f.text(),/@alpha/);assert.match(f.text(),/Token replaced/);assert.deepEqual(f.config.events,[]);
  for(const id of [99,50,60])await f.send(`/bot token ${TOKEN(id)}`);await f.send('/bot token');await f.send(`/bot token ${TOKEN(43)} extra`);
  assert.equal(fs.readFileSync(f.file(43),'utf8'),'old-43');assert.equal(fs.readdirSync(path.join(f.root,'secrets')).filter(x=>x.startsWith('b')).length,2);assert.equal(f.output().includes('canary'),false);
});

test('a token command that cannot be deleted is reported',async t=>{
  const f=setup(t,{reply:m=>m==='deleteMessage'?apiError('no'):undefined});await f.send(`/bot token ${TOKEN(42)}`);assert.match(f.text(),/could not be deleted/);
});

test('former subcommands only open the matching screen',async t=>{
  const f=setup(t);await f.send('/bot list 1-5');assert.match(f.text(),/Bots/);
  for(const text of ['/bot info @alpha','/bot owner @alpha','/bot owner set @alpha 8','/bot delete @alpha','/bot delete @alpha 42','/bot delete @alpha 42 all']){await f.send(text);assert.match(f.text(),/@alpha/);}
  assert.match(f.text(),/Press “Delete”/);assert.equal(f.db.getBot('b42').ownerId,7);
  await f.send('/bot @nobody');assert.match(f.lastText(),/Bot not found/);await f.send('/bot delete');assert.match(f.lastText(),/\/help bot/);
});

function spend(f,rows){const store=createUsageStore(f.db);for(const [id,input,cached,output,at=now] of rows){store.track('b'+id,'a'+id,'t'+id,{now:at});store.tokens('t'+id,{inputTokens:input,cachedInputTokens:cached,outputTokens:output,reasoningOutputTokens:0,totalTokens:input+output},at);}return store;}

test('/usage compares bots by fresh input and switches periods',async t=>{
  const f=setup(t);spend(f,[[42,1000000,990000,500,now-10*86400000],[43,50000,10000,2000]]);f.db.registerBot({botId:'b44',telegramId:44,username:'idle',ownerId:1});
  await f.send('/usage');assert.match(f.text(),/7 days/);assert.match(f.text(),/\[beta\] \| 40\.0K \| 20% \| 2\.0K \| —/);assert.doesNotMatch(f.text(),/alpha/);assert.match(f.text(),/2 bots without usage/);
  await f.press('30d');assert(f.text().indexOf('beta')<f.text().indexOf('alpha'));assert.match(f.text(),/Total \| 50\.0K \| 95%/);assert.match(f.text(),/1 bot without usage/);
  await f.press('All');assert.match(f.text(),/since 20/);
});

test('a usage card shows exact numbers and bars; removed bots stay readable',async t=>{
  const f=setup(t);spend(f,[[42,1234567,1000000,500]]);await f.send('/bot @alpha');await f.press('Usage');assert.match(f.text(),/1,234,567/);assert.match(f.text(),/234,567/);assert.match(f.text(),/12-26.*█/);assert.match(f.text(),/in progress/);
  await f.press('24h');assert.match(f.text(),/20:00.*█/);await f.press('↩️');assert.match(f.text(),/Token/);
  f.db.sql.prepare("DELETE FROM bots WHERE botId='b42'").run();await f.send('/usage');assert.match(f.text(),/alpha.*removed/);await f.press('alpha');assert.match(f.text(),/1,234,567/);
});

test('usage arguments open cards; former forms map to periods',async t=>{
  const f=setup(t);spend(f,[[42,10,0,1]]);await f.send('/usage @alpha hours');assert.match(f.text(),/24 hours/);await f.send('/usage alpha');assert.match(f.text(),/7 days/);await f.press('↩️');assert.match(f.text(),/Total/);
  await f.send('/usage all');assert.match(f.text(),/All time/);await f.send('/usage @nobody');assert.match(f.lastText(),/Bot not found/);await f.send('/usage @alpha weeks');assert.match(f.lastText(),/\/help usage/);
});

test('Set mark sends an independent message; Update and a reply work after a restart',async t=>{
  const f=setup(t);const store=spend(f,[[42,1000,0,1]]);await f.send('/usage');await f.press('Set mark');
  const mark=f.of('sendRichMessage').at(-1).args.rich_message;assert.match(JSON.stringify(mark),/\?mark=1\./);
  store.tokens('t42',{inputTokens:1500,cachedInputTokens:0,outputTokens:1,reasoningOutputTokens:0,totalTokens:1501},now);
  const message={message_id:700,date:1,from:{id:MASTER},chat:{id:OWNER,type:'private'},rich_message:mark};
  await f.c.receive('master',{callback_query:{id:'x',from:{id:OWNER},data:'um:u',message}});assert.match(JSON.stringify(f.of('editMessageText').at(-1).args.rich_message),/\+500/);
  await f.send('/usage',{reply_to_message:message});assert.match(JSON.stringify(f.of('sendRichMessage').at(-1).args.rich_message),/\+500/);
  await f.send('/usage',{reply_to_message:{...message,rich_message:undefined,text:'Usage (UTC):'}});assert.match(f.lastText(),/mark/);
});

test('the panel reports a closed session and ten bots per page',async t=>{
  const f=setup(t);for(let i=100;i<112;i++)f.db.registerBot({botId:'b'+i,telegramId:i,username:'bot_'+i,ownerId:1});
  await f.send('/bot');assert.match(f.text(),/1-10\/14/);const old=structuredClone(f.ui.current),data=f.ui.find('@alpha').callback_data;await f.press('▶️');assert.match(f.text(),/11-14\/14/);
  await f.send('/bot');await f.press('x',{data,view:old});assert.match(f.of('answerCallbackQuery').at(-1).args.text,/no longer active/);
});

test('a token command sent to a child bot by mistake is deleted there',async t=>{
  const f=setup(t);
  for(const text of [`/bot add ${TOKEN(50)}`,`/bot token ${TOKEN(42)}`]){const from=f.calls.length;await f.c.receive('b43',{message:{message_id:5,date:1,from:{id:OWNER},chat:{id:OWNER,type:'private'},text}});await f.c.idle();assert(f.calls.slice(from).some(x=>x.bot==='b43'&&x.method==='deleteMessage'),text);}
  assert.equal(f.output().includes('canary'),false);assert.equal(fs.readFileSync(f.file(42),'utf8'),'old-42');assert.equal(f.db.getBot('b50'),null);
});
