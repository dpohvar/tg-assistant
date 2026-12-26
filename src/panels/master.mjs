import {createUsageStore} from '../storage/usage.mjs';
import {createMarks} from '../usage/mark.mjs';
import {createPanelHost} from './host.mjs';
import {createInputRequests} from './input.mjs';
import {FIRST_PERIOD,createUsageSection} from './usage.mjs';
import {PAGE,bold,clip,code,inline,p,pager,table,tail} from './blocks.mjs';

const PROBE_TIMEOUT=10000,LIST={name:'bots',page:0};
const count=(n,one)=>`${n} ${one}${n===1?'':'s'}`;

// The panel of the master bot: registered bots and their usage. Only the service owner
// opens it, in a private chat; the right is checked again at every press.
export function createMasterPanel({db,telegram,config,master,now=Date.now,onError=()=>{}}){
  const sql=db.sql,store=createUsageStore(db),marks=createMarks({db,telegram,config,now});
  const errorText=(_s,error)=>clip(error?.message??'Operation failed.',300);
  const host=createPanelHost({db,telegram,now,onError,prefix:'mp',name:'Panel',again:'Send the command again.',selfId:()=>config.masterTelegramId,draw,act,errorText,onDispose:s=>input.cancel(s),
    authorize:s=>{if(s.botId!=='master'||s.userId!==config.serviceOwnerId)throw new Error('Access denied.');}});
  const input=createInputRequests({telegram,host,now});
  const usage=createUsageSection({store,now});
  const screens={bots:drawBots,bot:drawBot,delete:drawDelete,...usage};

  function person(botId,userId,picked){
    const chat=db.getChat(botId,userId),profile=chat?JSON.parse(chat.json):{},saved=picked??sql.prepare('SELECT name,username FROM roles WHERE botId=? AND userId=?').get(botId,userId);
    const name=chat?.name||saved?.name,username=profile.username??saved?.username;
    return clip([name,username&&'@'+username].filter(Boolean).join(' · ')||String(userId),60);
  }
  const owner=(s,bot)=>bot.ownerId===s.userId?'you':person(bot.botId,bot.ownerId);
  function drawBots(s,screen,button,v){
    const {items,total}=v.paged(sql.prepare('SELECT *,(SELECT COUNT(*) FROM chats WHERE chats.botId=bots.botId) AS chats FROM bots ORDER BY lower(username),telegramId').all(),PAGE);
    const blocks=[p(['🤖 ',bold('Bots')])];if(!total)blocks.push(p('No bots are registered.'));
    for(const b of items)blocks.push(p([inline(button('@'+b.username,{go:{name:'bot',botId:b.botId,back:screen}},'link')),`  owner ${owner(s,b)} · ${count(b.chats,'chat')}`]));
    blocks.push(pager({screen,total,size:PAGE},button));
    if(s.help)blocks.push(p(['Create a bot in @BotFather and send: ',code('/bot add TOKEN [OWNER_ID]'),'. Without OWNER_ID you become its owner. The message with the token is deleted.']));
    return tail(blocks,v,button,[[button('➕ Add',{do:'add'}),button('📊 Usage',{go:{name:'usage',period:FIRST_PERIOD,page:0,back:screen}})]]);
  }
  function drawBot(s,screen,button,v){
    const bot=db.getBot(screen.botId),token=s.token?.botId===bot.botId?s.token:{};
    const agents=sql.prepare('SELECT COUNT(*) AS n,COALESCE(SUM(agentEnabled),0) AS enabled FROM chats JOIN agents USING(botId,chatId) WHERE botId=?').get(bot.botId);
    const blocks=[p(['🤖 ',bold('@'+bot.username),...(token.name?[` · ${clip(token.name,64)}`]:[])]),table([
      ['Owner',[...(owner(s,bot)===String(bot.ownerId)?[]:[owner(s,bot),' · ']),code(bot.ownerId)]],['Token',token.text??'checking…'],
      ['Chats',String(sql.prepare('SELECT COUNT(*) AS n FROM chats WHERE botId=?').get(bot.botId).n)],['Agents',`${agents.enabled} on, ${agents.n-agents.enabled} off`],
    ])];
    if(token.bad)blocks.push(p(['To replace the token: ',code('/bot token TOKEN')]));
    blocks.push({type:'footer',text:['Bot ID: ',code(bot.telegramId)]});
    return tail(blocks,v,button,[
      [button('📊 Usage',{go:{name:'usagebot',id:bot.telegramId,period:FIRST_PERIOD,back:screen}}),button('👤 Change owner',{do:'owner'}),button('🗑 Delete',{go:{name:'delete',botId:bot.botId,back:screen}},'danger')],
      [button('↩️',{go:screen.back},'success'),button('🔄',{do:'refresh'},'success')]]);
  }
  function drawDelete(s,screen,button,v){
    const bot=db.getBot(screen.botId);
    return tail([p(['🗑 ',bold(`Delete @${bot.username}`)]),p(`Owner: ${owner(s,bot)}. Its chat history, agent contexts, notes, tasks, rules, roles, secrets and MCP settings cannot be restored without a server backup. Credentials and temporary files are removed too. Usage statistics stay, and so does the bot in @BotFather.`),
      p('Keep files leaves its wiki and Git files on the server. Delete everything removes them as well.')],v,button,
      [[button('Keep files',{do:'delete',files:false},'danger'),button('Delete everything',{do:'delete',files:true},'danger')],[button('↩️',{go:screen.back},'success')]]);
  }
  function draw(s,button){
    // A bot can be removed while its screen is open.
    while(['bot','delete'].includes(s.screen.name)&&!db.getBot(s.screen.botId)){s.screen=s.screen.back;s.confirmation=null;s.status||='This bot is no longer registered.';}
    const {screen}=s,paged=(all,size)=>{screen.page=Math.min(screen.page,Math.max(0,Math.ceil(all.length/size)-1));return {total:all.length,items:all.slice(screen.page*size,(screen.page+1)*size)};};
    return {rich:screens[screen.name](s,screen,button,{confirmation:s.confirmation,status:s.status,paged})};
  }
  // The card opens at once; the token state arrives when Telegram answers.
  function enter(s){
    const {screen,view}=s;if(screen.name!=='bot')return;
    const {botId}=screen,set=value=>{s.token={botId,...value};if(s.active&&s.view===view&&s.screen===screen&&!s.busy)return host.publish(s,{keep:true});};
    host.track(Promise.resolve().then(()=>telegram.call(botId,'getMe',{},{signal:AbortSignal.timeout(PROBE_TIMEOUT)})).then(me=>set({text:'works',name:me.first_name}),
      error=>set({bad:true,text:error?.code==='telegram_api_error'?'rejected by Telegram':'not checked'})).catch(onError));
  }
  async function act(s,entry,cb){
    const {screen}=s;
    if(entry.go){s.screen=entry.go;s.status='';s.confirmation=null;s.help=false;input.cancel(s);await host.publish(s);enter(s);return;}
    if(entry.do==='confirm'){const c=s.confirmation;s.confirmation=null;if(!c)throw new Error('Confirmation expired.');return host.operation(s,c.status,async()=>c.run());}
    s.confirmation=null;s.status='';
    if(entry.do==='cancel')return host.publish(s);
    if(entry.do==='refresh'){await host.publish(s);enter(s);return;}
    if(entry.do==='add'){s.help=!s.help;return host.publish(s);}
    if(entry.do==='mark')return host.operation(s,'Setting the mark…',async()=>{await marks.send(s.userId);return 'Mark set below. It lives as long as its message.';});
    if(entry.do==='owner')return host.operation(s,'Preparing…',async()=>{
      await input.ask(s,cb,{picker:true,text:'Press “Choose a person” below, or reply to THIS message with a numeric user ID.',run:({user,text})=>{
        const bot=db.getBot(screen.botId),userId=user?.id??(/^\s*\d+\s*$/.test(text)?Number(text):NaN);
        if(!Number.isSafeInteger(userId)||userId<=0)throw new Error('A user ID is a positive number.');
        if(sql.prepare('SELECT 1 FROM bots WHERE telegramId=?').get(userId)||userId===config.masterTelegramId)throw new Error('This is the ID of a bot.');
        if(userId===bot.ownerId)return 'This person is already the owner.';
        const name=person(bot.botId,userId,user);
        s.confirmation={text:`Make ${name}${name===String(userId)?'':` (${userId})`} the owner of @${bot.username}? The current owner becomes an admin.`,status:'Changing the owner…',run:()=>{master.setOwner(bot.botId,userId);return 'Owner changed.';}};
      }});
      return 'Choose a person or reply with an ID below.';
    });
    if(entry.do==='delete'){
      const {files}=entry,{username,telegramId}=db.getBot(screen.botId);
      return host.operation(s,'Preparing…',async()=>{
        await input.ask(s,cb,{status:'Deleting…',text:`Reply to THIS message with the numeric ID of @${username} (${telegramId}) to delete ${files?'the bot and all its files':'the bot and keep its files'}. This cannot be undone.`,run:async({text})=>{
          if(text.trim()!==String(telegramId))throw new Error('This is not the ID of the bot. Nothing was deleted.');
          await master.remove(screen.botId,{files});
          s.screen={...LIST};return `@${username} deleted${files?' with its files':'; its files stay'}.`;
        }});
        return 'Reply with the bot ID below.';
      });
    }
  }
  return {
    usageBots:()=>store.list(),
    // `screen` is {name:'bots'}, {name:'bot',botId}, {name:'usage',period?} or {name:'usagebot',id,period?}.
    open(message,screen,hint=''){
      const period=screen.period??FIRST_PERIOD;
      const first={bots:LIST,bot:{...screen,back:{...LIST}},usage:{name:'usage',period,page:0},usagebot:{...screen,period,back:{name:'usage',period,page:0}}}[screen.name];
      return host.open('master',message,()=>({}),s=>()=>{input.cancel(s);Object.assign(s,{screen:{...first},status:hint,confirmation:null,help:false,token:null});})
        .then(()=>{const s=host.get('master',message.from.id);if(s?.active)enter(s);});
    },
    replyToMark:message=>host.track(marks.reply(message.reply_to_message,message.chat.id)),
    receive:message=>input.receive('master',message),
    async callback(cb){if(marks.owns(cb.data)){await host.track(marks.callback(cb));return true;}return host.callback('master',cb);},
    close:()=>host.close(),idle:host.idle,
  };
}
