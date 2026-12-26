import {normalizeTriggers} from '../telegram/triggers.mjs';
import {PAGE,bold,clip,code,inline,off,p,pager,table,tail} from './blocks.mjs';

const words=right=>right.replace(/^can_/,'').replaceAll('_',' ');
function membership(member){
  const status=member.status[0].toUpperCase()+member.status.slice(1);
  if(member.status!=='administrator')return status;
  const rights=Object.keys(member).filter(k=>/^can_/.test(k)&&member[k]===true&&!['can_manage_chat','can_be_edited'].includes(k)).map(words);
  return `${status}: ${rights.join(', ')||'no additional rights'}`;
}

// The chat card and the trigger phrases of a group.
export function createChatSection({db,telegram,onError,host,input,local,holds,label,name,quick,effect,ask,stopAgent}){
  const phrases=chat=>JSON.parse(chat?.triggers??'[]');
  const isGroup=chat=>['group','supergroup'].includes(chat.chatType);
  const role=(s,screen)=>local(s,screen.chatId);
  function current(s,chatId){const chat=db.getChat(s.botId,chatId);if(!chat)throw new Error('This chat is no longer connected.');return chat;}
  const save=(s,chatId,values)=>db.sql.prepare('UPDATE chats SET triggers=? WHERE botId=? AND chatId=?').run(JSON.stringify(values),s.botId,chatId);

  // Telegram knows the bot's rights and the current username; the card does not wait.
  function load(s){
    const {view,screen,botId}=s,{chatId}=screen;if(db.getChat(botId,chatId)?.chatType==='private')return;
    const get=(method,args)=>telegram.call(botId,method,{chat_id:chatId,...args}).then(value=>{if(!value?.id&&!value?.status)throw new Error('Telegram returned no chat details.');return value;}).catch(error=>{onError(error);return null;});
    host.track(Promise.all([get('getChat'),get('getChatMember',{user_id:db.getBot(botId).telegramId})]).then(([detail,member])=>{
      s.facts={chatId,detail,member};
      if(s.active&&s.view===view&&s.screen===screen&&!s.busy)return host.publish(s,{keep:true});
    }).catch(onError));
  }

  function drawChat(s,screen,button,v){
    const {chatId}=screen,chat=current(s,chatId),stored=JSON.parse(chat.json),facts=s.facts?.chatId===chatId?s.facts:null,agent=db.agent(s.botId,chatId);
    const detail={...stored,...facts?.detail},group=isGroup(chat),shown=chatId===s.home||chat.chatType!=='private';
    const rows=[['Type',chat.chatType+(detail.is_forum?' · forum':'')]];
    if(detail.username)rows.push(['Username','@'+detail.username]);
    if(chat.chatType!=='channel'||agent)rows.push(['Agent',agent&&chat.agentEnabled?'🟢 Enabled':agent?'⚪ Off':'⚪ Off · not created yet']);
    if(chat.chatType!=='private')rows.push(['Bot rights',!facts?'Loading…':facts.member?membership(facts.member):'Unavailable']);
    if(group)rows.push(['Triggers',String(phrases(chat).length)]);
    const blocks=[p(['💬 ',bold(name(chat))]),table(rows)];
    if(shown)blocks.push({type:'footer',text:['Chat ID: ',code(chatId)]});
    const to=(text,screenName,extra)=>button(text,{go:{name:screenName,chatId,...extra,back:screen}});
    return tail(blocks,v,button,[
      [...(chat.chatType!=='channel'||agent?[to('Agent','agent'),to('Tasks','tasks',{page:0})]:[]),...(group?[to('Triggers','triggers',{page:0})]:[]),
        ...(chat.chatType==='private'?[]:[button('Leave',{do:'chat.leave'},'danger')])],
      [...(screen.back?[button('↩️',{go:screen.back},'success')]:holds(s,'admin')?[button('💬 All chats',{go:{name:'chats',to:'chat',page:0,back:screen}})]:[]),button('🔄',{do:'refresh'},'success')],
    ]);
  }
  function drawTriggers(s,screen,button,v){
    const all=phrases(current(s,screen.chatId)),{items,total}=v.paged(all,PAGE);
    const blocks=[p(['🔔 ',bold(`Triggers · ${label(s,screen.chatId)}`)])];
    if(items.length)blocks.push({type:'table',is_bordered:true,cells:items.map(value=>[{text:value,align:'left',valign:'middle'},{text:inline(button('❌',{do:'triggers.delete',value})),align:'center',valign:'middle'}])});
    else blocks.push(p('No trigger phrases. The agent answers mentions and replies.'));
    blocks.push(pager({screen,total,size:PAGE},button));
    return tail(blocks,v,button,[[button('➕ Add',{do:'triggers.add'}),total?button('Delete all',{do:'triggers.clear'},'danger'):off('Delete all')]]);
  }

  return {
    screens:{chat:{role,draw:drawChat,enter:load},triggers:{role,draw:drawTriggers}},
    actions:{
      'chat.leave'(s){
        const {screen}=s,{chatId}=screen,title=clip(label(s,chatId),60);
        return ask(s,{text:`Leave ${chatId===s.home?'this chat':`“${title}”`}? Its history, context, notes, queue and tasks will be deleted. Files and the wiki stay.`,role:role(s,screen),status:'Leaving…',run:async()=>{
          current(s,chatId);await stopAgent(s.botId,chatId);
          // The bot can no longer edit messages of a chat that it has left.
          if(chatId===s.home){host.dispose(s);return;}
          if(s.screen===screen&&screen.back)s.screen=screen.back;return `Left “${title}”.`;
        }});
      },
      'triggers.add'(s,_entry,cb){
        const {screen}=s,{chatId}=screen;
        return effect(s,role(s,screen),'Preparing…',async()=>{
          await input.ask(s,cb,{text:'Reply to THIS message with trigger phrases, one per line. Each phrase has 2–50 characters.',run:({text})=>{
            const old=phrases(current(s,chatId)),added=text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
            if(!added.length)throw new Error('The answer has no phrases.');
            const values=normalizeTriggers([...old,...added]),fresh=values.length-old.length;save(s,chatId,values);
            return `Added: ${fresh}${fresh<added.length?`; already present: ${added.length-fresh}`:''}.`;
          }});
          return 'Reply to the request below with the phrases.';
        });
      },
      'triggers.delete'(s,{value}){
        const {screen}=s;
        return quick(s,role(s,screen),()=>{const old=phrases(current(s,screen.chatId));save(s,screen.chatId,old.filter(x=>x!==value));return `Deleted “${value}”.`;});
      },
      'triggers.clear'(s){
        const {screen}=s,count=phrases(current(s,screen.chatId)).length;
        return ask(s,{text:`Delete all ${count} trigger phrases? The agent will answer only mentions and replies.`,role:role(s,screen),status:'Deleting…',run:()=>{current(s,screen.chatId);save(s,screen.chatId,[]);return 'All phrases deleted.';}});
      },
    },
  };
}
