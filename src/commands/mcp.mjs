import {createMcpStore} from '../mcp/store.mjs';
import {syntaxError} from './arguments.mjs';

// Starts an OAuth login. Its answer is bound to this command, so it stays a command.
export async function handleMcpAuth({botId,name,db,mcpOAuth,message,send}){
  const store=createMcpStore(db);store.get(botId,name);
  const start=async()=>{
    if(!['admin','owner'].includes(db.role(botId,message.from.id)))throw syntaxError('Admin role required.');
    const entry=store.get(botId,name);if(!entry)throw syntaxError('MCP connection not found.');
    if(!mcpOAuth)throw syntaxError('OAuth runtime is not configured.');
    const result=await mcpOAuth.start({botId,name:entry.name,userId:message.from.id,chatId:message.chat.id,messageId:message.message_id},entry);
    try{await send({text:`Open this link and authorize the account:\n${result.url}\n${result.redirectUri?'\nRedirect URI (register this exact address if required):\n'+result.redirectUri+'\n':''}\nAfter authorization, copy the complete URL from the browser address bar, even if the page cannot load. Send it as a reply to your own /mcp auth ${entry.name} command within 10 minutes.`,entities:[],link_preview_options:{is_disabled:true}});}
    catch(error){await mcpOAuth.cancel(botId,entry.name);throw error;}
  };
  if(!mcpOAuth?.withConnection)return start();
  await mcpOAuth.cancel(botId,name);return mcpOAuth.withConnection(botId,name,start);
}
