import {createUsageStore} from '../storage/usage.mjs';
import {bold,p,row} from '../panels/blocks.mjs';
import {botName,byFresh,isEmpty,minute,sum,usageTable} from './format.mjs';

// A mark is a message that remembers lifetime counters by itself: they travel in the
// address of an invisible link, so nothing is stored and a mark lives while its message does.
const FIELDS=['inputTokens','cachedInputTokens','outputTokens','imageGenerations','imageBytes'];
const VERSION='1',INVISIBLE='\u200a',PREFIX='um:',SHOWN=30;
const LINK=/^https:\/\/t\.me\/[A-Za-z0-9_]+\?mark=(.*)$/;
const invalid=()=>new Error('This is not a usable usage mark. Set a new one in /usage.');

export function encodeMark(rows,at,username){
  const bots=rows.filter(r=>!isEmpty(r.counters)).map(r=>[r.telegramId,...FIELDS.map(k=>r.counters[k])].map(n=>n.toString(36)).join('.'));
  return `https://t.me/${username}?mark=${[`${VERSION}.${Math.floor(at/1000).toString(36)}`,...bots].join('_')}`;
}
function links(value,found=[]){
  if(Array.isArray(value))for(const item of value)links(item,found);
  else if(value&&typeof value==='object'){if(value.type==='url'&&LINK.test(value.url))found.push(value.url);for(const item of Object.values(value))links(item,found);}
  return found;
}
function number(text){
  const n=/^(?:0|[1-9a-z][0-9a-z]{0,10})$/.test(text)?parseInt(text,36):NaN;
  if(!Number.isSafeInteger(n))throw invalid();return n;
}
export function readMark(message,masterId){
  if(message?.from?.id!==masterId||message.forward_origin)throw new Error('Use a mark sent here by this bot, not a forwarded copy.');
  const found=links(message.rich_message?.blocks);if(found.length!==1)throw invalid();
  const [head,...rows]=LINK.exec(found[0])[1].split('_'),[version,time,...rest]=head.split('.');
  if(version!==VERSION||time===undefined||rest.length)throw invalid();
  const at=number(time)*1000,bots=new Map();if(at>8.64e15)throw invalid();
  for(const text of rows){
    const values=text.split('.').map(number);if(values.length!==FIELDS.length+1)throw invalid();
    const id=values.shift(),counters=Object.fromEntries(FIELDS.map((k,i)=>[k,values[i]]));
    if(!id||bots.has(id)||counters.cachedInputTokens>counters.inputTokens)throw invalid();
    bots.set(id,counters);
  }
  return {url:found[0],at,bots};
}
// Growth of every bot since the mark. A bot that the mark does not know had no usage then.
export function compareMark(mark,current){
  const rows=[],reset=[],known=new Set(current.map(r=>r.telegramId));
  for(const r of current){
    const old=mark.bots.get(r.telegramId),counters=Object.fromEntries(FIELDS.map(k=>[k,r.counters[k]-(old?.[k]??0)]));
    if(FIELDS.some(k=>counters[k]<0)||counters.cachedInputTokens>counters.inputTokens)reset.push(botName(r));
    else if(!isEmpty(counters))rows.push({...r,counters});
  }
  for(const id of mark.bots.keys())if(!known.has(id))reset.push(String(id));
  return {rows:rows.sort(byFresh),reset};
}
function elapsed(ms){
  const m=Math.max(0,Math.floor(ms/60000)),d=Math.floor(m/1440),h=Math.floor(m%1440/60);
  return d?`${d}d ${h}h`:h?`${h}h ${m%60}m`:`${m}m`;
}

export function createMarks({db,telegram,config,now=Date.now}){
  const store=createUsageStore(db);
  function render(mark,current){
    const {rows,reset}=compareMark(mark,current),at=now();
    const blocks=[p(['📍 ',bold(`Since ${minute(mark.at)} UTC`),` · ${elapsed(at-mark.at)}`,{type:'url',text:INVISIBLE,url:mark.url}])];
    blocks.push(rows.length?usageTable(rows.slice(0,SHOWN),{total:sum(rows),name:botName,sign:'+'}):p('No usage since the mark.'));
    if(rows.length>SHOWN)blocks.push(p(`${rows.length-SHOWN} more bots are included in Total.`));
    if(reset.length)blocks.push(p(`Counters reset, not compared: ${reset.join(', ')}`));
    blocks.push(row([{text:'🔄 Update',callback_data:PREFIX+'u',style:'success'},{text:'🗑 Delete',callback_data:PREFIX+'d'}]),{type:'footer',text:`Updated ${minute(at)} UTC`});
    return {blocks};
  }
  const current=()=>store.summary('all',now());
  const post=(chatId,rich)=>telegram.call('master','sendRichMessage',{chat_id:chatId,rich_message:rich});
  async function remove(m){
    const target={chat_id:m.chat.id,message_id:m.message_id};
    try{await telegram.call('master','deleteMessage',target);}
    catch(error){
      // Telegram may refuse to delete an old message, but it can still be emptied.
      if(error.code!=='telegram_api_error')throw error;
      await telegram.call('master','editMessageText',{...target,rich_message:{blocks:[p('Mark deleted.')]}});
    }
  }
  return {
    send(chatId){const rows=current(),url=encodeMark(rows,now(),config.masterUsername);return post(chatId,render(readMark({from:{id:0},rich_message:{blocks:[{type:'url',url}]}},0),rows));},
    async reply(message,chatId){const mark=readMark(message,config.masterTelegramId);return post(chatId,render(mark,current()));},
    owns:data=>typeof data==='string'&&data.startsWith(PREFIX),
    async callback(cb){
      const m=cb.message;let text;
      if(cb.from?.id!==config.serviceOwnerId||m?.chat?.type!=='private'||m.chat.id!==cb.from.id)return;
      try{
        if(cb.data===PREFIX+'d')await remove(m);
        // Telegram sends a press without content when the message is no longer accessible.
        else if(!m.date||!m.rich_message)text='Telegram did not send the content of this mark. Reply to it with /usage.';
        else await telegram.call('master','editMessageText',{chat_id:m.chat.id,message_id:m.message_id,rich_message:render(readMark(m,config.masterTelegramId),current())});
      }catch(error){if(!/message is not modified/i.test(error.message))text=String(error.message).slice(0,190);}
      await telegram.call('master','answerCallbackQuery',{callback_query_id:cb.id,...(text?{text,show_alert:true}:{})}).catch(()=>{});
    },
  };
}
