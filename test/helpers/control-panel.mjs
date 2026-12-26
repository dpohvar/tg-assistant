import {openDatabase} from '../../src/storage/database.mjs';
import {createController} from '../../src/controller.mjs';
import {withPanels} from './panel.mjs';

// A controller with an owner (1), a user (2), a manager (3), an admin (4) and one group.
export const HOME=1,GROUP=-100;
const MODELS=[{model:'m1',defaultReasoningEffort:'low',supportedReasoningEfforts:[{reasoningEffort:'low'}]}];
export function panelFixture(t,{config,reply=()=>undefined,time=()=>1000}={}){
  const db=openDatabase(':memory:');db.registerBot({botId:'b',telegramId:42,username:'bot',ownerId:1,defaultModel:'m1',defaultEffort:'low'});
  db.setRole('b',2,'user');db.setRole('b',3,'manager');db.setRole('b',4,'admin');
  for(const id of [1,2,3,4])db.saveChat('b',{id,type:'private',first_name:'User '+id});db.saveChat('b',{id:GROUP,type:'supergroup',title:'Семья <b>'});
  const calls=[],errors=[],prompts=[];
  const ui=withPanels({getToken:async()=>'T',call:async(_bot,method,args,options)=>{calls.push({method,args,options});const r=await reply(method,args);if(r instanceof Error)throw r;return r??{};}});
  const inner=ui.telegram.call;
  ui.telegram.call=async(bot,method,args,options)=>{const m=await inner(bot,method,args,options);if(method==='sendMessage'&&/THIS message/.test(args.text))prompts.push(structuredClone(m));return m;};
  const c=createController({db,config,clock:time,onError:e=>errors.push(e),telegram:ui.telegram,agent:{run:async()=>{},deleteSession:async()=>{},models:async()=>MODELS}});
  t.after(async()=>{c.close();await c.idle();db.close();});
  let id=100;
  const receive=async message=>{await c.receive('b',{message});await c.idle();};
  const envelope=(user,chat,ephemeral)=>({message_id:ephemeral?0:++id,...(ephemeral?{ephemeral_message_id:++id,receiver_user:{id:42}}:{}),date:1,from:{id:user},chat:{id:chat,...(chat<0?{type:'supergroup',title:'Семья <b>'}:{type:'private',first_name:'User '+chat})}});
  return {db,c,ui,calls,errors,prompts,
    send:(text,{user=1,chat=user,ephemeral=chat<0,...extra}={})=>receive({...envelope(user,chat,ephemeral),text,...extra}),
    answer:(text,{user=1,chat=user,...extra}={})=>{const q=prompts.at(-1);return receive({...envelope(user,chat,q.ephemeral_message_id!==undefined),...(text===undefined?{}:{text}),reply_to_message:structuredClone(q),...extra});},
    pick:(person,{user=1}={})=>{const request=calls.findLast(x=>x.args?.reply_markup?.keyboard).args.reply_markup.keyboard[0][0].request_users;return receive({...envelope(user,user,false),users_shared:{request_id:request.request_id,users:[person]}});},
    press:async(name,options)=>{await ui.press(c,name,options);await c.idle();},
    has:name=>Boolean(ui.find(name)?.callback_data),
    alert:()=>calls.findLast(x=>x.method==='answerCallbackQuery'&&x.args.text)?.args.text,
    of:method=>calls.filter(x=>x.method===method).map(x=>x.args),
    lastText:()=>calls.findLast(x=>x.method==='sendMessage')?.args.text,
    text:()=>ui.text()};
}
