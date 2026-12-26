// The single description of controller commands. `private` and `group` hold the
// minimum role in that chat type, 'anyone' without a role, or null when absent.
// These values drive menus and help only; handlers enforce permissions themselves.
const define=(command,section,description,privateRole,groupRole)=>({command,section,description,private:privateRole,group:groupRole});
export const COMMANDS=[
  define('say','say','Send a hidden message to the chat agent',null,'anyone'),
  define('help',null,'Command help','user','anyone'),
  define('start',null,'Getting started','user',null),
  define('agent','agent','Manage agents','user','manager'),
  define('task','task','Manage scheduled tasks','user','manager'),
  define('chat','chat','Manage connected chats','user','manager'),
  define('triggers','triggers','Manage chat triggers',null,'manager'),
  define('user','user','Manage users','admin',null),
  define('owner','owner','Manage ownership','admin',null),
  define('rules','rules','Manage bot rules','admin','admin'),
  define('browse','file','Browse files interactively','admin','admin'),
  define('ls','file','List files','admin','admin'),
  define('cat','file','Read a text file','admin','admin'),
  define('download','file','Download a file','admin','admin'),
  define('upload','file','Upload a document','admin','admin'),
  define('edit','file','Write a text file','admin','admin'),
  define('mv','file','Move a file','admin','admin'),
  define('rm','file','Remove a file','admin','admin'),
  define('git','git','Manage Git','admin',null),
  define('temp','temp','Manage temporary files','admin',null),
  define('vault','vault','Manage secrets','admin',null),
  define('ws','ws','Manage WebSocket connections','admin','admin'),
  define('mcp','mcp','Manage MCP connections','admin',null),
  define('widget','widget','Manage widgets','admin','admin'),
];
const MASTER_COMMANDS=[
  {command:'help',section:null,description:'Command help'},
  {command:'bot',section:'bot',description:'Manage child bots'},
  {command:'usage',section:'usage',description:'Show usage statistics'},
];
const LEVELS={anyone:0,user:1,manager:2,admin:3,owner:4};

function available({master=false,role=null,group=false}){
  if(master)return MASTER_COMMANDS;
  const level=LEVELS[role]??0;
  return COMMANDS.filter(entry=>{const minimum=group?entry.group:entry.private;return minimum!==null&&level>=LEVELS[minimum];});
}
export const menuFor=options=>available(options).map(({command,description})=>({command,description,...(options.group&&!options.master?{is_ephemeral:true}:{})}));
export const sectionsFor=options=>new Set(available(options).map(entry=>entry.section).filter(Boolean));
