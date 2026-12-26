import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {menuFor} from './registry.mjs';

const MANAGERS=['manager','admin','owner'],LANGUAGES=['','en','ru'],COOLDOWN=600000,ATTEMPTS=3,REQUEST_TIMEOUT=30000;
const BROAD=['default','all_private_chats','all_chat_administrators','all_group_chats'];
const digest=menu=>createHash('sha256').update(JSON.stringify(menu)).digest('hex');
const isGroup=type=>type==='group'||type==='supergroup';
const noop=()=>{};

// Keeps Telegram command lists in line with application roles. Telegram cannot
// report which scopes are set, so personal lists are recorded before they are sent.
// Public methods only enqueue work: they never throw and never wait for Telegram.
export function createCommandMenus({db,telegram,config={},now=Date.now,sleep=(ms,signal)=>delay(ms,undefined,{signal}),onError=noop}){
  const states=new Map(),removed=new Set(),jobs=new Set();let closed=false;
  const row=(botId,scope,chatId,userId)=>db.sql.prepare('SELECT hash FROM command_menus WHERE botId=? AND scope=? AND chatId=? AND userId=?').get(botId,scope,chatId,userId);
  const markPending=(botId,scope,chatId,userId)=>db.sql.prepare('INSERT INTO command_menus VALUES(?,?,?,?,NULL) ON CONFLICT DO UPDATE SET hash=NULL').run(botId,scope,chatId,userId);
  // UPDATE, not upsert: a row removed during the request must stay removed.
  const confirm=(botId,scope,chatId,userId,hash)=>db.sql.prepare('UPDATE command_menus SET hash=? WHERE botId=? AND scope=? AND chatId=? AND userId=?').run(hash,botId,scope,chatId,userId);
  const forget=(botId,scope,chatId,userId)=>db.sql.prepare('DELETE FROM command_menus WHERE botId=? AND scope=? AND chatId=? AND userId=?').run(botId,scope,chatId,userId);

  function report(botId,scope,error){try{onError({botId,scope,code:error?.code??'internal_error'});}catch{}}
  function state(botId){
    if(closed||removed.has(botId))return null;
    let s=states.get(botId);
    if(!s){s={botId,abort:new AbortController(),tail:Promise.resolve(),pending:new Set(),failed:new Map(),ownerListed:false};states.set(botId,s);}
    return s;
  }
  function enqueue(s,key,scope,run,{cooldown=false}={}){
    const failure=s.failed.get(key);
    if(s.pending.has(key)||cooldown&&failure&&now()-failure.at<COOLDOWN)return;
    s.pending.add(key);
    const job=s.tail.then(async()=>{
      // A change arriving from here on needs another pass, so stop coalescing first.
      s.pending.delete(key);
      if(s.abort.signal.aborted)return;
      try{await run();s.failed.delete(key);}
      catch(error){
        if(s.abort.signal.aborted)return;
        // The user has not opened the bot yet. Their first message must succeed.
        const unopened=scope==='chat'&&/chat not found/i.test(error?.message??'');
        s.failed.set(key,{at:unopened?-Infinity:now(),unopened,retry:()=>enqueue(s,key,scope,run,{cooldown:true})});
        if(!unopened)report(s.botId,scope,error);
      }
    });
    s.tail=job;jobs.add(job);job.finally(()=>jobs.delete(job));
  }
  // Settles on close even if the transport ignores its signal.
  function abortable(signal,start){
    return new Promise((resolve,reject)=>{
      const stop=()=>reject(signal.reason);
      if(signal.aborted)return stop();
      signal.addEventListener('abort',stop,{once:true});
      Promise.resolve().then(start).then(resolve,reject).finally(()=>signal.removeEventListener('abort',stop));
    });
  }
  async function call(s,method,args){
    const {signal}=s.abort;
    for(let attempt=1;;attempt++){
      try{return await abortable(signal,()=>telegram.call(s.botId,method,args,{signal:AbortSignal.any([signal,AbortSignal.timeout(REQUEST_TIMEOUT)])}));}
      catch(error){
        if(signal.aborted||!(error?.retryAfter>0)||attempt===ATTEMPTS)throw error;
        await abortable(signal,()=>sleep(error.retryAfter*1000,signal));
      }
    }
  }
  const clear=(s,scope,language_code)=>call(s,'deleteMyCommands',{scope,language_code});

  function broad(s){
    for(const type of BROAD)for(const language of LANGUAGES)enqueue(s,`broad:${type}:${language}`,type,()=>
      s.botId!=='master'&&type==='all_group_chats'&&!language
        ?call(s,'setMyCommands',{scope:{type},commands:menuFor({role:null,group:true})})
        :clear(s,{type},language));
  }
  // `probe` publishes without knowing whether the user is in the group.
  function personal(s,chatId,userId,{probe=false,...options}={}){
    const {botId}=s,group=chatId!==userId,scope=group?'chat_member':'chat';
    enqueue(s,`${scope}:${chatId}:${userId}`,scope,async()=>{
      const recorded=row(botId,scope,chatId,userId);
      if(group&&!db.getChat(botId,chatId)){if(recorded)markPending(botId,scope,chatId,userId);return;}
      // Read the role now, not when the change was queued.
      const role=db.role(botId,userId),listed=group?MANAGERS.includes(role):Boolean(role);
      const address={type:scope,chat_id:chatId,...(group?{user_id:userId}:{})};
      if(!listed){
        if(!recorded)return;
        markPending(botId,scope,chatId,userId);await clear(s,address,'');forget(botId,scope,chatId,userId);return;
      }
      const commands=menuFor({role,group}),hash=digest(commands);
      if(recorded?.hash===hash)return;
      markPending(botId,scope,chatId,userId);
      try{await call(s,'setMyCommands',{scope:address,commands});}
      catch(error){
        // Telegram refused a user it does not know in this group: nothing was published.
        if(probe&&!recorded&&error?.code==='telegram_api_error'&&!error.retryAfter&&!s.abort.signal.aborted){forget(botId,scope,chatId,userId);return;}
        throw error;
      }
      confirm(botId,scope,chatId,userId,hash);
    },options);
  }
  // Only a listed command arrives as ephemeral, so managers need their lists before
  // their first command in a group; otherwise its answer would be public.
  const managers=botId=>[db.getBot(botId).ownerId,...db.sql.prepare("SELECT userId FROM roles WHERE botId=? AND role IN ('manager','admin')").all(botId).map(r=>r.userId)];
  const groups=botId=>db.sql.prepare("SELECT chatId FROM chats WHERE botId=? AND chatType IN ('group','supergroup')").all(botId).map(r=>r.chatId);
  function publishGroup(s,chatId){for(const userId of new Set(managers(s.botId)))personal(s,chatId,userId,{probe:true});}
  function cleanup(s,chatId,options){
    const {botId}=s;
    enqueue(s,`group_cleanup:${chatId}`,'group_cleanup',async()=>{
      if(!db.getChat(botId,chatId)||row(botId,'group_cleanup',chatId,0)?.hash)return;
      markPending(botId,'group_cleanup',chatId,0);
      for(const type of ['chat','chat_administrators'])for(const language of LANGUAGES)await clear(s,{type,chat_id:chatId},language);
      confirm(botId,'group_cleanup',chatId,0,'done');
    },options);
  }
  function masterOwner(s,options){
    const chat_id=config.serviceOwnerId;if(!chat_id)return;
    enqueue(s,'chat:owner','chat',async()=>{
      if(s.ownerListed)return;
      await call(s,'setMyCommands',{scope:{type:'chat',chat_id},commands:menuFor({master:true})});s.ownerListed=true;
    },options);
  }
  // Menus are a convenience: a storage failure here must not break command handling.
  const guarded=fn=>(botId,...args)=>{
    try{const s=state(botId);if(s&&(botId==='master'||db.getBot(botId)))fn(s,...args);}
    catch(error){report(botId,'internal',error);}
  };
  const reconcile=guarded(s=>{
    const {botId}=s;s.failed.clear();broad(s);
    if(botId==='master'){masterOwner(s);return;}
    const users=new Set([db.getBot(botId).ownerId,...db.sql.prepare('SELECT userId FROM roles WHERE botId=?').all(botId).map(r=>r.userId)]);
    for(const userId of users)personal(s,userId,userId);
    for(const r of db.sql.prepare("SELECT chatId,userId FROM command_menus WHERE botId=? AND scope!='group_cleanup'").all(botId))personal(s,r.chatId,r.userId);
    for(const chatId of groups(botId)){publishGroup(s,chatId);cleanup(s,chatId);}
  });
  return {
    start(botId){if(closed)return;removed.delete(botId);reconcile(botId);},
    observe:guarded((s,message)=>{
      const {chat,from}=message;
      if(!chat||!from||message.sender_chat)return;
      for(const failure of s.failed.values())if(!failure.unopened)failure.retry();
      if(s.botId==='master'){if(from.id===config.serviceOwnerId)masterOwner(s,{cooldown:true});return;}
      if(chat.type==='private'){personal(s,from.id,from.id,{cooldown:true});return;}
      if(!isGroup(chat.type)||!db.getChat(s.botId,chat.id))return;
      personal(s,chat.id,from.id,{cooldown:true});cleanup(s,chat.id,{cooldown:true});
    }),
    rolesChanged:guarded((s,userIds)=>{
      for(const userId of new Set(userIds)){
        personal(s,userId,userId);
        for(const r of db.sql.prepare("SELECT chatId FROM command_menus WHERE botId=? AND scope='chat_member' AND userId=?").all(s.botId,userId))personal(s,r.chatId,userId);
        if(MANAGERS.includes(db.role(s.botId,userId)))for(const chatId of groups(s.botId))personal(s,chatId,userId,{probe:true});
      }
    }),
    joined:guarded((s,chatId)=>{
      db.sql.prepare('UPDATE command_menus SET hash=NULL WHERE botId=? AND chatId=?').run(s.botId,chatId);
      for(const r of db.sql.prepare("SELECT userId FROM command_menus WHERE botId=? AND scope='chat_member' AND chatId=?").all(s.botId,chatId))personal(s,chatId,r.userId);
      publishGroup(s,chatId);cleanup(s,chatId);
    }),
    migrated:guarded((s,oldChatId,chatId)=>{
      db.sql.prepare('DELETE FROM command_menus WHERE botId=? AND chatId=?').run(s.botId,oldChatId);
      publishGroup(s,chatId);cleanup(s,chatId);
    }),
    close(botId){
      if(botId===undefined)closed=true;else removed.add(botId);
      for(const [id,s] of states)if(botId===undefined||id===botId){s.abort.abort();states.delete(id);}
    },
    async idle(){while(jobs.size)await Promise.allSettled([...jobs]);},
  };
}
