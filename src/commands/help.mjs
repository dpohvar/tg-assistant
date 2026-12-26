import {WIKI_URL,WIDGETS_DOC_URL} from '../documentation-links.mjs';
import {sectionsFor} from './registry.mjs';

function availableCommands({ master = false, role, group = false }) {
  if (master)
    return {
      usage: '/usage\n/usage @BotName',
      bot: "/bot\n/bot @BotName\n/bot add TOKEN [OWNER_ID]\n/bot token TOKEN",
    };
  const admin = ["admin", "owner"].includes(role);
  // Syntax varies by role here; which sections exist is decided by the registry.
  const result = {};
  result.say='/say MESSAGE';
  result.agent = '/agent';
  result.task = '/task\n/task TASK_ID';
  result.chat = '/chat';
  result.triggers = '/triggers';
  if (admin) {
    result.widget='/widget\n/widget WIDGET_ID';
    result.ws='/ws\n/ws CONNECTION_ID';
    result.agent += '\n/agent AGENT_ID';
    result.chat += '\n/chat CHAT_ID';
    result.mcp='/mcp\n/mcp NAME\n/mcp set NAME PRE_CONFIG\n/mcp auth NAME';
    result.vault='/vault\n/vault NAME\n/vault set NAME VALUE';
    result.user = '/user\n/user USER_ID';
    result.owner = '/owner';
    result.git='/git\n/git setup BRANCH [URL [TOKEN]]';
    result.temp='/temp';
    result.rules='/rules';
    result.file='/browse [PATH]';
  }
  const sections = sectionsFor({ role, group });
  return Object.fromEntries(Object.entries(result).filter(([name]) => sections.has(name)));
}

const descriptions = {
  say:'Send hidden correspondence to the enabled agent of this group, including without an application role. Uses the normal chat queue and shared context, without extra permissions or priority. Telegram must send the command as ephemeral.',
  widget:'Inspect and delete programmable Telegram widgets without invoking the model. Admin or owner only. Widgets belong to their creating agent, even when published in another permitted chat. Active and disabled registrations retain saved state and count toward the ten-widget limit.',
  usage: 'Inspect reported token usage and native image generation across child bots. Master bot only, for the service owner in private messages. Removed bots retain their statistics.',
  agent: 'Control conversational agents: inspect their state, start or stop them, reset context, inspect inter-agent messages and choose models. A local command needs user or higher in private chats, manager or higher in groups. Explicit targets and model commands need admin or owner.',
  task: 'Inspect scheduled actions, retry missed or failed actions, or delete schedules. Local operations need user or higher in private chats, manager or higher in groups. Operations on another chat need admin or owner. Ask the agent to create a task; these commands manage existing tasks.',
  chat: 'Inspect chats connected to this bot and their agent state, or make the bot leave a group/channel. Local information needs user or higher in private chats, manager or higher in groups. Explicit chat targets and lists need admin or owner.',
  triggers: 'Manage phrases that address the agent in this group. Requires manager or higher. Matching a phrase activates the agent and starts loud mode, just like an explicit mention. Telegram administrators do not automatically have application roles.',
  ws: 'Inspect and manage controller-owned WebSocket connections. Requires admin or owner. Closed connections retain their unread queue until deleted or expired.',
  mcp: 'Configure HTTP MCP servers whose tools are available to this bot’s agents, and authorize shared external accounts through OAuth. Requires admin or owner in a private chat. Stdio servers and WebSocket MCP are not supported.',
  vault: 'Manage this bot’s shared secret store. Requires admin or owner in a private chat. Agents may use secrets through vault_get; Telegram commands never return secret values.',
  user: 'Manage authorization for this bot. Requires admin or owner in a private chat. Roles inherit lower-level permissions:\nuser — use the bot in private messages and manage your own agent and tasks.\nmanager — all user rights, plus add the bot to groups/channels and manage group agents, tasks and triggers.\nadmin — administer the bot, except appointing admins or transferring ownership.\nowner — all rights, including appointing admins and transferring ownership.\nThese are application roles, separate from Telegram administrator rights and BotFather ownership.',
  owner: 'Inspect or transfer application ownership of this bot. Requires admin or owner in a private chat to inspect; only owner may transfer. Application ownership is separate from BotFather ownership.',
  rules: 'Read or replace the bot-wide AGENTS.md instructions. Requires admin or owner in private chats, groups or supergroups. Rules apply to every agent of this bot. Updates wait for active work and reset contexts; chat history, notes, files and scheduled tasks remain.',
  git: 'Configure optional Git synchronization of this bot’s directory, inspect changes and push commits. Requires admin or owner in a private chat. Ordinary agent synchronization does not fetch or pull.',
  file: 'Manage files in this bot’s directory. Requires admin or owner in private chats, groups or supergroups. Paths are relative to the bot root; traversal, symlinks and protected service directories are rejected. Temporary files are accessible but expire.',
  temp: 'Inspect or remove expired temporary files in this bot’s .temp directory. Requires admin or owner in a private chat. Expiry is based on file modification time, not last access.',
  bot: 'Manage registered child bots through the master bot, which has no conversational agent. Available only to the configured service owner in private messages. These commands do not operate on BotFather ownership.',
};

const details = {
  '/say MESSAGE':'Send free-form text and Telegram formatting to the current group agent. The controller prepares a private response that the agent may edit or delete; public output depends on your request. Does not enable an agent or start public listening. Private snapshots are retained for 30 days outside ordinary history. Direct messages are already private; /say is for groups.',
  '/usage': 'Compare bots over 24 hours, 7 or 30 days, 12 months or all time, in UTC. New in is input without cached tokens; bots without usage are only counted. Open a bot to see exact numbers and bars by hour, day, month or year. Set mark sends a message that remembers the current counters: press Update under it, or reply to it with /usage, to see the usage since then. The mark is kept in that message only and lives until you delete it.',
  '/usage @BotName': 'Open the usage of one bot with exact numbers and bars, including a bot that was removed from the service.',
  '/agent': 'Open an interactive panel for this chat’s agent: turn it on or off, cancel its work, clear its context and open its tasks. Admins also choose the model and effort, see context usage, compact it, read messages between agents and reach every other chat. Turning off and clearing ask for confirmation. In groups only you see the panel.',
  '/agent AGENT_ID': 'Open the same panel for the selected agent of this bot. Requires admin or owner for another chat.',
  '/task': 'Open an interactive list of this chat’s scheduled tasks. Open a task to read its instruction, retry a missed action or delete it. Deleting and mass actions ask for confirmation. Retrying may repeat effects completed before a failure.',
  '/task TASK_ID': 'Open one task. A task of another chat requires admin or owner.',
  '/chat': 'Open an interactive card of this chat: type, username, agent state, the rights of the bot and the number of triggers, with buttons to its agent, tasks and triggers. In a group, Leave makes the bot leave after a confirmation and deletes the chat’s history, context, notes, queue and tasks; shared files remain. Admins reach every connected chat and channel through All chats.',
  '/chat CHAT_ID': 'Open the same card for another connected chat. Requires admin or owner. IDs of other people’s private chats are never shown.',
  '/triggers': 'Open the trigger phrases of this group. Add asks for a reply with new phrases, one per line; delete phrases one by one or all at once. Up to 200 phrases, each 2-50 characters. Matching ignores case and requires no letter immediately on either side. Mentions and replies always work and do not depend on this list.',
  '/mcp auth NAME': 'Start OAuth login for a configured connection. One external account is shared by all agents of this bot for this connection. Open the supplied link, approve access, then copy the entire callback URL from the address bar even if the page fails to load. Send that URL as a reply to your own unedited /mcp auth NAME command within ten minutes. The callback is deleted where possible and never sent to the agent. A new login replaces the pending attempt; it does not remove an existing account until a successful login replaces it.',
  '/user': 'Open the list of authorized people with their roles. Open a person to change the role or delete the access after a confirmation. Add gives access to a new person: choose them with the Telegram picker or reply with a numeric user ID. Admins manage only users and managers; the owner also manages admins.',
  '/user USER_ID': 'Open the card of one person, authorized or not. Deleting removes the access and the private dialogue with its context, notes and tasks. The owner is changed only through /owner.',
  '/owner': 'Show the application owner of this bot. The owner also sees Transfer ownership: choose an already authorized person and confirm. The previous owner becomes admin, and only the new owner can give the ownership back. BotFather ownership is unchanged.',
  '/rules': 'Open the bot-wide AGENTS.md: size, date and the beginning of the text. Download sends the file. Replace asks for a reply with a UTF-8 document or text up to one message, shows the result and applies it after a confirmation. To use a wiki file, open it in /browse and press Use as rules; later file changes do not update the rules.',
  '/bot': 'Open the registered bots. Open a bot to see its owner, the state of its token, its chats and agents, to change the owner or to delete it. Deleting asks to keep or delete the files and then for the numeric bot ID.',
  '/bot @BotName': 'Open the card of one bot. Assigning an owner accepts a person who is not authorized in that bot yet; the previous owner becomes admin. BotFather ownership is unchanged.',
  '/bot add TOKEN [OWNER_ID]': 'Register a bot created in BotFather and start it. Without OWNER_ID you become its application owner. The message with the token is deleted; if Telegram refuses, the bot says so.',
  '/bot token TOKEN': 'Replace the token of a registered bot, for example after revoking the old one in BotFather. The bot is recognized by the token itself; its data and settings stay, and no restart is needed. The message with the token is deleted.',
  '/widget': 'Open the widgets of this chat’s agent. Open a widget to see its state, owner, publications with links where a link exists, and technical details; delete one widget or all widgets of the chat after a confirmation. Other chats lists the chats that have widgets. Saved state is lost on deletion, buttons stop working and Telegram messages stay.',
  '/widget WIDGET_ID': 'Open the card of one widget of this bot, whichever chat owns it. Saved state and secrets are not shown.',
  '/ws': 'Open the WebSocket connections of this chat’s agent. Open a connection to see its server, state, traffic and unread queue; close or delete it after a confirmation. Other chats lists the chats that have connections. A closed connection keeps unread messages and files for one hour and counts toward the ten-connection limit. Full addresses are not shown because they may contain secrets.',
  '/ws CONNECTION_ID': 'Open the card of one connection of this bot, whichever chat owns it. The ID is shown at the bottom of the card.',
  '/mcp': 'Open the configured HTTP MCP servers. States arrive one by one: connected, disabled, authorization required or unavailable. Checking needs no model turn and calls no application tool. Open a server to see its tools and its settings with hidden secret values, to log out or to delete it; both ask for confirmation. Settings belong to this bot, not to all bots on the server.',
  '/mcp NAME': 'Open the card of one server. Log out removes its local OAuth credentials; Delete also removes its settings. Access granted at the external service may stay, and static authorization headers are not affected by Log out.',
  '/mcp set NAME PRE_CONFIG': 'Save one HTTP MCP server from one Telegram pre block of JSON or native-style TOML. A new name is saved at once; an existing one asks for confirmation. Supply url (or serverUrl), optional http_headers and oauth settings. OAuth accepts client_id/clientId and client_secret/clientSecret; no stdio or vault references. Replacing an entry cancels pending login and removes its local OAuth credentials. The command message is deleted before the panel opens. Agents apply the settings after active work.',
  '/vault': 'Open the names of the saved secrets. Values are never shown. Open a secret to delete it after a confirmation. Deleting does not revoke the token at its external provider.',
  '/vault NAME': 'Open the card of one secret to delete it or to see the command that replaces its value.',
  '/vault set NAME VALUE': 'Save a secret used by this bot’s agents. A new name is saved at once; an existing one asks for confirmation. Put a value containing spaces in code or spoiler. The command message is deleted before the panel opens; if Telegram refuses, the bot says so and you should delete it yourself. Never paste a token into ordinary agent conversation.',
  '/git': 'Open the Git screen of /browse: branch, remote, whether a token is saved, changed files and unpushed commits. Sync asks for a commit message by reply, commits every change and pushes; with no changes it pushes ready commits at once. It never fetches or pulls, so push conflicts require manual resolution.',
  '/git setup BRANCH [URL [TOKEN]]': 'Connect or change the repository. The panel names what will be lost and waits for Confirm. Then the selected branch replaces all files of this bot, including ignored files, changes and unpushed commits; .temp stays, and the contexts of all agents are reset. An omitted URL or TOKEN keeps the saved one; the first setup needs a URL. A failed clone keeps the current files. The command message is deleted before the panel opens because it may contain a token.',
  '/temp': 'Open the .temp folder in /browse with its totals. Clean up old files deletes only files older than 24 hours by modification time and reports the count, size and failures. Fresh files stay.',
  '/browse [PATH]': 'Open an interactive file browser at a file or folder; without PATH, at the root. Upload, download, copy, cut, rename, delete, edit short text files and create new ones. Cut stores a path; Move here moves it into the opened folder. Rename also accepts a path from the root. Edit, Rename and New file ask for a reply. Deleting and overwriting files ask for confirmation; copied folders merge. In a private chat the root also shows Git. One panel per person and bot; it expires after one idle hour. No model turn or enabled agent is required.',
};

export function helpSections(options) {
  return Object.fromEntries(Object.entries(availableCommands(options)).map(([name, syntax])=>[name, {
    description:descriptions[name],
    commands:syntax.split('\n').map(s=>({syntax:s,description:details[s]})),
  }]));
}

export function resolveHelpSection(sections, name) {
  if(Object.hasOwn(sections,name))return name;
  return Object.entries(sections).find(([,section])=>section.commands.some(command=>/^\/([a-z_]+)(?:\s|$)/.exec(command.syntax)?.[1]===name))?.[0];
}

export function helpMessages(sections, section) {
  const chunks=[];
  let current={text:'',entities:[]};
  const add=(text,codeLength=0)=>{
    const separator=current.text?'\n\n':'';
    if(current.text.length+separator.length+text.length>4000){chunks.push(current);current={text:'',entities:[]};}
    const prefix=current.text?'\n\n':'';
    const offset=current.text.length+prefix.length;
    current.text+=prefix+text;
    if(codeLength)current.entities.push({type:'code',offset,length:codeLength});
  };
  if(section){
    const entry=sections[section];add(entry.description);
    for(const c of entry.commands)add(c.syntax+'\n'+c.description,c.syntax.length);
    if(section==='widget')add('React widget authoring guide: '+WIDGETS_DOC_URL);
  }else{
    add('Spaces and newlines separate arguments. Telegram code or spoiler formatting keeps a phrase with spaces as one argument. A pre block keeps multiline text together, only for /mcp set. Literal Markdown fences are not pre formatting. Other styling is rejected.\nUppercase names are placeholders; brackets mark optional arguments, not literal characters.');
    for(const [name,entry] of Object.entries(sections)){
      const command='/help '+name;add(command+'\n'+entry.description,command.length);
    }
    if(!Object.keys(sections).length)add('No command sections are available to you in this chat.');
    add('Full command and widget documentation: '+WIKI_URL);
  }
  if(current.text)chunks.push(current);
  return chunks;
}
