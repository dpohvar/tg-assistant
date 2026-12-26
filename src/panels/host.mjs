import {randomBytes,createHash} from 'node:crypto';
import {topicIdOf} from '../telegram/topics.mjs';
import {isEphemeral} from '../commands/replies.mjs';

// Shared lifecycle of controller-owned interactive messages: one session per user and
// bot, buttons bound to an exact confirmed render, expiry, and one operation at a time.
export const PANEL_TTL=3600000;
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const identity=m=>hash({date:m.date,from:m.from?.id,text:m.text,entities:m.entities??[],receiver:m.receiver_user?.id});
const positive=n=>Number.isSafeInteger(n)&&n>0;
export const address=m=>({chatId:m.chat.id,ephemeral:isEphemeral(m),id:m.ephemeral_message_id??m.message_id,receiver:m.receiver_user?.id,date:m.date});
export const sameAddress=(a,m)=>a&&a.chatId===m?.chat?.id&&a.ephemeral===isEphemeral(m)&&a.id===(m.ephemeral_message_id??m.message_id)&&(!a.ephemeral||a.receiver===m.receiver_user?.id)&&a.date===m.date;
const noop=()=>{};

// `draw(s,button)` returns {rich,uploads?,meta?}; `act(s,entry,cb)` handles one press.
// `authorize(s)` throws unless the user may still use the session.
export function createPanelHost({db,telegram,now=Date.now,onError=noop,prefix,name,again,authorize,draw,act,errorText,gate=(_bot,fn)=>fn(),onDispose=noop,observe=noop,retryRejected=()=>false,selfId=botId=>db.getBot(botId)?.telegramId}){
  const sessions=new Map(),jobs=new Set();let closed=false;
  const key=(bot,user)=>`${bot}:${user}`;
  const track=promise=>{jobs.add(promise);promise.finally(()=>jobs.delete(promise)).catch(noop);return promise;};
  function assert(s){if(closed||!s.active||sessions.get(key(s.botId,s.userId))!==s)throw new Error(`${name} session is closed.`);authorize(s);}
  function dispose(s){s.active=false;s.confirmation=null;onDispose(s);if(s.view)s.view.actions.clear();sessions.delete(key(s.botId,s.userId));}
  const sweep=()=>{for(const s of sessions.values())if(!s.busy&&now()-s.touched>=PANEL_TTL)dispose(s);};
  const timer=setInterval(sweep,60000);timer.unref?.();
  const confirmed=(s,m,chatId,ephemeral)=>m&&positive(m.ephemeral_message_id??m.message_id)&&m.chat?.id===chatId&&m.from?.id===selfId(s.botId)&&(!ephemeral||m.receiver_user?.id===s.userId);
  // `keep` is for a background redraw that only adds content: buttons the user already
  // sees stay valid, so a press made while the redraw arrives is not rejected.
  async function publish(s,{keep=false}={}){
    const view=s.view;
    const promise=(view.tail??Promise.resolve()).catch(noop).then(async()=>{
      assert(s);if(s.view!==view)return;
      const revision=view.revision+1,actions=new Map();
      const button=(text,action,style)=>{
        if(s.busy)return {text,disabled:{}};
        const data=`${prefix}:${view.nonce}:${revision}:${actions.size}`;actions.set(data,action);return {text,callback_data:data,...(style?{style}:{})};
      };
      const {rich,uploads=[],meta}=draw(s,button);
      // Publish action ownership only after Telegram confirms the matching render.
      let result;
      try{
        if(!view.address){
          const m=view.source,privateRoute=isEphemeral(m);
          if(privateRoute&&now()-m.date*1000>=15000)throw new Error(`Private reply window expired. ${again}`);
          result=await telegram.call(s.botId,'sendRichMessage',{chat_id:m.chat.id,rich_message:rich,...(topicIdOf(m)>1?{message_thread_id:topicIdOf(m)}:{}),...(privateRoute?{ephemeral_message_parameters:{receiver_user_id:s.userId},reply_parameters:{ephemeral_message_id:m.ephemeral_message_id}}:m.unquoted?{}:{reply_parameters:{message_id:m.message_id}})},{uploads});
          if(!confirmed(s,result,m.chat.id,privateRoute))throw Object.assign(new Error(`Telegram did not confirm the ${name.toLowerCase()} address.`),{code:'telegram_transport_failed'});
          view.address=address(result);
        }else{
          const a=view.address,method=a.ephemeral?'editEphemeralMessageText':'editMessageText';
          result=await telegram.call(s.botId,method,{chat_id:a.chatId,...(a.ephemeral?{ephemeral_message_id:a.id,receiver_user_id:s.userId}:{message_id:a.id}),rich_message:rich},{uploads});
        }
      }catch(error){
        if(!(error.code==='telegram_api_error'&&/message is not modified/i.test(error.message))){
          if(error.code==='telegram_transport_failed'){s.unknown=true;view.actions.clear();}
          else if(error.code==='telegram_api_error')error.panelRetry=retryRejected(s,meta);
          throw error;
        }
      }
      if(keep)for(const [data,action] of view.actions)actions.set(data,action);
      view.revision=revision;view.actions=actions;view.meta=meta;
      if(result&&typeof result==='object')observe(s,view,result);
    });
    view.tail=promise;
    return promise.catch(error=>{
      // A confirmed API rejection had no effect, so the section may ask for one redraw
      // without its optional part. Never do this for an unknown transport outcome.
      if(error.panelRetry&&s.active&&s.view===view&&!closed)return publish(s,{keep});
      throw error;
    });
  }
  async function removeView(s,view){
    view.actions.clear();await view.tail?.catch(noop);const a=view.address;if(!a)return;
    try{await telegram.call(s.botId,a.ephemeral?'deleteEphemeralMessage':'deleteMessage',{chat_id:a.chatId,...(a.ephemeral?{receiver_user_id:s.userId,ephemeral_message_id:a.id}:{message_id:a.id})});}
    catch(error){s.status=`Previous ${name.toLowerCase()} could not be deleted; its controls are inactive.`;onError(error);}
  }
  return {
    assert,publish,track,sweep,selfId,
    get:(botId,userId)=>sessions.get(key(botId,userId)),
    // `begin(s)` validates synchronously before the working view is replaced and returns
    // the function that applies the new state.
    open(botId,message,create,begin){
      if(closed)throw new Error(`${name} is closed.`);
      if(!['private','group','supergroup'].includes(message.chat.type)||message.sender_chat||message.edit_date)throw new Error(`${name} is unavailable here.`);
      sweep();const id=key(botId,message.from.id);let s=sessions.get(id);
      if(!s){s={...create(),botId,userId:message.from.id,active:true,touched:now(),status:'',busy:false};sessions.set(id,s);}
      const apply=begin(s);
      const opening=(s.opening??Promise.resolve()).catch(noop).then(async()=>{
        // `apply` may bring a confirmation of its own.
        s.confirmation=null;apply();assert(s);const previous=s.view;
        s.touched=now();s.unknown=false;
        s.view={source:message,nonce:randomBytes(9).toString('base64url'),actions:new Map(),revision:0};
        if(previous)await removeView(s,previous);
        await publish(s);
      });s.opening=opening;return track(opening);
    },
    // Runs one effect with disabled controls. `fn` may return the final status line.
    // An effect that waits for agents runs ungated: the gate may be waiting for them.
    operation(s,status,fn,{gated=true}={}){
      if(s.busy)throw new Error(`${name} is busy.`);s.busy=true;s.status=status;
      return track((async()=>{
        try{await publish(s);assert(s);const text=await (gated?gate:(_bot,run)=>run())(s.botId,()=>fn(()=>assert(s)));s.status=text??(s.confirmation?'Confirmation required.':'Done.');}
        catch(error){s.confirmation=null;s.status='Failed: '+errorText(s,error);onError(error);}
        finally{s.busy=false;if(s.active&&!closed&&!s.unknown)try{await publish(s);}catch(error){onError(error);}}
      })());
    },
    // A separate message beside the panel, delivered to the same audience. A hidden one
    // must answer a recent event: the button press or, with `reply`, the user's message.
    async send(s,view,cb,method,body,{reply,...options}={}){
      const a=view.address,topic=topicIdOf(view.source);
      const result=await telegram.call(s.botId,method,{chat_id:a.chatId,...body,...(topic>1?{message_thread_id:topic}:{}),
        ...(a.ephemeral?{ephemeral_message_parameters:{receiver_user_id:s.userId,...(reply?{}:{callback_query_id:cb.id})},...(reply?{reply_parameters:{ephemeral_message_id:reply.ephemeral_message_id}}:{})}
          :{reply_parameters:{message_id:reply?.message_id??a.id}})},options);
      return confirmed(s,result,a.chatId,a.ephemeral)?result:null;
    },
    say(s,view,cb,text){return this.send(s,view,cb,'sendMessage',{text});},
    dispose(s){if(s.active)dispose(s);},
    isClosed:()=>closed,
    async callback(botId,cb){
      if(typeof cb.data!=='string'||!cb.data.startsWith(prefix+':'))return false;
      const ack=text=>telegram.call(botId,'answerCallbackQuery',{callback_query_id:cb.id,...(text?{text,show_alert:true}:{})}).catch(noop);
      const s=sessions.get(key(botId,cb.from?.id));
      if(!s||now()-s.touched>=PANEL_TTL&&!s.busy){if(s)dispose(s);await ack(`${name} expired. ${again}`);return true;}
      let admission;
      try{
        assert(s);if(s.unknown)throw new Error(`Last delivery was not confirmed. ${again}`);
        const view=s.view,entry=view?.actions.get(cb.data);
        if(!entry||!sameAddress(view.address,cb.message)||cb.message.from?.id!==selfId(botId))throw new Error(`This ${name.toLowerCase()} control is no longer active.`);
        if(s.busy||s.handling)throw new Error(`${name} is busy.`);
        admission=Symbol();s.handling=admission;
        observe(s,view,cb.message);s.touched=now();await ack();assert(s);
        if(s.view!==view||view.actions.get(cb.data)!==entry)return true;
        await act(s,entry,cb);
      }catch(error){await ack(errorText(s,error));onError(error);}
      finally{if(admission&&s.handling===admission)s.handling=null;}
      return true;
    },
    close(botId){if(botId===undefined){closed=true;clearInterval(timer);}for(const s of sessions.values())if(botId===undefined||s.botId===botId)dispose(s);},
    async idle(){while(jobs.size)await Promise.allSettled([...jobs]);},
  };
}
