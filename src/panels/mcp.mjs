import {redactMcpConfig} from '../mcp/config.mjs';
import {PAGE,bold,clip,code,inline,off,p,pager,table,tail} from './blocks.mjs';

const FRESH=60000,PARALLEL=4,LOGIN={oAuth:'authorized',notLoggedIn:'required'};

// Configured MCP servers. Checking one starts a process, so the screens open first and
// each answer is added when it arrives.
export function createMcpSection({host,mcp,testMcp,now,onError,allow,ask}){
  const role=()=>'admin',servers=s=>mcp.store.list(s.botId),find=(s,name)=>servers(s).find(e=>e.name===name);
  const known=(s,name)=>{const c=s.mcp?.get(name);return c?.revision===mcp.store.revision(s.botId)?c:null;};
  const status=(s,entry)=>entry.config.enabled===false?'disabled':known(s,entry.name)?.status??'checking…';
  async function check(s,entry,revision){
    let result;
    try{
      if(!testMcp)throw new Error('MCP runtime is not configured.');
      const {authStatus,tools=[]}=await testMcp(s.botId,entry);
      result={status:authStatus==='notLoggedIn'?'authorization required':'connected',authStatus,tools};
    }catch(error){result={status:error.code==='mcp_auth_required'?'authorization required':'unavailable',authStatus:error.code==='mcp_auth_required'?'notLoggedIn':undefined,tools:[]};}
    if(mcp.store.revision(s.botId)===revision)s.mcp.set(entry.name,{...result,revision,at:now()});
  }
  function load(s,{refresh=false}={}){
    const {view,screen}=s,revision=mcp.store.revision(s.botId);s.mcp??=new Map();s.mcpChecks??=new Set();
    const all=servers(s),shown=screen.name==='servers'?all.slice(screen.page*PAGE,(screen.page+1)*PAGE):all.filter(e=>e.name===screen.server);
    const queue=shown.filter(e=>{
      const old=known(s,e.name),id=`${revision}:${e.name}`;
      if(e.config.enabled===false||s.mcpChecks.has(id)||!refresh&&old?.status==='connected'&&now()-old.at<FRESH)return false;
      s.mcpChecks.add(id);return true;
    });
    let drawing=false;
    const redraw=()=>{
      if(drawing||!s.active||s.view!==view||s.busy)return;drawing=true;
      host.track(Promise.resolve(view.tail).catch(()=>{}).then(()=>{drawing=false;if(s.active&&s.view===view&&!s.busy&&/^server/.test(s.screen.name))return host.publish(s,{keep:true});}).catch(onError));
    };
    const worker=async()=>{for(let e;e=queue.shift();){try{await check(s,e,revision);}finally{s.mcpChecks.delete(`${revision}:${e.name}`);}redraw();}};
    host.track(Promise.all(Array.from({length:PARALLEL},worker)).catch(onError));
  }

  function drawList(s,screen,button,v){
    const {items,total}=v.paged(servers(s),PAGE),blocks=[p(['🔌 ',bold('MCP connections')])];
    if(!total)blocks.push(p('No MCP servers are configured.'));
    for(const e of items)blocks.push(p([inline(button(e.name,{go:{name:'server',server:e.name,back:screen}},'link')),`  ${status(s,e)}`]));
    blocks.push(pager({screen,total,size:PAGE},button),p(['To add a server: ',code('/mcp set NAME'),' followed by a code block with its settings.']));
    return tail(blocks,v,button,[]);
  }
  function drawCard(s,screen,button,v){
    const e=find(s,screen.server),c=known(s,e.name),state=status(s,e),login=LOGIN[c?.authStatus];
    const blocks=[p(['🔌 ',bold(e.name)]),table([['Server',new URL(e.config.url).origin],['Status',state],...(login?[['Login',login]]:[]),...(c?.status==='connected'?[['Tools',String(c.tools.length)]]:[])])];
    if(state==='authorization required')blocks.push(p(['To log in: ',code(`/mcp auth ${e.name}`)]));
    const to=(text,name)=>button(text,{go:{name,server:e.name,back:screen}});
    return tail(blocks,v,button,[[c?.tools.length?to('Tools','servertools'):off('Tools'),to('Settings','serversettings')],
      [button('Log out',{do:'mcp.logout'}),button('Delete',{do:'mcp.delete'},'danger')],
      [button('↩️',{go:screen.back},'success'),button('🔄',{do:'refresh'},'success')]]);
  }
  const page=(title,content)=>(s,screen,button,v)=>tail([p(['🔌 ',bold(`${title} · ${screen.server}`)]),{type:'pre',text:clip(content(s,screen)||'None',3500)}],v,button,[[button('↩️',{go:screen.back},'success')]]);
  const gone=(s,{server})=>find(s,server)?'':'This server no longer exists.';
  const act=(s,text,status,run,done)=>{const {screen}=s;return ask(s,{text,role:'admin',status,run:async()=>{await run(s.botId,screen.server,()=>allow(s,'admin'));s.mcp?.delete(screen.server);return done(screen);}});};
  return {
    screens:{
      servers:{role,draw:drawList,enter:load},server:{role,draw:drawCard,enter:load,gone},
      servertools:{role,gone,draw:page('Tools',(s,{server})=>known(s,server)?.tools.join('\n'))},
      serversettings:{role,gone,draw:page('Settings',(s,{server})=>JSON.stringify(redactMcpConfig(find(s,server).config),null,2))},
    },
    actions:{
      'mcp.logout':s=>act(s,`Log out of ${s.screen.server}? Its local login is removed. Access granted at the service itself may stay.`,'Logging out…',mcp.logout,()=>'Logged out. Active agents will reload after their current work.'),
      'mcp.delete':s=>act(s,`Delete the server ${s.screen.server}? Agents lose its tools and its local login is removed. Access granted at the service itself may stay.`,'Deleting…',mcp.remove,screen=>{if(s.screen===screen)s.screen=screen.back;return 'Server deleted.';}),
    },
  };
}
