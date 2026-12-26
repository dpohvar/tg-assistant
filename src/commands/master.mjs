import {expireGenerated} from '../files/generated-source.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {createTelegram} from '../telegram/api.mjs';
import {syntaxError} from './arguments.mjs';

// Registration of child bots. Callers check access and confirmations.
export function createMaster({db,config,onBotAdded=()=>{},onBotRemoved=async()=>{},rolesChanged=()=>{},probeToken=token=>createTelegram({getToken:()=>token}).call('registration','getMe')}){
  const secrets=path.join(config.dataDir,'secrets');
  const find=botId=>{const bot=db.getBot(botId);if(!bot)throw new Error('This bot is no longer registered.');return bot;};
  async function identify(token){
    if(!/^\d+:[\w-]+$/.test(token))throw syntaxError('This is not a bot token.');
    let me;
    try{me=await probeToken(token);}catch(error){throw syntaxError(error?.code==='telegram_transport_failed'?'Telegram did not answer. Try again.':'Telegram rejected this token.');}
    if(me.id===config.masterTelegramId)throw syntaxError('This is the token of the master bot.');
    return {...me,botId:'b'+me.id};
  }
  return {
    async add(token,ownerId){
      if(!Number.isSafeInteger(ownerId)||ownerId<=0)throw syntaxError('An owner ID is a positive number.');
      const me=await identify(token),{botId}=me;
      if(db.getBot(botId))throw syntaxError('This bot is already registered. To replace its token, use /bot token TOKEN.');
      fs.mkdirSync(secrets,{recursive:true,mode:0o700});
      const secretRef=path.join(secrets,botId+'.token');fs.writeFileSync(secretRef,token,{mode:0o600,flag:'wx'});
      try{
        fs.mkdirSync(path.join(config.botsDir,botId),{recursive:true});
        db.transaction(()=>{db.registerBot({botId,telegramId:me.id,username:me.username,ownerId,defaultModel:config.defaultModel});db.sql.prepare('UPDATE bots SET secretRef=? WHERE botId=?').run(secretRef,botId);});
      }catch(error){fs.rmSync(secretRef,{force:true});throw error;}
      onBotAdded(botId);return botId;
    },
    // Tokens are read from their files at every request, so polling picks up the new one.
    async replaceToken(token){
      const {botId}=await identify(token),bot=db.getBot(botId);
      if(!bot)throw syntaxError('This token belongs to a bot that is not registered. Use /bot add TOKEN [OWNER_ID].');
      const file=bot.secretRef??path.join(secrets,botId+'.token'),temporary=`${file}.${randomBytes(6).toString('hex')}.tmp`;
      fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
      try{fs.writeFileSync(temporary,token,{mode:0o600,flag:'wx'});fs.renameSync(temporary,file);}catch(error){fs.rmSync(temporary,{force:true});throw error;}
      if(!bot.secretRef)db.sql.prepare('UPDATE bots SET secretRef=? WHERE botId=?').run(file,botId);
      return botId;
    },
    setOwner(botId,userId){
      const {ownerId}=find(botId);if(userId===ownerId)return;
      db.transaction(()=>{db.setRole(botId,ownerId,'admin');db.sql.prepare('UPDATE bots SET ownerId=? WHERE botId=?').run(userId,botId);});
      rolesChanged(botId,[ownerId,userId]);
    },
    async remove(botId,{files=false}={}){
      const bot=find(botId);
      await onBotRemoved(botId);
      const gitSecret=db.sql.prepare('SELECT secretRef FROM git_settings WHERE botId=?').get(botId)?.secretRef;
      for(const image of db.sql.prepare('SELECT * FROM generated_images WHERE botId=?').all(botId)){expireGenerated(config,image.path,Date.now(),true);db.sql.prepare('DELETE FROM generated_images WHERE path=?').run(image.path);}
      db.sql.prepare('DELETE FROM bots WHERE botId=?').run(botId);
      db.sql.prepare('DELETE FROM controller_state WHERE key=?').run('wiki_updated:'+botId);
      if(gitSecret)fs.rmSync(gitSecret,{force:true});
      if(bot.secretRef)fs.rmSync(bot.secretRef,{force:true});
      fs.rmSync(path.join(config.dataDir,'rules',botId),{recursive:true,force:true});
      const directory=path.join(config.botsDir,botId);
      fs.rmSync(files?directory:path.join(directory,'.temp'),{recursive:true,force:true});
    },
  };
}

const press=button=>`Subcommands were replaced by buttons. Press “${button}”.`;
const UNDELETED='The command could not be deleted. Delete it yourself: it contains a token.';
const FORMER={list:'',info:'',owner:'',delete:press('Delete')};
const FORMER_PERIODS={hours:'24h',days:'30d',months:'12m',years:'all'};
export const masterSections=new Set(['bot','usage']);
// Also catches a token typed without its subcommand.
export const masterSecret=text=>/^\s*(?:add|token)(?:\s|$)/.test(text)||/\d+:[\w-]{20,}/.test(text);

export async function handleMaster({section,parts,m,db,master,panel,drop}){
  const lower=name=>name.replace(/^@/,'').toLowerCase();
  if(section==='usage'){
    if(!parts.length){if(m.reply_to_message)await panel.replyToMark(m);else await panel.open(m,{name:'usage'});return true;}
    const [name,former,...rest]=parts,period=former===undefined?undefined:FORMER_PERIODS[former];
    if(rest.length||former!==undefined&&!period||name==='all'&&former!==undefined)throw syntaxError('Use /usage [@BotName].');
    if(name==='all'){await panel.open(m,{name:'usage',period:'all'});return true;}
    const found=panel.usageBots().filter(b=>b.username.toLowerCase()===lower(name)),bot=found.find(b=>!b.removed)??(found.length===1?found[0]:null);
    if(!bot)throw syntaxError(found.length?'Several removed bots had this name. Choose one in /usage.':'Bot not found.');
    await panel.open(m,{name:'usagebot',id:bot.telegramId,...(period?{period}:{})});return true;
  }
  const [action,...rest]=parts;
  if(action==='add'||action==='token'){
    const add=action==='add';
    if(!rest.length||rest.length>(add?2:1))throw syntaxError(add?'Use /bot add TOKEN [OWNER_ID].':'Use /bot token TOKEN.');
    const deleted=await drop();
    try{
      const botId=add?await master.add(rest[0],rest[1]===undefined?m.from.id:Number(rest[1])):await master.replaceToken(rest[0]);
      await panel.open({...m,unquoted:true},{name:'bot',botId},[add?'Bot registered.':'Token replaced. The bot uses it within a minute.',...(deleted?[]:[UNDELETED])].join(' '));
    }catch(error){throw deleted?error:syntaxError(`${error.message} ${UNDELETED}`);}
    return true;
  }
  if(action===undefined||action==='list'){await panel.open(m,{name:'bots'});return true;}
  const former=Object.hasOwn(FORMER,action),set=action==='owner'&&rest[0]==='set',name=former?rest[set?1:0]:action;
  if(!name||!former&&rest.length)throw syntaxError('Use /bot [@BotName], /bot add TOKEN [OWNER_ID] or /bot token TOKEN.');
  const bot=db.sql.prepare('SELECT botId FROM bots WHERE lower(username)=?').get(lower(name));
  if(!bot)throw syntaxError('Bot not found.');
  await panel.open(m,{name:'bot',botId:bot.botId},set?press('Change owner'):former?FORMER[action]:'');return true;
}
