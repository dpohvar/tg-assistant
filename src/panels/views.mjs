import {supportedEfforts} from '../codex/model-catalog.mjs';

// Pure rendering of the agent and task panel. No effects and no permission decisions:
// the service passes only what this user may see and owns every button action.
export const PAGE=10,MESSAGE_PAGE=5;
const TEXT_LIMIT=3500,MESSAGE_LIMIT=1200;
const p=text=>({type:'paragraph',text});
const bold=text=>({type:'bold',text});
const code=text=>({type:'code',text:String(text)});
const inline=button=>({type:'button',button});
const off=text=>({text,disabled:{}});
const row=buttons=>({type:'buttons',align:'center',buttons});
export const clip=(text,max)=>{const chars=[...String(text)];return chars.length>max?chars.slice(0,max-1).join('')+'…':chars.join('');};
const spaced=items=>items.flatMap((x,i)=>i?[' ',x]:[x]);
const tokens=n=>n===null||n===undefined?'?':n<1000?String(n):`${Math.round(n/1000)}k`;
export function ago(at,now){
  const minutes=Math.max(0,Math.floor((now-Date.parse(at))/60000));
  return minutes<1?'just now':minutes<60?`${minutes} min ago`:minutes<1440?`${Math.floor(minutes/60)} h ago`:`${Math.floor(minutes/1440)} d ago`;
}
export const schedule=t=>t.at??`${t.cron} (${t.timezone})`;

function table(rows){
  return {type:'table',is_bordered:true,cells:rows.map(([name,value])=>[{text:name,is_header:true,align:'left',valign:'top'},{text:value,align:'left',valign:'top'}])};
}
function tail(blocks,{confirmation,status},button,rows){
  if(confirmation)blocks.push({type:'divider'},p(confirmation.text),row([button('Confirm',{do:'confirm'},'danger'),button('Cancel',{do:'cancel'})]));
  else for(const buttons of rows)if(buttons.length)blocks.push(row(buttons));
  if(status)blocks.push({type:'footer',text:status});
  return {blocks};
}
function pager({screen,total,size},button){
  const page=screen.page,from=total?page*size+1:0,to=Math.min((page+1)*size,total);
  const go=(text,ok,target)=>ok?button(text,{go:target},'success'):off(text);
  return row([
    ...(screen.back?[button('↩️',{go:screen.back},'success')]:[]),
    go('◀️',page>0,{...screen,page:page-1}),off(`${from}-${to}/${total}`),go('▶️',to<total,{...screen,page:page+1}),
    button('🔄',{do:'refresh'},'success'),
  ]);
}

function modelRows({catalog,current,more,enabled},button){
  if(!catalog.models){
    const note=catalog.failed?'Model list unavailable. Press 🔄 to retry.':'Loading the model list…';
    return [['Model',[current.model?code(current.model):'—',`  ${note}`]],['Effort',current.effort??'—']];
  }
  const pick=(text,selected,action)=>inline(selected?button(`✓ ${text}`,{do:'refresh'},'success'):enabled?button(text,action):off(text));
  const hidden=catalog.models.filter(m=>m.hidden&&m.model!==current.model);
  const shown=catalog.models.filter(m=>!m.hidden||more||m.model===current.model);
  const models=shown.map(m=>pick(m.model,m.model===current.model,{do:'model',model:m.model}));
  if(hidden.length)models.push(inline(button(more?'Less':'More…',{do:'more'})));
  const listed=catalog.models.find(m=>m.model===current.model);
  // Without one current model (a mass change) offer every effort known to the catalog.
  const efforts=current.any?[...new Set(catalog.models.flatMap(supportedEfforts))]:supportedEfforts(listed);
  const lost=current.model&&!listed?[code(current.model),' is no longer available. Choose another: ']:[];
  return [
    ['Model',models.length||lost.length?[...lost,...spaced(models)]:'No models available.'],
    ['Effort',efforts.length?spaced(efforts.map(e=>pick(e,e===current.effort,{do:'effort',effort:e}))):current.effort??'—'],
  ];
}

export function renderAgent(v,button){
  const {screen,agent,label,remote,admin,busyWork,compaction,context,now}=v;
  const act=(text,ok,action,style)=>ok?button(text,action,style):off(text);
  const status=v.stopping?['⏳ Stopping ',inline(button('Turn off',{do:'off'},'danger'))]
    :v.enabled?[`🟢 Enabled · ${v.phase} `,...(v.phase==='paused'?[inline(button('Resume',{do:'on'},'success')),' ']:[]),inline(button('Turn off',{do:'off'},'danger'))]
    :[agent?'⚪ Off ':'⚪ Off · not created yet ',inline(button('Turn on',{do:'on'},'success'))];
  const rows=[['Status',status],['Queue',`${v.queue}/10`]];
  if(admin)rows.push(...modelRows({catalog:v.catalog,current:v.current,more:v.more,enabled:!!agent},button));
  const usage=context?.usedTokens===null||context?.usedTokens===undefined?'Usage unknown':`${tokens(context.usedTokens)} / ${tokens(context.maxTokens)}${context.measuredAt?' · '+ago(context.measuredAt,now):''}`;
  rows.push(['Context',[
    ...(admin?[usage+(compaction?` · compaction ${compaction}`:'')+' ',inline(act('Compact',v.canCompact,{do:'compact'})),' ']:[]),
    ...(v.resetPending?['Reset pending ']:[]),inline(act('Clear',!!agent,{do:'clear'},'danger')),
  ]]);
  const blocks=[p(['🤖 ',bold(label)]),table(rows)];
  const ids=[...(remote&&screen.chatId<0?['Chat ID: ',code(screen.chatId)]:[]),...(agent?[remote&&screen.chatId<0?' · Agent ID: ':'Agent ID: ',code(agent.agentId)]:[])];
  if(ids.length)blocks.push({type:'footer',text:ids});
  return tail(blocks,v,button,[
    [act('Cancel work',busyWork,{do:'stopwork'}),button('Tasks',{go:{name:'tasks',chatId:screen.chatId,page:0,back:screen}}),
      ...(admin?[act('Messages',!!agent,{go:{name:'messages',chatId:screen.chatId,direction:'all',page:0,back:screen}})]:[])],
    [...(screen.back?[button('↩️',{go:screen.back},'success')]:admin?[button('💬 All chats',{go:{name:'chats',to:'agent',page:0,back:screen}})]:[]),button('🔄',{do:'refresh'},'success')],
  ]);
}

export function renderChats(v,button){
  const {screen,items,total}=v,blocks=[p(['💬 ',bold(screen.to==='tasks'?'Chats · tasks':'Chats')])];
  if(!items.length)blocks.push(p('No chats are connected.'));
  for(const c of items)blocks.push(p([inline(button(`${c.enabled?'🟢':c.agentId?'⚪':'➖'} ${c.label}`,{go:screen.to==='tasks'?{name:'tasks',chatId:c.chatId,page:0,back:screen}:{name:'agent',chatId:c.chatId,back:screen}},'link')),
    c.agentId?`  ${c.enabled?c.model:'off'}`:'  no agent']));
  blocks.push(pager({screen,total,size:PAGE},button));
  return tail(blocks,v,button,screen.to==='tasks'?[]:[
    [button('Stop all',{do:'stopall'},'danger'),button('Clear all',{do:'clearall'},'danger')],
    [button('Model for all',{go:{name:'models',scope:'all',back:screen}}),button('Default model',{go:{name:'models',scope:'default',back:screen}})],
  ]);
}

export function renderModels(v,button){
  const all=v.screen.scope==='all';
  const blocks=[p(['🧠 ',bold(all?'Model for all agents':'Default model for new agents')]),
    table(modelRows({catalog:v.catalog,current:v.current,more:v.more,enabled:true},button)),
    {type:'footer',text:all?`Changes all ${v.count} existing agents, including disabled ones.`:'Existing agents keep their settings.'}];
  return tail(blocks,v,button,[[button('↩️',{go:v.screen.back},'success'),button('🔄',{do:'refresh'},'success')]]);
}

export function renderMessages(v,button){
  const {screen,items,total}=v,blocks=[p(['✉️ ',bold(`Agent messages · ${v.label}`)])];
  blocks.push(row([['all','All'],['from','From'],['to','To']].map(([direction,text])=>direction===screen.direction?button(`✓ ${text}`,{do:'refresh'},'success'):button(text,{go:{...screen,direction,page:0}}))));
  if(!items.length)blocks.push(p('No messages. They are kept for seven days.'));
  for(const m of items)blocks.push(p([bold(`${m.from} → ${m.to}`),`  ${new Date(m.date).toISOString()}`]),{type:'blockquote',blocks:[p(clip(m.text,MESSAGE_LIMIT)||' ')]});
  blocks.push(pager({screen,total,size:MESSAGE_PAGE},button));
  return tail(blocks,v,button,[]);
}

export function renderTasks(v,button){
  const {screen,items,total}=v,blocks=[p(['⏰ ',bold(`Tasks · ${v.label}`)])];
  if(!items.length)blocks.push(p('No scheduled tasks.'));
  for(const t of items)blocks.push(p([inline(button(`${t.missed?'⚠️ ':''}${clip(t.description,60)}`,{go:{name:'task',chatId:screen.chatId,taskId:t.taskId,back:screen}},'link')),`  ${schedule(t)}${t.missed?` · missed ${t.missed}`:''}`]));
  blocks.push(pager({screen,total,size:PAGE},button));
  if(v.retryNote)blocks.push({type:'footer',text:v.retryNote});
  return tail(blocks,v,button,[[
    v.retryable?button('Retry all',{do:'retryall'}):off('Retry all'),total?button('Delete all',{do:'deleteall'},'danger'):off('Delete all'),
    ...(v.admin&&!screen.back?[button('💬 All chats',{go:{name:'chats',to:'tasks',page:0,back:screen}})]:[]),
  ]]);
}

export function renderTask(v,button){
  const {screen,task}=v;
  const blocks=[p(['⏰ ',bold(task.description)]),table([
    ['Chat',v.label],['Schedule',schedule(task)],['State',task.state],['Missed',String(task.missed)],
  ]),{type:'pre',text:clip(task.text,TEXT_LIMIT)}];
  if([...task.text].length>TEXT_LIMIT)blocks.push({type:'footer',text:`Shortened to ${TEXT_LIMIT} characters.`});
  blocks.push({type:'footer',text:['Task ID: ',code(task.taskId)]});
  if(v.retryNote)blocks.push({type:'footer',text:v.retryNote});
  return tail(blocks,v,button,[
    [v.retryable?button('Retry',{do:'retry'}):off('Retry'),button('Delete',{do:'delete'},'danger')],
    [button('↩️',{go:screen.back},'success'),button('🔄',{do:'refresh'},'success')],
  ]);
}
