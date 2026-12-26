import {PAGE,bold,clip,code,inline,off,p,pager,table,tail} from './blocks.mjs';
import {elsewhere,utc} from './owned.mjs';

const failure=e=>e?clip([e.code,e.message].filter(Boolean).join(': '),200):'none';
// Widgets belong to the agent that created them, even when published in another chat.
export function createWidgetSection({db,widgets,owners,label,name,ask,each,summary,count}){
  const role=()=>'admin',store=widgets?.store;
  const list=(botId,agentId)=>agentId&&store?store.list({botId}).filter(w=>w.agentId===agentId):[];
  const find=(s,id)=>{const w=store?.get(id);return w?.botId===s.botId?w:null;};
  const chatOf=agentId=>db.sql.prepare('SELECT chatId FROM agents WHERE agentId=?').get(agentId)?.chatId;
  owners.counts.widgets=(botId,agentId)=>list(botId,agentId).length;
  function link({target},chat){
    let username;try{username=JSON.parse(chat?.json??'{}').username;}catch{}
    if(username)return `https://t.me/${username}/${target.messageId}`;
    return String(target.chatId).startsWith('-100')?`https://t.me/c/${String(target.chatId).slice(4)}/${target.messageId}`:null;
  }
  function publication(s,view){
    const {target}=view,chat=target.chatId&&db.getChat(s.botId,target.chatId),where=chat?name(chat):`chat ${target.chatId}`;
    if(target.ephemeralMessageId)return p(`Private view for ${target.receiverUserId} in ${where}`);
    if(target.inlineMessageId)return p('Inline message');
    const text=`Message ${target.messageId} in ${where}`,url=['group','supergroup','channel'].includes(chat?.chatType??view.chatType)?link(view,chat):null;
    return p([url?{type:'url',url,text}:text]);
  }
  function drawList(s,screen,button,v){
    const {items,total}=v.paged(list(s.botId,db.agent(s.botId,screen.chatId)?.agentId),PAGE),blocks=[p(['🧩 ',bold(`Widgets · ${label(s,screen.chatId)}`)])];
    if(!total)blocks.push(p('No widgets.'));
    for(const w of items)blocks.push(p([inline(button(clip(w.description,60)||w.widgetId,{go:{name:'widget',widget:w.widgetId,chatId:screen.chatId,back:screen}},'link')),`  ${w.status}`]));
    blocks.push(pager({screen,total,size:PAGE},button));
    return tail(blocks,v,button,[[total?button('Delete all',{do:'widget.clear'},'danger'):off('Delete all'),...elsewhere(owners,s,screen,button)]]);
  }
  function drawCard(s,screen,button,v){
    const w=find(s,screen.widget),views=store.listViews?.(w.widgetId)??[],possible=store.listCandidates?.(w.widgetId)??[];
    const blocks=[p(['🧩 ',bold(clip(w.description,200)||w.widgetId)]),table([['Status',w.status],['Owner',label(s,chatOf(w.agentId))],['Views',String(views.length)],['Created',utc(w.createdAt)],['Error',failure(w.lastError)]])];
    if(views.length)blocks.push(p(bold('Publications')),...views.slice(0,PAGE).map(view=>publication(s,view)));
    if(views.length>PAGE)blocks.push(p(`and ${views.length-PAGE} more`));
    if(possible.length)blocks.push(p(`Possible publications without confirmation: ${possible.length}`));
    blocks.push({type:'footer',text:['Widget ID: ',code(w.widgetId)]});
    return tail(blocks,v,button,[[button('Details',{go:{name:'widgetdetails',widget:w.widgetId,chatId:screen.chatId,back:screen}}),button('Delete',{do:'widget.delete'},'danger')],[button('↩️',{go:screen.back},'success'),button('🔄',{do:'refresh'},'success')]]);
  }
  function drawDetails(s,screen,button,v){
    const w=find(s,screen.widget),lines=[`Handler: ${w.handler??'unknown'}`,`Store version: ${w.storeVersion??0}; revision: ${w.storeRevision??0}`,`Last error: ${w.lastError?JSON.stringify(w.lastError):'none'}`];
    for(const x of store.listViews?.(w.widgetId)??[])lines.push('',`View ${x.id} (${x.exportName??'[Function]'}, ${x.status??'active'})`,`Props: ${JSON.stringify(x.props??{})}`,`Error: ${x.lastError?JSON.stringify(x.lastError):'none'}`);
    for(const x of store.listCandidates?.(w.widgetId)??[])lines.push('',`Possible publication ${x.viewId}: ${JSON.stringify(x.target)} (${x.reason})`);
    return tail([p(['🧩 ',bold(clip(w.description,100)||w.widgetId)]),{type:'pre',text:clip(lines.join('\n'),3500)}],v,button,[[button('↩️',{go:screen.back},'success')]]);
  }
  const remove=w=>widgets.delete(w,{widgetId:w.widgetId},{administrative:true});
  const gone=(s,{widget})=>find(s,widget)?'':'This widget no longer exists.';
  return {
    screens:{widgets:{role,draw:drawList},widget:{role,draw:drawCard,gone},widgetdetails:{role,draw:drawDetails,gone}},
    actions:{
      'widget.delete'(s){
        const {screen}=s;
        return ask(s,{text:'Delete this widget? Its saved state is lost and its buttons stop working; the messages stay.',role:'admin',status:'Deleting…',
          run:async()=>{const w=find(s,screen.widget);if(!w)return 'This widget no longer exists.';await remove(w);if(s.screen===screen)s.screen=screen.back;return 'Widget deleted.';}});
      },
      'widget.clear'(s){
        const {screen}=s,ids=list(s.botId,db.agent(s.botId,screen.chatId)?.agentId).map(w=>w.widgetId);
        return ask(s,{text:`Delete ${count(ids.length,'widget')} of the agent · ${label(s,screen.chatId)}? Their saved state is lost and their buttons stop working; the messages stay.`,role:'admin',status:'Deleting…',
          run:async()=>summary('Deleted',await each(ids,async id=>{const w=find(s,id);if(w)await remove(w);}))});
      },
    },
  };
}
