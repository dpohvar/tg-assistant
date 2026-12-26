import {roles} from '../access/scope.mjs';
import {changeModel,changeEffort} from '../agents/settings.mjs';
import {createPanelHost} from './host.mjs';
import {createInputRequests} from './input.mjs';
import {createChatSection} from './chat.mjs';
import {createPeopleSection} from './people.mjs';
import {createRulesSection} from './rules.mjs';
import {createVaultSection} from './vault.mjs';
import {createMcpSection} from './mcp.mjs';
import {createSocketSection} from './websocket.mjs';
import {createWidgetSection} from './widget.mjs';
import {createOwners} from './owned.mjs';
import {createMcpActions} from '../mcp/actions.mjs';
import {PAGE,MESSAGE_PAGE,clip,renderAgent,renderChats,renderModels,renderMessages,renderTasks,renderTask} from './views.mjs';

const CATALOG_TTL=600000;
// Sections that do not belong to one chat.
const PLAIN={user:{name:'users',page:0},owner:{name:'owner'},rules:{name:'rules'},vault:{name:'secrets',page:0},mcp:{name:'servers',page:0}};
// Sections whose first screen belongs to a chat and has another name than the command.
const LOCAL={task:'tasks',ws:'sockets',widget:'widgets'},PAGED=new Set(['tasks','triggers','sockets','widgets']);
const count=(n,one)=>`${n} ${one}${n===1?'':'s'}`;

// One panel per user and bot serves all its commands. Actions call controller functions;
// this module adds navigation, permissions and confirmations. It draws the agent and task
// screens itself. A section is {screens:{NAME:{role,draw,enter?}},actions:{NAME}}.
export function createControlPanel(deps){
  const {db,telegram,now=Date.now,onError=()=>{},scheduler,agentControl,controlReply,agentStatus,contextStatus,setAgentState,clearContext,models}=deps;
  const sql=db.sql,catalog={models:null,failed:false,at:-Infinity,loading:null};
  const agentById=(botId,id)=>sql.prepare('SELECT * FROM agents WHERE botId=? AND agentId=?').get(botId,id);
  const holds=(s,role)=>Boolean(db.getBot(s.botId))&&(roles[db.role(s.botId,s.userId)]??0)>=roles[role];
  const allow=(s,role)=>{if(!holds(s,role))throw Object.assign(new Error(`Access denied. This needs the ${role} role or higher.`),{safe:true});};
  const local=(s,chatId)=>chatId===s.home?s.group?'manager':'user':'admin';
  const needed=(s,screen)=>sections.screens[screen.name]?.role(s,screen)??(['agent','tasks','task'].includes(screen.name)?local(s,screen.chatId):'admin');
  const errorText=(_s,error)=>clip(error?.message??'Operation failed.',300);
  const host=createPanelHost({db,telegram,now,onError,prefix:'cp',name:'Panel',again:'Send the command again.',authorize:s=>allow(s,needed(s,s.screen)),draw,act,errorText,onDispose:s=>input.cancel(s)});
  const input=createInputRequests({db,telegram,host,now,peers:deps.peers});
  const context={...deps,mcp:deps.mcp??createMcpActions(deps),now,onError,host,input,allow,holds,local,label,name,errorText,quick,effect,ask,each,summary,count,owners:createOwners({db,name})};
  const sections={screens:{},actions:{}};
  for(const section of [createChatSection,createPeopleSection,createRulesSection,createVaultSection,createMcpSection,createSocketSection,createWidgetSection].map(create=>create(context)))for(const part of ['screens','actions'])Object.assign(sections[part],section[part]);

  function label(s,chatId){
    if(chatId===s.home)return 'This chat';
    const chat=db.getChat(s.botId,chatId);return chat?name(chat):String(chatId);
  }
  function name(chat){
    let username;try{username=JSON.parse(chat.json).username;}catch{}
    return clip(chat.name||(username?'@'+username:chat.chatType==='private'?'Private chat':String(chat.chatId)),40);
  }
  function details(t){
    const a=sql.prepare('SELECT * FROM agents WHERE agentId=?').get(t.agentId),firings=sql.prepare('SELECT * FROM task_firings WHERE taskId=?').all(t.taskId);
    const enabled=Boolean(db.getChat(a.botId,a.chatId)?.agentEnabled);
    const missed=firings.filter(f=>f.state==='pending'&&(f.failed||f.missedReason)).reduce((n,f)=>n+f.count,0);
    const state=!enabled?'agent disabled':firings.some(f=>f.state==='processing')?'processing':scheduler.queued.has(t.taskId)?'queued':'waiting';
    return {...t,state,missed,retryable:state==='waiting'&&missed>0};
  }
  const tasksOf=a=>a?scheduler.list(a).tasks.map(t=>details(scheduler.task(t.taskId))):[];
  const retryNote=tasks=>tasks.some(t=>t.missed&&t.state==='agent disabled')?'The agent is off. Turn it on to retry missed tasks.':'';
  const agentsOf=botId=>sql.prepare('SELECT agents.*,chats.agentEnabled FROM agents JOIN chats USING(botId,chatId) WHERE botId=? ORDER BY createdAt,agentId').all(botId);

  function loadCatalog(force=false){
    if(!force&&catalog.models&&now()-catalog.at<CATALOG_TTL)return null;
    if(!catalog.loading)catalog.failed=false;
    return catalog.loading??=Promise.resolve().then(models).then(list=>{Object.assign(catalog,{models:list,failed:false,at:now()});return list;},error=>{catalog.failed=true;catalog.models=null;onError(error);return null;}).finally(()=>{catalog.loading=null;});
  }
  // Screens open at once; slow rows are filled in when their data arrives.
  function enter(s,{refresh}={}){
    sections.screens[s.screen.name]?.enter?.(s,{refresh});
    if(!['agent','models'].includes(s.screen.name)||!holds(s,'admin'))return;
    const pending=loadCatalog(),view=s.view;
    if(pending)host.track(pending.then(()=>{if(s.active&&s.view===view&&!s.busy)return host.publish(s,{keep:true});}).catch(onError));
  }

  function draw(s,button){
    let screen=s.screen;
    // A task or chat can disappear while its screen is open.
    if(screen.name==='task'&&scheduler.task(screen.taskId)===undefined){screen=s.screen=screen.back;s.confirmation=null;s.status||='This task no longer exists.';}
    const gone=sections.screens[screen.name]?.gone?.(s,screen);
    if(gone){while(sections.screens[screen.name]?.gone?.(s,screen))screen=screen.back;s.screen=screen;s.confirmation=null;s.status||=gone;}
    if(screen.chatId!==undefined&&!db.getChat(s.botId,screen.chatId)){
      if(screen.chatId===s.home)throw new Error('Chat is not connected.');
      while(screen.chatId!==undefined&&screen.back)screen=screen.back;
      s.screen=screen;s.confirmation=null;s.status='This chat is no longer connected.';
    }
    const admin=holds(s,'admin'),common={screen,admin,confirmation:s.confirmation,status:s.status,more:s.more,catalog};
    const a=screen.chatId===undefined?null:db.agent(s.botId,screen.chatId),shown=screen.chatId===undefined?'':label(s,screen.chatId);
    const paged=(all,size)=>{screen.page=Math.min(screen.page,Math.max(0,Math.ceil(all.length/size)-1));return {total:all.length,items:all.slice(screen.page*size,(screen.page+1)*size)};};
    const own=sections.screens[screen.name];if(own)return {rich:own.draw(s,screen,button,{...common,paged})};
    if(screen.name==='agent'){
      const chat=db.getChat(s.botId,screen.chatId),bot=db.getBot(s.botId),state=a?agentStatus(a.agentId):{status:'idle',queue:0};
      const enabled=Boolean(chat.agentEnabled&&a),compaction=a?agentControl.status(a.agentId).compact:null;
      const phase=state.status==='idle'&&state.busy?'working':state.status;
      return {rich:renderAgent({...common,agent:a,label:shown,remote:screen.chatId!==s.home,enabled,stopping:Boolean(a?.stopPending),resetPending:Boolean(a?.contextResetPending&&!a.stopPending),phase,queue:state.queue??0,
        current:a?{model:a.model,effort:a.effort}:{model:bot.defaultModel,effort:bot.defaultEffort},compaction,context:a&&admin?contextStatus(a.agentId):null,
        busyWork:enabled&&(phase!=='idle'&&phase!=='paused'||state.queue>0||Boolean(compaction)),canCompact:enabled&&Boolean(a.threadId)&&!compaction&&!['paused','cancelling','unknown'].includes(phase),now:now()},button)};
    }
    if(screen.name==='chats'){
      const rows=sql.prepare("SELECT chats.*,agents.agentId,agents.model FROM chats LEFT JOIN agents USING(botId,chatId) WHERE botId=?").all(s.botId)
        // A channel has no agent of its own, so it is listed only for /chat.
        .filter(c=>screen.to==='chat'||c.chatType!=='channel'||c.agentId)
        .map(c=>({chatId:c.chatId,agentId:c.agentId,model:c.model,enabled:Boolean(c.agentEnabled&&c.agentId),label:name(c)}))
        .sort((x,y)=>y.enabled-x.enabled||Boolean(y.agentId)-Boolean(x.agentId)||x.label.localeCompare(y.label)||x.chatId-y.chatId);
      return {rich:renderChats({...common,...paged(rows,PAGE)},button)};
    }
    if(screen.name==='models'){
      const bot=db.getBot(s.botId),all=screen.scope==='all';
      return {rich:renderModels({...common,current:all?{any:true}:{model:bot.defaultModel,effort:bot.defaultEffort},count:all?agentsOf(s.botId).length:0},button)};
    }
    if(screen.name==='messages'){
      const who=id=>{const x=agentById(s.botId,id);return x?label(s,x.chatId):id;};
      const rows=a?sql.prepare('SELECT * FROM agent_messages WHERE botId=? AND (fromAgentId=? OR toAgentId=?) ORDER BY date DESC,id DESC').all(s.botId,a.agentId,a.agentId).filter(m=>screen.direction==='all'||m[screen.direction==='from'?'fromAgentId':'toAgentId']===a.agentId):[];
      const page=paged(rows,MESSAGE_PAGE);page.items=page.items.map(m=>({...m,from:who(m.fromAgentId),to:who(m.toAgentId)}));
      return {rich:renderMessages({...common,...page,label:shown},button)};
    }
    if(screen.name==='tasks'){
      const all=tasksOf(a);
      return {rich:renderTasks({...common,...paged(all,PAGE),label:shown,retryable:all.some(t=>t.retryable),retryNote:retryNote(all)},button)};
    }
    const task=details(scheduler.task(screen.taskId));
    return {rich:renderTask({...common,task,label:shown,retryable:task.retryable,retryNote:task.retryable?'':retryNote([task])||(task.missed?'':'Nothing was missed, so there is nothing to retry.')},button)};
  }

  // `role` is checked again inside the effect: the screen may have changed meanwhile.
  function effect(s,role,status,fn){return host.operation(s,status,async()=>{allow(s,role);return fn();});}
  async function quick(s,role,fn){
    try{allow(s,role);s.status=await fn()??'';}catch(error){s.status='Failed: '+errorText(s,error);onError(error);}
    await host.publish(s);
  }
  async function ask(s,confirmation){s.confirmation=confirmation;s.status='';await host.publish(s);}
  async function each(ids,fn){
    let done=0;const errors=[];
    for(const id of ids)try{await fn(id);done++;}catch(error){errors.push(errorText(null,error));}
    return {done,errors};
  }
  function summary(verb,{done,errors}){return `${verb}: ${done}${errors.length?`; failed: ${errors.length}. ${[...new Set(errors)].slice(0,3).join(' ')}`:'.'}`;}

  // The long-running result arrives as a separate message, which survives a closed panel.
  async function request(s,cb,kind,a,role){
    const view=s.view,store=agentControl.store,cancel=kind==='cancel';
    if(!db.getChat(s.botId,a.chatId)?.agentEnabled)throw new Error('The agent is off.');
    const replyId=JSON.stringify([s.botId,view.address.chatId,'panel',cb.id,s.userId,kind]);
    if(!store.prepareReply(a.agentId,replyId,{action:kind,requesterUserId:s.userId}))return 'Already requested.';
    let replyTarget;
    try{
      const m=await host.say(s,view,cb,cancel?'Cancelling current work…':'Compaction queued.');
      if(!m)throw new Error('Telegram did not confirm the status message.');
      replyTarget={botId:s.botId,chatId:view.address.chatId,requesterUserId:s.userId,...(view.address.ephemeral?{ephemeralMessageId:m.ephemeral_message_id,receiverUserId:s.userId}:{messageId:m.message_id}),replyId,requiredRole:role};
      store.updateReply(replyId,'prepared',{target:replyTarget});
    }catch(error){store.updateReply(replyId,'unknown');throw error;}
    allow(s,role);
    const result=cancel?agentControl.cancel(a,{replyTarget}):agentControl.requestCompact(a,{kind:'manual',replyTarget});
    if(result.status!=='accepted'){await controlReply(replyTarget,`Control request: ${result.status}.`);return `Request not accepted: ${result.status}.`;}
    return cancel?'Cancellation requested.':'Compaction requested.';
  }

  async function settings(s,entry){
    const {screen,botId}=s,field=entry.do,value=entry[field];
    const apply=async target=>{
      const list=await Promise.resolve().then(models).catch(error=>{onError(error);throw new Error('The model list is unavailable. Try again.');});
      if(field==='effort'){changeEffort({db,botId,catalog:list,...target,effort:value});return `Effort: ${value}. Applies from the next turn.`;}
      const result=changeModel({db,botId,catalog:list,...target,model:value});
      const note=!result.adjusted?'':target.agentIds?.length>1?` Effort changed for ${count(result.adjusted,'agent')} to the recommended one.`:` Effort changed to ${result.effort}, which this model recommends.`;
      return `Model: ${value}.${note} Applies from the next turn.`;
    };
    if(screen.name==='agent'){
      const a=db.agent(botId,screen.chatId);if(!a)throw new Error('Turn the agent on first.');
      return quick(s,'admin',()=>apply({agentIds:[a.agentId]}));
    }
    if(screen.scope==='default')return quick(s,'admin',()=>apply({useDefault:true}));
    const agentIds=agentsOf(botId).map(a=>a.agentId);
    if(!agentIds.length)return quick(s,'admin',()=>'No agents exist yet.');
    return ask(s,{text:`Set ${field} ${value} for ${count(agentIds.length,'agent')}?`,role:'admin',status:'Saving…',run:()=>apply({agentIds})});
  }

  async function act(s,entry,cb){
    const {screen,botId}=s;
    if(entry.go){
      try{allow(s,needed(s,entry.go));s.screen=entry.go;s.status='';s.confirmation=null;s.more=false;input.cancel(s);}catch(error){s.status='Failed: '+errorText(s,error);}
      await host.publish(s);enter(s);return;
    }
    if(entry.do==='confirm'){
      const c=s.confirmation;s.confirmation=null;if(!c)throw new Error('Confirmation expired.');
      return effect(s,c.role,c.status,c.run);
    }
    s.confirmation=null;s.status='';
    if(entry.do==='refresh'){if(catalog.failed)loadCatalog(true);await host.publish(s);enter(s,{refresh:true});return;}
    if(entry.do==='cancel')return host.publish(s);
    if(entry.do==='more'){s.more=!s.more;return host.publish(s);}
    try{
      if(sections.actions[entry.do])return await sections.actions[entry.do](s,entry,cb);
      if(entry.do==='model'||entry.do==='effort')return await settings(s,entry);
      if(entry.do==='stopall'||entry.do==='clearall'){
        const stop=entry.do==='stopall',agents=agentsOf(botId).filter(a=>!stop||a.agentEnabled);
        if(!agents.length)return await quick(s,'admin',()=>stop?'No agents are on.':'No agents exist yet.');
        return await ask(s,stop?{text:`Turn off ${count(agents.length,'agent')}? Their contexts and waiting messages will be discarded. Notes, history and tasks stay.`,role:'admin',status:'Stopping…',
            run:async()=>summary('Turned off',await each(agents,a=>setAgentState(botId,a.chatId,false)))}
          :{text:`Clear the context of ${count(agents.length,'agent')}? They will forget their current conversations. Notes, history, tasks and waiting messages stay.`,role:'admin',status:'Clearing…',run:async()=>{
            const results=await Promise.allSettled(agents.map(a=>clear(botId,a)));
            return summary('Cleared or scheduled',{done:results.filter(r=>r.status==='fulfilled').length,errors:results.filter(r=>r.status==='rejected').map(r=>errorText(s,r.reason))});
          }});
      }
      const role=local(s,screen.chatId),where=screen.chatId===s.home?'in this chat':`in ${label(s,screen.chatId)}`,a=db.agent(botId,screen.chatId);
      if(entry.do==='on')return await quick(s,role,()=>setAgentState(botId,screen.chatId,true));
      if(entry.do==='off')return await ask(s,{text:`Turn off the agent ${where}? Its context and waiting messages will be discarded. Notes, history and tasks stay.`,role,status:'Turning off…',run:()=>setAgentState(botId,screen.chatId,false)});
      if(entry.do==='clear')return await ask(s,{text:`Clear the agent context ${where}? The agent will forget the current conversation. Notes, history, tasks and waiting messages stay.`,role,status:'Clearing…',run:()=>clear(botId,a)});
      if(entry.do==='stopwork')return await effect(s,role,'Cancelling…',()=>request(s,cb,'cancel',a,role));
      if(entry.do==='compact')return await effect(s,'admin','Requesting compaction…',()=>request(s,cb,'compact',a,'admin'));
      if(entry.do==='retry')return await quick(s,role,()=>{scheduler.retry(screen.taskId);return 'Queued for another attempt.';});
      if(entry.do==='delete'){
        const task=scheduler.task(screen.taskId);if(!task)return await host.publish(s);
        return await ask(s,{text:`Delete the task “${clip(task.description,60)}”? Effects that already happened stay.`,role,status:'Deleting…',run:()=>{scheduler.cancel({agentId:task.agentId},[task.taskId]);if(s.screen===screen)s.screen=screen.back;return 'Task deleted.';}});
      }
      if(entry.do==='retryall'||entry.do==='deleteall'){
        const retry=entry.do==='retryall',tasks=tasksOf(a).filter(t=>!retry||t.retryable);
        if(!tasks.length)return await quick(s,role,()=>'Nothing to do.');
        return await ask(s,{text:retry?`Retry ${count(tasks.length,'missed task')} ${where}? Effects that already happened may repeat.`:`Delete ${count(tasks.length,'task')} ${where}? Effects that already happened stay.`,role,status:retry?'Queuing…':'Deleting…',
          run:async()=>summary(retry?'Queued':'Deleted',await each(tasks,t=>{if(!scheduler.task(t.taskId))throw new Error('Some tasks no longer exist.');return retry?scheduler.retry(t.taskId):scheduler.cancel({agentId:t.agentId},[t.taskId]);}))});
      }
    }catch(error){s.status='Failed: '+errorText(s,error);onError(error);await host.publish(s);}
  }
  async function clear(botId,a){
    const text=await clearContext(botId,a.chatId,a.agentId);
    if(/^Context reset failed/.test(text))throw new Error('The context could not be cleared. Try again.');
    return /^Context reset scheduled/.test(text)?'The context will be cleared after the current work.':'Context cleared.';
  }

  return {
    // `target` is {chatId}, {taskId}, {userId}, {secret}, {server}, {socket}, {widget} or
    // {owners}; without it the section shows its first screen.
    open(botId,message,{section,target,hint='',confirmation=null}){
      const home=message.chat.id,group=message.chat.type!=='private';
      return host.open(botId,message,()=>({}),s=>{
        const viewer={botId,userId:message.from.id,home,group};
        const local=(name,chatId)=>({name,chatId,...(PAGED.has(name)?{page:0}:{})});
        let first;
        if(PLAIN[section])first=target?.userId?{name:'user',userId:target.userId,back:PLAIN[section]}:target?.secret?{name:'secret',secret:target.secret,back:PLAIN[section]}:target?.server?{name:'server',server:target.server,back:PLAIN[section]}:{...PLAIN[section]};
        else{
          const name=LOCAL[section]??section,owners={name:'owners',of:name,page:0,back:local(name,home)},chatId=target?.chatId??home;first=local(name,chatId);
          if(target&&chatId!==home)first.back=['sockets','widgets'].includes(name)?owners:{name:'chats',to:name,page:0,back:local(name,home)};
          if(target?.owners)first=owners;
          if(target?.socket)first={name:'socket',socket:target.socket,chatId,back:first};
          if(target?.widget)first={name:'widget',widget:target.widget,chatId,back:first};
          if(target?.taskId)first={name:'task',chatId,taskId:target.taskId,back:first};
        }
        allow(viewer,needed(viewer,first));
        return ()=>{input.cancel(s);Object.assign(s,{home,group,screen:first,more:false,status:hint,confirmation});};
      }).then(()=>{const s=host.get(botId,message.from.id);if(s?.active)enter(s);});
    },
    receive:input.receive,
    callback:host.callback,close:host.close,idle:host.idle,
  };
}
