import {WIKI_URL,WIDGETS_DOC_URL} from '../documentation-links.mjs';
import {sectionsFor} from './registry.mjs';

function availableCommands({ master = false, role, group = false }) {
  if (master)
    return {
      usage: '/usage\n/usage all\n/usage @BOT\n/usage @BOT hours|days|months|years',
      bot: "/bot list [RANGE]\n/bot add TOKEN [OWNER_ID]\n/bot info @BotName\n/bot owner [set] @BotName [USER_ID]\n/bot delete @BotName",
    };
  const admin = ["admin", "owner"].includes(role);
  // Syntax varies by role here; which sections exist is decided by the registry.
  const result = {};
  result.say='/say MESSAGE';
  result.agent = '/agent';
  result.task = '/task\n/task TASK_ID';
  result.chat = "/chat info" + (group ? "\n/chat leave" : "");
  result.triggers = "/triggers\n/triggers set [TRIGGER …]";
  if (admin) {
    result.widget='/widget list [RANGE]\n/widget list [RANGE] agent AGENT_ID\n/widget list [RANGE] in CHAT_ID\n/widget list [RANGE] all\n/widget show WIDGET_ID\n/widget delete WIDGET_ID\n/widget delete *\n/widget delete * agent AGENT_ID\n/widget delete * in CHAT_ID';
    result.ws = "/ws list [AGENT_ID|in CHAT_ID]\n/ws close CONNECTION_ID\n/ws delete CONNECTION_ID";
    result.agent += '\n/agent AGENT_ID';
    result.chat +=
      "\n/chat list [RANGE]\n/chat info CHAT_ID\n/chat leave CHAT_ID";
    result.mcp="/mcp list\n/mcp show NAME\n/mcp set NAME PRE_CONFIG\n/mcp auth NAME\n/mcp logout NAME\n/mcp test NAME\n/mcp delete NAME";
    result.vault = "/vault list\n/vault set NAME TOKEN\n/vault delete NAME";
    result.user =
      "/user list [RANGE]\n/user set USER_ID [role]\n/user delete USER_ID";
    result.owner = "/owner" + (role === "owner" ? "\n/owner set USER_ID" : "");
    result.git =
      "/git setup [BRANCH [REMOTE_URL [TOKEN]]]\n/git changes\n/git sync MESSAGE";
    result.temp = "/temp status\n/temp cleanup";
    result.rules='/rules\n/rules set\n/rules set PRE_BLOCK\n/rules set PATH';
    result.file='/browse [DIR]\n/ls [PATH]\n/cat PATH\n/download PATH\n/upload PATH\n/edit PATH PRE_BLOCK\n/mv FROM TO\n/rm PATH';
  }
  const sections = sectionsFor({ role, group });
  return Object.fromEntries(Object.entries(result).filter(([name]) => sections.has(name)));
}

const descriptions = {
  say:'Send hidden correspondence to the enabled agent of this group, including without an application role. Uses the normal chat queue and shared context, without extra permissions or priority. Telegram must send the command as ephemeral.',
  widget:'Inspect and delete programmable Telegram widgets without invoking the model. Admin or owner only. Widgets belong to their creating agent, even when published in another permitted chat. Active and disabled registrations retain saved state and count toward the ten-widget limit.',
  usage: 'Inspect reported token usage and native image generation across child bots. Master bot only, for the service owner in private messages. UTC calendar buckets; removed bots retain their statistics. Reply /usage to an intact master usage report to compare lifetime counters.',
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
  '/widget list [RANGE]':'List the current chat agent\'s widgets, oldest first, with IDs, status, description, publication address and pending events. The selector refers to the owner, not the publication chat.',
  '/widget list [RANGE] agent AGENT_ID':'List widgets owned by the selected agent in this bot. Apply the owner filter before positional RANGE.',
  '/widget list [RANGE] in CHAT_ID':'List widgets owned by this chat\'s agent; their messages may be published elsewhere.',
  '/widget list [RANGE] all':'List all widgets of this bot, oldest first, with pagination. Does not expose other bots.',
  '/widget show WIDGET_ID':'Show metadata, handler, topic, status, disable reason and queue counters. Saved state and secrets are not included.',
  '/widget delete WIDGET_ID':'Remove one registration, state and queue. The Telegram message remains; callback buttons are disabled best effort. Notify the owner.',
  '/widget delete *':'Delete every widget owned by the current chat agent. Preserve their Telegram messages and report partial failures.',
  '/widget delete * agent AGENT_ID':'Delete all widgets owned by a selected agent of this bot. This is irreversible for saved state and queues.',
  '/widget delete * in CHAT_ID':'Delete widgets owned by the selected chat agent, including publications in other chats. There is no bot-wide delete-all form.',
  '/usage': 'Show lifetime totals for each child bot, sorted by input tokens. Includes removed bots. Reply with this command to an intact usage report from the master to compare counters since its Telegram send time; comparisons sort by input-token increase. Exact image bytes in reports enable comparison without saved snapshots.',
  '/usage all': 'Show lifetime usage summed across all child bots, including removed ones. No period option is accepted. Total from is the service collection start. Reply /usage to this report for the combined increase.',
  '/usage @BOT': 'Show lifetime input/output tokens, native image generation starts and generated file bytes for one bot. Total from is its collection start, not registration history before this feature. This bot is resolved by username; reports include the stable Telegram ID.',
  '/usage @BOT hours|days|months|years': 'Show lifetime totals and nonzero UTC calendar buckets, newest first: current hour plus 23 previous hours, current day plus 29 previous days, current month plus 11 previous months, or all recorded years. The open bucket is marked in progress. Truncation keeps complete blocks. This option requires one bot, not all.',
  '/agent': 'Open an interactive panel for this chat’s agent: turn it on or off, cancel its work, clear its context and open its tasks. Admins also choose the model and effort, see context usage, compact it, read messages between agents and reach every other chat. Turning off and clearing ask for confirmation. In groups only you see the panel.',
  '/agent AGENT_ID': 'Open the same panel for the selected agent of this bot. Requires admin or owner for another chat.',
  '/task': 'Open an interactive list of this chat’s scheduled tasks. Open a task to read its instruction, retry a missed action or delete it. Deleting and mass actions ask for confirmation. Retrying may repeat effects completed before a failure.',
  '/task TASK_ID': 'Open one task. A task of another chat requires admin or owner.',
  '/chat info': 'Show current chat identity, type/title, connection and available Telegram permissions, plus agent ID and state when present. /chat is an alias. This does not create or enable an agent.',
  '/chat list [RANGE]': 'List connected chats ordered by numeric chat ID. Use these IDs with explicit-target commands. Other private chat IDs are hidden, with agent identity used instead. RANGE defaults to 1-10. Requires admin or owner.',
  '/chat info CHAT_ID': 'Inspect another connected chat and its agent ID/state when present. Requires admin or owner. Private-chat identifiers follow privacy restrictions; this command does not read the chat’s history.',
  '/chat leave': 'Make the bot leave this non-private chat. Deletes its history, context, notes, queue, tasks and related state; shared wiki/Git files remain. Requires manager or higher. No confirmation is requested. In private chats turn the agent off in /agent.',
  '/chat leave CHAT_ID': 'Leave a selected connected non-private chat and delete its chat-specific data. Requires admin or owner. Shared bot files and Git remain. Adding the bot again creates a fresh chat record.',
  '/triggers': 'Show current group trigger phrases, one code-formatted phrase per line. Does not enable a disabled agent. Mentions and replies remain separate built-in triggers.',
  '/triggers set [TRIGGER …]': 'Replace the complete phrase list; no phrases clears it. Up to 200 phrases, each 2-50 characters with no newline. Put a spaced phrase in code or spoiler. Matching ignores case and requires no letter immediately on either side.',
  '/ws list [AGENT_ID|in CHAT_ID]': 'List the current or selected agent’s connections with ID, description/origin, opened time, sent/received bytes and unread queue count/bytes. URLs containing secrets are not shown. Closed records remain listed and count toward the ten-connection limit.',
  '/ws close CONNECTION_ID': 'Close the connection and notify its agent. The unread queue and binary files remain available. One hour after closure, the record, queue and connection’s binary directory are deleted. Move needed files elsewhere before expiry.',
  '/ws delete CONNECTION_ID': 'Close the connection, discard its unread queue and immediately delete its binary directory and record, freeing a connection slot. The agent is notified. Move needed binary files elsewhere before deletion.',
  '/mcp list': 'List configured HTTP MCP servers with current connection status: connected, disabled, authorization required, or unavailable. Enabled entries are checked without model turns or application tool calls. Connected does not guarantee permission for every tool. Credentials stay hidden. /mcp is an alias. Settings belong to this bot, not all bots on the server.',
  '/mcp show NAME': 'Show one server’s configuration with sensitive URL/header values hidden. Use this to check settings before replacing them.',
  '/mcp set NAME PRE_CONFIG': 'Create or replace one HTTP MCP server using one Telegram pre block of JSON or native-style TOML configuration. Supply url (or serverUrl), optional http_headers and oauth settings. OAuth accepts client_id/clientId and client_secret/clientSecret; no stdio or vault references. Replacing an entry cancels pending login and removes its local OAuth credentials. The command message is deleted where possible. Agent configuration refresh waits for active work.',
  '/mcp auth NAME': 'Start OAuth login for a configured connection. One external account is shared by all agents of this bot for this connection. Open the supplied link, approve access, then copy the entire callback URL from the address bar even if the page fails to load. Send that URL as a reply to your own unedited /mcp auth NAME command within ten minutes. The callback is deleted where possible and never sent to the agent. A new login replaces the pending attempt; it does not remove an existing account until a successful login replaces it.',
  '/mcp logout NAME': 'Cancel pending login and remove this connection’s locally stored OAuth credentials. Other bot connections remain authorized. Agents reload after their current work without losing context. This does not necessarily revoke access at the external service, and static authorization headers are not removed.',
  '/mcp test NAME': 'Test a configured server using the native Codex MCP connection. This checks connectivity/tool discovery without asking the model to execute a task. It does not make arbitrary tool calls.',
  '/mcp delete NAME': 'Cancel pending login, remove local OAuth credentials and delete this server’s configuration. Agents refresh their available MCP tools after active work finishes; conversation context is retained. This does not necessarily revoke the account grant at the external service.',
  '/vault list': 'List secret names only; /vault is an alias. Existing values cannot be read through a Telegram command.',
  '/vault set NAME TOKEN': 'Create or replace a secret used by this bot’s agents. Put tokens containing spaces in code or spoiler. Deletion of the command message is attempted even on failure; client copies cannot be erased. Never paste a token into ordinary agent conversation.',
  '/vault delete NAME': 'Delete the named secret. Future vault_get calls can no longer retrieve it. Does not revoke the token at its external provider.',
  '/user list [RANGE]': 'List authorized users as ID, username/name and role. Ordered owner, admin, manager, user, then numeric user ID. RANGE defaults to 1-10; use 5 or 11-20 for another slice.',
  '/user set USER_ID [role]': 'Authorize a numeric user ID or replace its role; omitted role means user. Allowed roles: user, manager, admin. Admin can manage only user/manager and cannot change itself or another admin. Only owner can assign admin. The owner cannot change its own role here.',
  '/user delete USER_ID': 'Remove authorization and stop/remove that user’s private dialogue and related data. Admin can remove only user/manager; owner can also remove admins. The owner cannot be removed here. Ownership transfer uses /owner set.',
  '/owner': 'Show this bot’s application owner ID and known name/username. Ownership grants every application permission; it does not imply ownership in BotFather.',
  '/owner set USER_ID': 'Transfer ownership to an already authorized user. Only the current owner can do this. The previous owner becomes admin; transfer to self changes nothing. No confirmation is requested. BotFather ownership is unchanged.',
  '/rules': 'Send the current bot-wide AGENTS.md as a document. These are behavior instructions for all agents, separate from chat notes and shared wiki files.',
  '/rules set': 'Replace rules from a document in private or a group. Reply with this command to your own unedited document, or attach it to the bot invitation. An invitation lasts one hour, is lost on restart and closes after success; transfer failures allow retry. Legacy ordinary replies to your own command still work. Foreign/edited targets are rejected.',
  '/rules set PRE_BLOCK': 'Replace rules with exactly one nonempty Telegram pre block, preserving spaces and newlines. A quoted attachment is ignored, including its ownership/edit status. A later document reply to this form is not a rules upload.',
  '/rules set PATH': 'Replace rules with the current UTF-8 contents of a Markdown file in this bot’s shared wiki. PATH is relative to the bot directory; format a path with spaces as inline code. Later file changes do not update the rules automatically.',
  '/git setup [BRANCH [REMOTE_URL [TOKEN]]]': 'With no arguments, show branch, HTTPS remote and token presence, never token value. With BRANCH, clone the selected remote branch and replace local wiki/Git, discarding changes, ignored files and unpushed commits; .temp remains. Omitted remote/token reuse stored values; first setup needs a remote. Clone failure preserves current files. Token-bearing commands are deleted where possible.',
  '/git setup': 'Show the current branch, HTTPS remote and whether a token is configured, never the token value. Does not synchronize, replace files or change Git settings.',
  '/git setup BRANCH [REMOTE_URL [TOKEN]]': 'Clone the selected remote branch and replace local wiki/Git, discarding changes, ignored files and unpushed commits; .temp remains. Omitted remote/token reuse stored values; first setup needs a remote. Clone failure preserves current files. Token-bearing commands are deleted where possible.',
  '/git changes': 'Show staged, unstaged and untracked files plus commits not yet pushed to the configured remote branch. Does not fetch. Returns an error if Git is not configured.',
  '/git sync MESSAGE': 'Stage all changes including deletions, commit if needed, then push. Supply ordinary words or one multiline pre block as the commit message. Push still runs if no commit is needed. Does not fetch/pull; push conflicts require manual resolution.',
  '/browse [DIR]': 'Open an interactive rich file browser; missing directories open the root. One session per user/bot replaces its previous message and retains clipboard/cache for one idle hour. Inspect file size, modification time, text up to 2048 bytes/50 lines and image previews. Upload targets the selected file or folder. Download embeds a fresh file or ZIP. Delete and overwrites require confirmation; directory copies merge. Copy stores a path; Paste reads current contents. No model turn or enabled agent is required. Group responses retain command visibility.',
  '/ls [PATH]': 'List a directory’s entries. Without PATH, list the bot root. Use code or spoiler for a path containing spaces. Service directories may appear but protected paths cannot be manipulated.',
  '/cat PATH': 'Send the UTF-8 file contents as a pre block with its name. Content is truncated after 3,000 characters; use /download for the complete file.',
  '/download PATH': 'Send an existing local file as a Telegram document. This command differs from the agent’s download tool, which retrieves Telegram files.',
  '/upload PATH': 'Save a document at PATH in private or a group. Reply with this command to your own unedited document, or attach it to the bot invitation. Invitations last one hour, are lost on restart and close after success; failed transfers allow retry. Ordinary replies to your own unedited command remain supported. Paths with spaces need code/spoiler formatting.',
  '/edit PATH PRE_BLOCK': 'Write exactly the pre-block contents to PATH, replacing an existing file. The path is one argument; code/spoiler preserves spaces. Supply actual Telegram pre formatting rather than literal Markdown fence characters.',
  '/mv FROM TO': 'Move a file or directory from FROM to TO inside the bot directory. Each path is one argument; use code/spoiler for spaces. Protected paths and symlinks are rejected.',
  '/rm PATH': 'Delete a file or entire directory recursively, without confirmation. This is permanent local deletion; Git recovery is possible only for previously committed content. Protected service paths are rejected.',
  '/temp status': 'Show temporary file totals and bytes, including expired totals. /temp is an alias. Files become eligible for cleanup after 24 hours based on mtime.',
  '/temp cleanup': 'Delete only expired .temp files and report removed file/byte counts and failures. Fresh files remain. If deletion fails, remove reported files manually or correct server filesystem permissions.',
  '/bot list [RANGE]': 'List registered child bots ordered by numeric Telegram bot ID. RANGE defaults to 1-10; /bot is an alias. Entries show username, bot ID and application owner ID.',
  '/bot add TOKEN [OWNER_ID]': 'Register an independent Telegram bot created through BotFather. The controller validates getMe, saves the token and starts its poller. Without OWNER_ID the command sender becomes application owner. Duplicate registrations and the master itself are rejected. The token-bearing message is deleted where possible.',
  '/bot info @BotName': 'Show the registered child’s identity, numeric bot ID, application owner and chat/agent counts. Token values are never returned.',
  '/bot owner @BotName': 'Show the child’s current application owner. This does not query or change BotFather ownership.',
  '/bot owner set @BotName USER_ID': 'Assign an application owner, including a user not previously authorized for that child. The previous owner becomes admin. Other bot data remains; BotFather ownership is unchanged.',
  '/bot delete @BotName': 'Show the bot’s identity and exact full deletion commands. This short form does not delete anything. Repeat its numeric Telegram BOT_ID to perform deletion.',
  '/bot delete @BotName BOT_ID': 'Unregister the child and remove controller data, credentials, rules, histories, contexts, notes, schedules and temporary files. Permanent wiki/Git files remain. Does not delete the Telegram bot through BotFather.',
  '/bot delete @BotName BOT_ID all': 'Unregister the child and delete all its local data, including the entire wiki/Git directory. The numeric BOT_ID must match. No additional confirmation is requested; BotFather registration remains.',
};

// Expand forms with different effects instead of making users decode alternatives.
const expansions = {
  '/bot owner [set] @BotName [USER_ID]': ['/bot owner @BotName','/bot owner set @BotName USER_ID'],
  '/bot delete @BotName [BOT_ID [all]]': ['/bot delete @BotName','/bot delete @BotName BOT_ID','/bot delete @BotName BOT_ID all'],
  '/git setup [BRANCH [REMOTE_URL [TOKEN]]]': ['/git setup','/git setup BRANCH [REMOTE_URL [TOKEN]]'],
};

export function helpSections(options) {
  return Object.fromEntries(Object.entries(availableCommands(options)).map(([name, syntax])=>[name, {
    description:descriptions[name],
    commands:syntax.split('\n').flatMap(s=>expansions[s]??[s]).map(s=>({syntax:s,description:details[s]})),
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
    add('Spaces and newlines separate arguments. Telegram code or spoiler formatting keeps a phrase with spaces as one argument. A pre block keeps multiline text together, only where supported: /edit, /git sync, /rules set and /mcp set. Literal Markdown fences are not pre formatting. Other styling is rejected.\nUppercase names are placeholders; brackets mark optional arguments, not literal characters. RANGE is a position (5) or inclusive range (11-20); default: 1-10.');
    for(const [name,entry] of Object.entries(sections)){
      const command='/help '+name;add(command+'\n'+entry.description,command.length);
    }
    if(!Object.keys(sections).length)add('No command sections are available to you in this chat.');
    add('Full command and widget documentation: '+WIKI_URL);
  }
  if(current.text)chunks.push(current);
  return chunks;
}
