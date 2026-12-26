import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../../src/storage/database.mjs';
import {createUsageStore} from '../../src/storage/usage.mjs';
import {createMarks,encodeMark,readMark} from '../../src/usage/mark.mjs';

const MASTER=99,OWNER=1,start=Date.parse('2026-12-26T20:40:00Z');
function fixture(t,{fail}={}){
  const db=openDatabase(':memory:');t.after(()=>db.close());let clock=start,turn=0,next=10;
  const usage=createUsageStore(db),totals={},calls=[];
  const bot=(id,username)=>{db.registerBot({botId:'b'+id,telegramId:id,username,ownerId:OWNER});usage.track('b'+id,'a'+id,'t'+id,{now:clock});totals[id]=[0,0,0];};
  const spend=(id,input,cached,output)=>{const x=totals[id];x[0]+=input;x[1]+=cached;x[2]+=output;usage.tokens('t'+id,{inputTokens:x[0],cachedInputTokens:x[1],outputTokens:x[2],reasoningOutputTokens:0,totalTokens:x[0]+x[2]},clock,{turnId:'n'+ ++turn});};
  const telegram={call:async(bot,method,args)=>{calls.push({bot,method,args});const error=fail?.(method,args);if(error)throw error;return {message_id:++next,date:1,from:{id:MASTER},chat:{id:OWNER,type:'private'},rich_message:args.rich_message};}};
  const marks=createMarks({db,telegram,config:{serviceOwnerId:OWNER,masterTelegramId:MASTER,masterUsername:'master_bot'},now:()=>clock});
  const message=()=>({message_id:next,date:1,from:{id:MASTER},chat:{id:OWNER,type:'private'},rich_message:structuredClone(calls.findLast(c=>c.args.rich_message).args.rich_message)});
  const press=(action,m=message(),from=OWNER)=>marks.callback({id:'cb',from:{id:from},data:'um:'+action,message:m});
  const plain=v=>typeof v==='string'?v:Array.isArray(v)?v.map(plain).join(''):v?.cells?v.cells.map(r=>r.map(c=>plain(c.text)).join('|')).join('\n'):v&&typeof v==='object'?plain(v.text??v.blocks??''):'';
  const text=()=>calls.findLast(c=>c.args.rich_message).args.rich_message.blocks.map(plain).join('\n');
  return {db,usage,bot,spend,marks,calls,message,press,text,advance:ms=>{clock+=ms;},alert:()=>calls.findLast(c=>c.method==='answerCallbackQuery')?.args.text,of:m=>calls.filter(c=>c.method===m)};
}
const link=m=>{let found;JSON.stringify(m,(k,v)=>{if(v?.type==='url')found=v;return v;});return found;};

test('a mark hides its counters and Update shows the growth since it was set',async t=>{
  const f=fixture(t);f.bot(42,'small');f.bot(43,'large');f.bot(44,'idle');f.spend(42,1000,900,10);f.spend(43,5000,4000,50);
  await f.marks.send(OWNER);assert.match(f.text(),/Since 2026-12-26 20:40 UTC/);assert.match(f.text(),/No usage since/);
  const hidden=link(f.message());assert.equal(hidden.text,'\u200a');assert.match(hidden.url,/^https:\/\/t\.me\/master_bot\?mark=/);
  f.advance(3*3600000+12*60000);f.spend(42,2000,1000,20);f.spend(44,300,0,3);f.usage.image('t42','p','started',0,start);f.usage.image('t42','p','completed',7,start);
  await f.press('u');const text=f.text();
  assert.match(text,/· 3h 12m/);assert.match(text,/small\|\+1\.0K\|50%\|\+20\|\+1/);assert.match(text,/idle\|\+300\|0%\|\+3\|—/);assert.doesNotMatch(text,/large/);assert.match(text,/Total\|\+1\.3K\|43%\|\+23\|\+1/);
  assert(text.indexOf('small')<text.indexOf('idle'));
  assert.equal(link(f.message()).url,hidden.url);assert.equal(f.of('editMessageText').length,1);
});

test('a mark survives renaming and removal; a decreased counter is reported and left out',async t=>{
  const f=fixture(t);f.bot(42,'one');f.bot(43,'two');f.spend(42,100,0,1);f.spend(43,100,0,1);await f.marks.send(OWNER);
  f.spend(42,50,0,1);f.db.sql.prepare('DELETE FROM bots WHERE telegramId=42').run();
  f.db.sql.prepare("UPDATE usage_buckets SET counters=? WHERE telegramId=43 AND kind='total'").run(JSON.stringify({inputTokens:5,outputTokens:9,cachedInputTokens:0,reasoningOutputTokens:0,cacheWriteInputTokens:0,totalTokens:14,imageGenerations:0,imageBytes:0}));
  await f.press('u');assert.match(f.text(),/one \(removed\)\|\+50/);assert.match(f.text(),/Counters reset.*two/);assert.match(f.text(),/Total\|\+50/);
});

test('a reply sends a fresh comparison with the same mark',async t=>{
  const f=fixture(t);f.bot(42,'one');f.spend(42,100,0,1);await f.marks.send(OWNER);const mark=f.message();f.spend(42,7,0,1);
  await f.marks.reply(mark,OWNER);assert.equal(f.of('sendRichMessage').length,2);assert.match(f.text(),/one\|\+7/);assert.equal(link(f.message()).url,link(mark).url);
});

test('a press without content asks for a reply and changes nothing',async t=>{
  const f=fixture(t);f.bot(42,'one');await f.marks.send(OWNER);
  for(const m of [{message_id:11,date:0,chat:{id:OWNER,type:'private'}},{...f.message(),rich_message:undefined}]){await f.press('u',m);assert.match(f.alert(),/Reply to it with \/usage/);}
  assert.equal(f.of('editMessageText').length,0);
});

test('damaged, foreign, forwarded and doubled marks are rejected whole',async t=>{
  const f=fixture(t);f.bot(42,'one');f.spend(42,100,0,1);await f.marks.send(OWNER);const good=f.message(),url=link(good).url;
  const broken=change=>{const m=structuredClone(good);change(m,link(m));return m;};
  const cases=[broken(m=>{m.from.id=5;}),broken(m=>{m.forward_origin={type:'user'};}),broken((m,l)=>{l.url=url.replace('t.me','example.com');}),broken((m,l)=>{l.url=url.replace('mark=1.','mark=2.');}),
    broken((m,l)=>{l.url=url+'_';}),broken((m,l)=>{l.url=url+'.5';}),broken((m,l)=>{l.url=url.replace(/\.[^.]+$/,'.-1');}),broken((m,l)=>{l.url=url+'_'+url.split('_').at(-1).replace(/^.*=/,'');}),broken((m,l)=>{l.url=url.replace(/[^.]+$/,'zzzzzzzzzzzzzzz');}),
    broken(m=>{m.rich_message.blocks.push({type:'paragraph',text:{...link(m)}});}),broken(m=>{m.rich_message.blocks=[{type:'paragraph',text:'x'}];})];
  for(const m of cases){assert.throws(()=>readMark(m,MASTER),undefined,JSON.stringify(m).slice(0,200));await f.press('u',m);assert(f.alert());await assert.rejects(f.marks.reply(m,OWNER));}
  assert.equal(f.of('editMessageText').length,0);assert.equal(f.of('sendRichMessage').length,1);
});

test('only the service owner controls marks',async t=>{
  const f=fixture(t);await f.marks.send(OWNER);await f.press('u',f.message(),2);await f.press('d',f.message(),2);assert.equal(f.of('editMessageText').length+f.of('deleteMessage').length,0);
});

test('Delete removes the message or replaces it when Telegram refuses',async t=>{
  const f=fixture(t);await f.marks.send(OWNER);await f.press('d');assert.equal(f.of('deleteMessage').length,1);assert.equal(f.of('editMessageText').length,0);
  const g=fixture(t,{fail:m=>m==='deleteMessage'?Object.assign(new Error("message can't be deleted"),{code:'telegram_api_error'}):null});
  await g.marks.send(OWNER);await g.press('d');assert.match(g.text(),/^Mark deleted\.$/);assert.equal(link(g.message()),undefined);
});

test('an unchanged comparison is not an error',async t=>{
  const f=fixture(t,{fail:m=>m==='editMessageText'?Object.assign(new Error('Bad Request: message is not modified'),{code:'telegram_api_error'}):null});
  await f.marks.send(OWNER);await f.press('u');assert.equal(f.alert(),undefined);
});

test('300 bots fit into one mark',()=>{
  const rows=Array.from({length:300},(_,i)=>({telegramId:8000000000+i,counters:{inputTokens:9e9,cachedInputTokens:8e9,outputTokens:9e7,imageGenerations:999,imageBytes:9e9}}));
  const url=encodeMark(rows,start,'master_bot');assert(url.length<20000);
  const mark=readMark({from:{id:MASTER},rich_message:{blocks:[{type:'paragraph',text:{type:'url',text:'\u200a',url}}]}},MASTER);assert.equal(mark.bots.size,300);assert.equal(mark.at,start);assert.equal(mark.bots.get(8000000299).inputTokens,9e9);
});
