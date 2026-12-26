import {randomInt} from 'node:crypto';
import {topicIdOf} from '../telegram/topics.mjs';
import {isEphemeral} from '../commands/replies.mjs';
import {COMMANDS,MASTER_COMMANDS} from '../commands/registry.mjs';
import {PANEL_TTL,address,identity,sameAddress} from './host.mjs';

export const PICKER_CANCEL='✖ Cancel selection';
// Our own picker requests use a reserved range, so a late press is recognized after a
// restart and keyboards sent by agents are left alone.
const PICKER_FIRST=1900000000,PICKER_LAST=1999999999;
const ourPicker=id=>Number.isSafeInteger(id)&&id>=PICKER_FIRST&&id<=PICKER_LAST;
const commands=new Set([...COMMANDS,...MASTER_COMMANDS].map(c=>c.command));
const isCommand=text=>commands.has(/^\/([a-z_]+)(?:@\w+)?(?:\s|$)/i.exec(text??'')?.[1].toLowerCase());
const noop=()=>{};
const personOf=user=>({id:user.user_id,name:[user.first_name,user.last_name].filter(Boolean).join(' ')||null,username:user.username??null});

// Text, documents and people that panel screens ask for. One request is open per user
// and bot. It lives in memory and closes with its panel session.
// `peers` is shared by the panels of one controller: it tells them about each other's requests.
export function createInputRequests({telegram,host,now=Date.now,peers=[]}){
  const open=new Map(),key=(botId,userId)=>`${botId}:${userId}`;
  const has=(botId,userId)=>open.has(key(botId,userId));peers.push(has);
  const call=(botId,method,args)=>telegram.call(botId,method,args).catch(noop);
  const keyboard=id=>({keyboard:[[{text:'Choose a person',request_users:{request_id:id,user_is_bot:false,max_quantity:1,request_name:true,request_username:true}}],[{text:PICKER_CANCEL}]],one_time_keyboard:true,resize_keyboard:true});

  // Removing a reply keyboard takes a message of its own; nobody needs to keep it.
  async function removeKeyboard(botId,chatId){
    const m=await call(botId,'sendMessage',{chat_id:chatId,text:'Selection closed.',disable_notification:true,reply_markup:{remove_keyboard:true}});
    if(m?.message_id)await call(botId,'deleteMessage',{chat_id:chatId,message_id:m.message_id});
  }
  async function removePrompt(r){
    const a=r.address,botId=r.s.botId;
    await call(botId,a.ephemeral?'deleteEphemeralMessage':'deleteMessage',{chat_id:a.chatId,...(a.ephemeral?{receiver_user_id:r.s.userId,ephemeral_message_id:a.id}:{message_id:a.id})});
  }
  function close(r){
    const id=key(r.s.botId,r.s.userId);if(open.get(id)!==r)return;
    open.delete(id);if(host.isClosed())return;
    host.track(Promise.all([removePrompt(r),...(r.picker?[removeKeyboard(r.s.botId,r.address.chatId)]:[])]));
  }
  async function prompt(r,{cb,reply,reason}){
    const a=r.view.address,group=a.chatId<0;
    const picker=r.picker&&randomInt(PICKER_FIRST,PICKER_LAST+1);
    // A visible prompt in a group would open the reply field for every member.
    const markup=picker?keyboard(picker):!group||a.ephemeral?{force_reply:true}:undefined;
    const m=await host.send(r.s,r.view,cb,'sendMessage',{text:(reason?reason+'\n':'')+r.text,...(markup?{reply_markup:markup}:{})},{reply});
    if(!m)throw new Error('Telegram did not confirm the request.');
    Object.assign(r,{picker,address:address(m),fingerprint:identity(m),topic:topicIdOf(m),expires:now()+PANEL_TTL});
  }
  const notify=(botId,m,text)=>call(botId,'sendMessage',{chat_id:m.chat.id,text,...(topicIdOf(m)>1?{message_thread_id:topicIdOf(m)}:{}),
    ...(isEphemeral(m)?{ephemeral_message_parameters:{receiver_user_id:m.from.id},reply_parameters:{ephemeral_message_id:m.ephemeral_message_id}}:{reply_parameters:{message_id:m.message_id}})});

  function matches(r,m){
    if(m.chat.id!==r.address.chatId||m.sender_chat||m.edit_date!==undefined||m.forward_origin)return false;
    if(m.users_shared)return true;
    if(isCommand(m.text)||topicIdOf(m)!==r.topic)return false;
    const quoted=m.reply_to_message;
    if(quoted)return sameAddress(r.address,quoted)&&quoted.from?.id===host.selfId(r.s.botId)&&identity(quoted)===r.fingerprint;
    // Telegram may omit the quote of a hidden reply. Such a message is addressed to
    // this bot alone, so the user's only open request is its only possible target.
    return isEphemeral(m)&&r.address.ephemeral&&!peers.some(other=>other!==has&&other(r.s.botId,r.s.userId));
  }
  function read(r,m){
    if(m.users_shared){const user=m.users_shared.users?.[0];if(!Number.isSafeInteger(user?.user_id))throw new Error('Telegram did not name the person.');return {user:personOf(user)};}
    if(m.document&&r.documents)return {document:m.document};
    if(typeof m.text!=='string')throw new Error(r.documents?'Send text or a document.':'Send text.');
    return {text:m.text};
  }

  return {
    // `run({text}|{document}|{user})` returns a status line or throws the reason.
    async ask(s,cb,{text,run,documents=false,picker=false,status='Checking the answer…'}){
      this.cancel(s);
      const r={s,view:s.view,text,run,documents,picker,status};
      await prompt(r,{cb});open.set(key(s.botId,s.userId),r);
    },
    cancel(s){const r=open.get(key(s.botId,s.userId));if(r?.s===s)close(r);},
    // Consumes answers before command routing; they never reach the history or an agent.
    async receive(botId,m){
      if(!m?.from||!m.chat)return false;
      const r=open.get(key(botId,m.from.id)),shared=m.users_shared;
      if(shared&&!ourPicker(shared.request_id))return false;
      const pressed=shared||m.chat.type==='private'&&m.text===PICKER_CANCEL;
      if(pressed&&(!r?.picker||m.chat.id!==r.address.chatId||shared&&shared.request_id!==r.picker)){await removeKeyboard(botId,m.chat.id);return true;}
      if(!r)return false;
      const {s}=r;
      if(pressed&&!shared){close(r);s.status='Selection cancelled.';await host.track(host.publish(s)).catch(noop);return true;}
      if(!matches(r,m))return false;
      if(now()>=r.expires){close(r);await notify(botId,m,'This request expired. Send the command again.');return true;}
      try{host.assert(s);}catch(error){close(r);await notify(botId,m,error.message);return true;}
      if(s.busy){await notify(botId,m,'The panel is busy. Reply again in a moment.');return true;}
      s.touched=now();
      await host.operation(s,r.status,async()=>{
        try{const status=await r.run(read(r,m));close(r);return status;}
        catch(error){
          if(open.get(key(botId,s.userId))===r){
            const old={...r};
            try{await prompt(r,{reply:m,reason:String(error.message).slice(0,300)});host.track(removePrompt(old));}catch{/* The previous prompt stays usable. */}
          }
          throw error;
        }
      });
      return true;
    },
  };
}
