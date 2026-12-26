import {formatSize} from '../browse/render.mjs';
import {PAGE,bold,clip,code,inline,off,p,pager,table,tail} from './blocks.mjs';
import {elsewhere,utc} from './owned.mjs';

// WebSocket connections of one chat's agent. Full addresses may contain secrets, so only
// the origin is shown.
export function createSocketSection({db,websockets,owners,label,ask}){
  const role=()=>'admin',list=(botId,agentId)=>agentId&&websockets?websockets.list({botId,agentId}).connections:[];
  const record=(s,id)=>{const r=websockets?.records.get(id);return r?.scope.botId===s.botId?r:null;};
  const view=r=>list(r.scope.botId,r.scope.agentId).find(c=>c.connectionId===r.connectionId);
  owners.counts.sockets=(botId,agentId)=>list(botId,agentId).length;
  function drawList(s,screen,button,v){
    const {items,total}=v.paged(list(s.botId,db.agent(s.botId,screen.chatId)?.agentId),PAGE),blocks=[p(['🌐 ',bold(`WebSocket · ${label(s,screen.chatId)}`)])];
    if(!total)blocks.push(p('No connections.'));
    for(const c of items)blocks.push(p([inline(button(`${c.status==='open'?'🟢':c.status==='closed'?'⚪':'🟡'} ${clip(c.description,60)}`,{go:{name:'socket',socket:c.connectionId,chatId:screen.chatId,back:screen}},'link')),`  ${c.status==='open'?`${c.queued} queued`:c.status}`]));
    blocks.push(pager({screen,total,size:PAGE},button));return tail(blocks,v,button,[elsewhere(owners,s,screen,button)]);
  }
  function drawCard(s,screen,button,v){
    const c=view(record(s,screen.socket));
    const blocks=[p(['🌐 ',bold(clip(c.description,100))]),table([['Server',c.origin],['Status',c.status],['Opened',utc(c.openedAt)],...(c.closedAt?[['Closed',utc(c.closedAt)]]:[]),
      ['Received',`${formatSize(c.receivedBytes)} · sent ${formatSize(c.sentBytes)}`],['Queue',`${c.queued} message${c.queued===1?'':'s'} · ${formatSize(c.queuedBytes)}`],['Files',formatSize(c.binaryBytes)]]),
      {type:'footer',text:['Connection ID: ',code(c.connectionId)]}];
    return tail(blocks,v,button,[[c.status==='closed'?off('Close'):button('Close',{do:'ws.close'}),button('Delete',{do:'ws.delete'},'danger')],[button('↩️',{go:screen.back},'success'),button('🔄',{do:'refresh'},'success')]]);
  }
  const act=(kind,text,status,done)=>s=>{
    const {screen}=s;
    return ask(s,{text,role:'admin',status,run:()=>{const r=record(s,screen.socket);if(!r)return 'This connection no longer exists.';websockets[kind](r.scope,r.connectionId,{reason:'admin'});if(kind==='delete'&&s.screen===screen)s.screen=screen.back;return done;}});
  };
  return {
    screens:{sockets:{role,draw:drawList},socket:{role,draw:drawCard,gone:(s,{socket})=>record(s,socket)?'':'This connection no longer exists.'},owners:owners.screen},
    actions:{
      'ws.close':act('close','Close this connection? Its unread messages and files stay for one hour.','Closing…','Connection closed.'),
      'ws.delete':act('delete','Delete this connection? Its unread messages and files are deleted now.','Deleting…','Connection deleted.'),
    },
  };
}
