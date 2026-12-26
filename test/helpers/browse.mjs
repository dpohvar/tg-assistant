import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {openDatabase} from '../../src/storage/database.mjs';

export async function fixture(t,{ephemeral=true,fetchDocument=async()=>Buffer.from('uploaded'),git}={}){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'browse-service-')),db=openDatabase(':memory:');
  db.registerBot({botId:'b',telegramId:42,username:'test',ownerId:1});db.setRole('b',2,'admin');db.setRole('b',3,'user');
  const config={botsDir:path.join(root,'bots'),dataDir:path.join(root,'data')},botRoot=path.join(config.botsDir,'b');
  fs.mkdirSync(path.join(botRoot,'wiki'),{recursive:true});fs.writeFileSync(path.join(botRoot,'wiki','a.py'),'print("hello")');
  fs.writeFileSync(path.join(botRoot,'wiki','b.txt'),'second');fs.mkdirSync(path.join(botRoot,'target'));
  const chat={id:ephemeral?-100:2,type:ephemeral?'supergroup':'private'},calls=[];let next=100,time=100000;
  const message=(text='/browse',user=2)=>({message_id:ephemeral?0:++next,...(ephemeral?{ephemeral_message_id:++next,receiver_user:{id:42}}:{}),date:Math.floor(time/1000),chat,from:{id:user},text});
  let current,fail;
  const telegram={call:async(bot,method,args,options)=>{
    calls.push({bot,method,args,options});if(fail)throw fail;
    if(method==='sendRichMessage')current={message_id:ephemeral?0:++next,...(ephemeral?{ephemeral_message_id:++next,receiver_user:{id:args.ephemeral_message_parameters?.receiver_user_id}}:{}),date:Math.floor(time/1000),chat:args.chat_id===chat.id?chat:{id:args.chat_id,type:'supergroup'},from:{id:42,is_bot:true},rich_message:structuredClone(args.rich_message)};
    if(method==='editEphemeralMessageText'||method==='editMessageText')current={...current,rich_message:structuredClone(args.rich_message)};
    if(method==='sendMessage'){const result={message_id:ephemeral?0:++next,...(ephemeral?{ephemeral_message_id:++next,receiver_user:{id:args.ephemeral_message_parameters?.receiver_user_id}}:{}),date:Math.floor(time/1000),chat,from:{id:42,is_bot:true},text:args.text};calls.at(-1).response=result;return result;}
    return method==='sendRichMessage'||method==='editMessageText'?structuredClone(current):true;
  }};
  const mod=await import('../../src/browse/service.mjs').catch(()=>({}));assert.equal(typeof mod.createBrowse,'function','createBrowse must own controller sessions');
  const service=mod.createBrowse({db,config,telegram,fetchDocument,now:()=>time,git:git?.({db,config,botRoot})});
  const buttons=()=>{const result=[];const walk=v=>{if(!v||typeof v!=='object')return;if(v.callback_data)result.push(v);Object.values(v).forEach(walk);};walk(current.rich_message);return result;};
  const click=async(label,{user=2,data,view}={})=>{const button=buttons().find(b=>String(b.text).includes(label));assert(button||data,`missing button: ${label}`);return service.callback('b',{id:'cb-'+(++next),from:{id:user},data:data??button.callback_data,message:structuredClone(view??current)});};
  // Answers the latest request the way a person replies to it.
  const answer=(text,extra={})=>service.receive('b',{...message(text),reply_to_message:structuredClone(calls.findLast(c=>c.method==='sendMessage'&&/THIS message/.test(c.args.text)).response),...extra});
  const walkText=v=>typeof v==='string'?v:Array.isArray(v)?v.map(walkText).join(''):!v||typeof v!=='object'?'':v.type==='button'?`[${v.button.text}]`:v.type==='table'?v.cells.map(row=>row.map(c=>walkText(c.text)).join(' | ')).join('\n'):v.buttons?v.buttons.map(b=>`[${b.text}]`).join(' '):walkText(v.text);
  const rows=()=>current.rich_message.blocks.filter(b=>b.type==='buttons').map(b=>b.buttons.map(x=>x.text));
  const read=name=>fs.readFileSync(path.join(botRoot,name),'utf8'),exists=name=>fs.existsSync(path.join(botRoot,name));
  t.after(async()=>{service.close();await service.idle();db.close();fs.rmSync(root,{recursive:true,force:true});});
  return {service,db,config,botRoot,calls,message,click,buttons,telegram,answer,rows,read,exists,text:()=>current.rich_message.blocks.map(walkText).join('\n'),disabled:name=>current.rich_message.blocks.flatMap(b=>b.buttons??[]).some(b=>b.text===name&&b.disabled),get current(){return current;},setCurrent:v=>{current=v;},advance:ms=>{time+=ms;},reject:error=>{fail=error;}};
}
