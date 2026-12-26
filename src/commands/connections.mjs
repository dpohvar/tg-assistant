import {createVault,validateSecret} from '../storage/vault.mjs';
import {parseMcpConfig} from '../mcp/config.mjs';
import {syntaxError} from './arguments.mjs';
import {handleMcpAuth} from './mcp.mjs';

const press=button=>`Subcommands were replaced by buttons. Press “${button}”.`;
const UNDELETED='The command could not be deleted. Delete it yourself: it contains a secret.';
const VAULT={list:'',delete:press('Delete')};
const MCP={list:'',show:press('Settings'),test:'',delete:press('Delete'),logout:press('Log out')};
export const connectionSections=new Set(['vault','mcp']);

// Secrets are typed only as commands. `drop` deletes such a command before the panel
// opens and tells whether Telegram agreed; the panel does not quote it.
export async function handleConnections({section,parsed,botId,m,group,requireAdmin,panels,mcp,mcpOAuth,db,send,drop}){
  if(botId==='master'||group||m.chat.type!=='private')throw syntaxError(section==='vault'?'Vault commands are available only in private chats with a child bot.':'MCP settings are available only in private chats with a child bot.');
  requireAdmin();
  const parts=parsed.map(a=>a.value),[action,name]=parts;
  const open=(message,options)=>panels.open(botId,message,{section,...options});
  // An occupied name waits for Confirm; the value stays only in this closure.
  async function save({exists,target,question,run,done}){
    const deleted=await drop(),warning=deleted?'':UNDELETED,message={...m,unquoted:true};
    if(exists)return open(message,{target,hint:warning,confirmation:{text:question,role:'admin',status:'Saving…',run:async()=>{await run();return done;}}});
    await run();return open(message,{target,hint:[done,warning].filter(Boolean).join(' ')});
  }
  if(section==='vault'){
    const vault=createVault(db);
    if(action==='set'){
      if(parts.length!==3)throw syntaxError('Use /vault set NAME VALUE. Put a value with spaces in a code or spoiler format.');
      const value=parts[2];validateSecret(name,value);
      await save({exists:vault.list(botId).includes(name),target:{secret:name},question:`Replace the value of ${name}? Agents get the new value from now on.`,run:()=>vault.set(botId,name,value),done:'Secret saved.'});return true;
    }
    const old=Object.hasOwn(VAULT,action??''),secret=old?name:action;
    if(parts.length>(old?2:1))throw syntaxError('Use /vault [NAME] or /vault set NAME VALUE.');
    if(secret!==undefined&&!vault.list(botId).includes(secret))throw syntaxError('Secret not found.');
    await open(m,{target:secret&&{secret},hint:old?VAULT[action]:''});return true;
  }
  if(action==='set'){
    if(parts.length!==3||parsed[2].type!=='pre')throw syntaxError('Use /mcp set NAME followed by one code block with JSON or TOML settings.');
    const config=parseMcpConfig(parts[2]),exists=Boolean(mcp.store.get(botId,name));
    await save({exists,target:{server:name},question:`Replace the settings of ${name}? Its current login is removed.`,run:()=>mcp.set(botId,name,config,requireAdmin),done:'Settings saved. Active agents will apply them after their current work.'});return true;
  }
  if(action==='auth'&&parts.length===2){await handleMcpAuth({botId,name,db,mcpOAuth,message:m,send});return true;}
  const old=Object.hasOwn(MCP,action??''),server=old?name:action;
  if(parts.length>(old?2:1)||action==='auth')throw syntaxError('Use /mcp [NAME], /mcp set NAME with a code block, or /mcp auth NAME.');
  if(server!==undefined&&!mcp.store.get(botId,server))throw syntaxError('MCP connection not found.');
  await open(m,{target:server&&{server},hint:old?MCP[action]:''});return true;
}
