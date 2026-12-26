import {createMcpStore} from './store.mjs';
import {syntaxError} from '../commands/arguments.mjs';

// Changes of configured MCP servers. Each one waits for the connection's lock and then
// runs `check` again, because the caller's role may have changed meanwhile.
export function createMcpActions({db,mcpOAuth,requestMcpRefresh}){
  const store=createMcpStore(db);
  async function locked(botId,name,check,fn){
    store.get(botId,name);
    const run=()=>{check();return fn();};
    if(!mcpOAuth?.withConnection)return run();
    await mcpOAuth.cancel(botId,name);return mcpOAuth.withConnection(botId,name,run);
  }
  function existing(botId,name){const entry=store.get(botId,name);if(!entry)throw syntaxError('MCP connection not found.');return entry;}
  return {
    store,
    set:(botId,name,config,check)=>locked(botId,name,check,async()=>{
      const old=store.get(botId,name);if(old&&mcpOAuth)await mcpOAuth.logout(botId,old,{refresh:false});
      store.set(botId,name,config);requestMcpRefresh?.(botId);
    }),
    remove:(botId,name,check)=>locked(botId,name,check,async()=>{
      const old=existing(botId,name);if(mcpOAuth)await mcpOAuth.logout(botId,old,{refresh:false});
      store.delete(botId,name);requestMcpRefresh?.(botId);
    }),
    logout:(botId,name,check)=>locked(botId,name,check,async()=>{
      const entry=existing(botId,name);if(!mcpOAuth)throw syntaxError('OAuth runtime is not configured.');await mcpOAuth.logout(botId,entry);
    }),
  };
}
