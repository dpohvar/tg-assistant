# Child bot commands

[Wiki home](index.md) · [Master bot](master-bot.md) · [Operations](operations.md)

These commands control the child bot receiving the message. Roles belong to that bot and inherit permissions: `user` → `manager` → `admin` → `owner`. Telegram chat administrators do not automatically receive application roles. Unauthorized private messages are ignored. Channels do not execute these commands. For chat routing and supported chat types, see [Channels and discussions](channels-and-discussions.md).

In the tables, **local** means `user` or higher in a private chat and `manager` or higher in a group/supergroup. **Admin** means `admin` or `owner`. Explicit targets require Admin even when they identify the current chat. Commands cannot select another bot's data.

## Syntax, formatting and help

Optional arguments appear in brackets; uppercase names are placeholders. Commands may use the Telegram suffix `/command@BotName`; any currently active username of this bot is accepted, including additional usernames. The controller checks Telegram's current bot profile for addressed commands; a suffix naming another bot or a removed username is ignored. Ordinary whitespace, including newlines, separates arguments. Telegram inline `code` and `spoiler` entities preserve their contents as one argument; a `pre` entity preserves a multiline argument. Entity boundaries also separate arguments. Quotes alone do not group words. Other styling, overlapping entities, and formatting over the command name are rejected. Pre blocks are accepted only for the JSON or TOML argument of `/mcp set`. Send actual Telegram formatted entities: literal Markdown fence characters alone do not create a pre block.

`RANGE` is a positive one-based position `N` or inclusive `FROM-TO`, for example `11-20`. The default is positions 1–10. Filters apply before pagination. Lists show `FROM-TO / TOTAL` or an empty-result message. Long formatted output may be truncated; it is not automatically attached as a file. Controller replies, prompts, statuses and errors are in English; user-supplied names and content retain their original language. Responses and errors reply to the command. Syntax errors offer the relevant help section where recognized. Commands are handled by the controller without a model turn; command text is not ordinary agent history.

| Command | Result |
|---|---|
| `/help` | Argument-formatting guide and an index of available sections with descriptions |
| `/start [inline]` | Private chat with a child bot: explain how to enable the agent and start a new inline query; does not create or enable an agent |
| `/help SECTION` or `/help COMMAND` | One available section, addressed by its name or by a command it contains; for example `/help ls`, `/help mv` and `/help edit` all show `/help file` |
| `/say MESSAGE` | Hidden free-form message to this enabled group agent, available to group participants without an application role. See [hidden correspondence](ephemeral.md) and `/help say`. |

Help is in English and follows role and chat restrictions; an unavailable or unknown section/command is an error. Command-name aliases resolve only within available sections and do not add duplicate entries to the section index. Existing section names take precedence. `/help SECTION` explains each available command's effects, targets, defaults, permissions and retained/deleted data. Command syntax uses code entities. Long help is sent as multiple replies, split between entries without truncation. `/help user` also explains all four roles and their inherited permissions, distinct from Telegram administrator rights. Master help is documented on [Master bot](master-bot.md).

## Command menus

Telegram shows each person the commands their application role allows in that chat type:

| Role | Private chat | Group or supergroup |
|---|---|---|
| None | No list | `/say`, `/help` |
| `user` | `/help`, `/start`, `/agent`, `/task`, `/chat` | `/say`, `/help` |
| `manager` | Same as `user` | Also `/agent`, `/task`, `/chat`, `/triggers` |
| `admin`, `owner` | Also `/user`, `/owner`, `/rules`, `/browse`, `/git`, `/temp`, `/vault`, `/ws`, `/mcp`, `/widget` | As `manager`, plus `/rules`, `/browse`, `/ws`, `/widget` |

The menu is only a hint: every command still checks permissions, and commands typed by hand work even when they are not listed. Telegram administrator rights do not affect the menu.

Group lists for `manager` and higher are published for every connected group at startup, after a role change, and when the bot is added to a group. If Telegram refuses a list because the person is not in the group, it is published after their first message there; messages sent on behalf of a chat do not count.

Only listed commands are sent as ephemeral. A manager whose list has not been published yet, or whose Telegram client has not refreshed it, can therefore send an ordinary command, and the reply is visible to the whole group. This is most likely right after an upgrade, a promotion or joining a group; check that the command menu is up to date before requesting files or rules there.

The controller owns these lists. It replaces or removes lists set through BotFather and removes older chat-specific lists, including their English and Russian variants. Lists set elsewhere for other languages are not detected. Synchronization runs in the background, and Telegram clients may show a change with a delay. See [operations](operations.md#command-menu-synchronization) for failures and diagnostics.

## Ephemeral group commands

Commands published for groups carry Telegram's `is_ephemeral` flag. An ephemeral command and its controller replies are visible only to the invoking user and bot. Client command lists can refresh with a delay; early attempts may still arrive as ordinary messages. Explicit `/command@BotName` addressing worked before short commands refreshed in the Desktop probe. Unregistered commands do not automatically become ephemeral. See [command menus](#command-menus) for which commands each person is shown.

Fast commands send their result directly. After five seconds without a response, a delayed command displays `Processing…` and edits that message on completion. Commands that open a panel never schedule processing; attachment invitations are fresh messages and are never edited. Non-administrator bots have a 15-second native window for a new reply, so delayed completion uses an existing private acknowledgement. Already-expired private commands are acknowledged without executing their operation. A failed private response is logged and acknowledged without replaying the command or falling back to a public group reply. Shutdown and bot removal cancel pending response sessions. Ordinary incoming commands keep their ordinary response route.

In addition to controller commands and upload invitations, `/say` delivers hidden correspondence to the enabled group agent, including for participants without an application role. It uses free-form text/formatting instead of the administrative argument grammar and exposes a prepared private response for agent editing/deletion. It grants no extra priority or permissions and does not open public listening. Other unmatched ephemeral messages, edits and callbacks remain excluded from ordinary history and agent delivery. Controller-owned callbacks of `/browse` and the [panels](#panel-lifetime-and-former-subcommands), their answers and upload invitations are supported separately. React widgets can mount recipient-only views from an ordinary group callback; the agent `send` tool does not offer arbitrary private interactive messages. See [hidden correspondence](ephemeral.md), [widgets](widgets.md) and [verification](dev/ephemeral-command-verification.md).

## Agent panel

| Command | Access | Result |
|---|---|---|
| `/agent` | Local | Open the panel for the current chat's agent |
| `/agent AGENT_ID` | Admin, unless the agent belongs to the current chat | Open the panel for the selected agent |

The command opens one interactive message. Its buttons replace the former subcommands. In a group that supports [ephemeral commands](#ephemeral-group-commands), only the caller sees the panel. If Telegram delivers the command as an ordinary group message, the panel is an ordinary message too: everyone can read it, but only the caller can press its buttons.

The card is a table with buttons inside its cells:

| Row | Content | Access |
|---|---|---|
| Status | Enabled/off, execution state, **Turn on** / **Turn off**, and **Resume** while the agent is paused after cancellation | Local |
| Queue | Waiting chat items out of ten | Local |
| Model | One button for each model; `✓` marks the current one and **More…** adds the catalog's hidden models | Admin |
| Effort | Efforts supported by the current model | Admin |
| Context | Last known usage and **Compact** for Admin; **Clear** for everyone with access | Local |

Below the table are **Cancel work**, **Tasks**, **Messages** (Admin), **💬 All chats** (Admin) and 🔄, which refreshes the card. The card does not refresh itself while the agent works.

- **Turn on** enables the agent and creates it if necessary. New groups and supergroups are passive; their received history is stored while the agent is disabled. An authorized first private conversation may enable its agent automatically. After an explicit **Turn off**, the agent stays disabled until **Turn on**.
- **Turn off** disables triggers and loud mode, drops the waiting queue, and waits for active work, including subagents, before removing the context. Scheduled items removed from the queue are recorded as missed with `agent_disabled`. Agent identity, model, notes, history, tasks, and shared wiki/Git remain. An agent cannot be turned on until it has stopped.
- **Clear** waits for active work, then resets context and instructions. It retains the queue and does not change the enabled state.
- **Cancel work** and **Compact** report progress in a separate message, which survives closing the panel. See [agent control](agent-control.md).

**Turn off**, **Clear**, deletion and every mass action ask for confirmation. See [Agents](agents.md), [Message events](message-events.md), and [Scheduler](scheduler.md).

### All chats

**💬 All chats** lists connected chats by name: 🟢 enabled with its model, ⚪ disabled, ➖ without an agent. Open a chat to get the same card for it. Numeric IDs of other private chats are not shown. Channels appear only if they have an agent. **Stop all** and **Clear all** affect the agents that existed when the confirmation was shown. **Model for all** changes all existing agents, including disabled ones. **Default model** changes only the setting for new agents.

### Model and effort

Buttons come from the runtime catalog, which is cached for ten minutes. The card opens before the catalog arrives and fills in these rows afterwards. A listed model is not a guarantee of access or successful inference.

A press applies the setting to the next turn without interrupting work or clearing context. If the new model does not support the saved effort, the model's recommended effort is selected and the panel says so. A mass effort change is rejected as a whole if any agent's model does not support the effort. A chat without an agent has no model of its own: its card shows the defaults, and the choice becomes available after **Turn on**. See [Agents](agents.md).

### Messages between agents

**Messages** shows records of the selected agent, newest first, five per page, filtered by **All**, **From** or **To**. Each entry shows sender, recipient, ISO date and text; long text is shortened. Retention is seven days. Viewing does not start an agent. Delivery semantics are in [Messaging](messaging.md).

### Panel lifetime and former subcommands

`/agent`, `/task`, `/chat`, `/triggers`, `/user`, `/owner`, `/rules`, `/vault`, `/mcp`, `/ws` and `/widget` share one panel per user and bot; `/browse` with `/git` and `/temp` has its own. A new command of this group replaces the previous panel. A panel expires after an hour without presses or on restart; then send the command again. Roles are checked on every press, including confirmations.

Former subcommands such as `/agent stop`, `/task retry TASK_ID` or `/widget delete WIDGET_ID` no longer have any effect. They open the panel and name the replacement button. If the old command names an existing object, that object is opened. This also applies to `/rules set` with a document or a pre block: the rules stay unchanged.

### Answers to a panel

Some buttons ask for text, a document or a person. The bot sends a separate request, and the answer is a reply to that message. Telegram opens the reply field itself, except for ordinary group messages, where it would open for everyone.

- The answer must come from the same user, chat and topic. Forwarded, edited and sent-on-behalf-of-a-chat messages are not accepted. Telegram may omit the quote of a hidden reply; such a message is accepted while this user has an open hidden request in this chat.
- A known bot command sent as a reply stays a command.
- After a rejected answer a new request names the reason.
- One request is open per user and bot. Another screen, a new command, an hour of waiting or a restart cancels it.
- Answers do not enter the history and are not delivered to the agent.

## Task panel

| Command | Access | Result |
|---|---|---|
| `/task` | Local | Open the current chat's scheduled tasks |
| `/task TASK_ID` | Local for the current chat; Admin for another chat | Open one task |

The list shows description, time or cron schedule with its timezone, and the missed count. Open a task to see its state, instruction and ID, and to use **Retry** or **Delete**. A long instruction is shortened. **Retry all** and **Delete all** affect the tasks of the shown chat, never all agents of the bot, and report successes and errors. For Admin, **💬 All chats** opens the task list of another chat. Tasks can also be viewed and deleted while the agent is disabled.

Retry requires an enabled agent and does not enable it. It is available only when something was missed or failed and is not already queued or processing. A cron retry submits one combined missed event while retaining its schedule. Delete removes the task and future cron firings. Tasks are created through agent scheduler tools, not Telegram commands. See [Scheduler](scheduler.md) for ordering, recovery, and missed-event behavior.

## Chats and group triggers

| Command | Access | Result |
|---|---|---|
| `/chat` | Local | Open the card of the current chat |
| `/chat CHAT_ID` | Admin, unless it is the current chat | Open the card of another connected chat |
| `/triggers` | Manager or higher, group only | Open the trigger phrases of the current group |

The card shows the chat type, username, agent state, the bot's Telegram rights and the number of trigger phrases. The rights are loaded after the card opens; `Unavailable` means that Telegram did not answer. **Agent**, **Tasks** and **Triggers** open the matching screens of the same chat. **💬 All chats** (Admin) lists all connected chats, including channels without an agent. Numeric IDs of other private chats are not shown.

**Leave** is available for groups and channels. After a confirmation the bot leaves and the chat's history, context, notes, queue and tasks are deleted; shared files, wiki and Git remain. Leaving the chat that contains the panel closes the panel. In a private chat turn the agent off in `/agent` instead. Connecting a bot to a new chat is a Telegram action.

**➕ Add** on the trigger screen asks for a [reply](#answers-to-a-panel) with phrases, one per line. They are added to the existing ones; repetitions are skipped. A bot has at most 200 phrases per group, each 2–50 characters. If one line is invalid, nothing is saved. ❌ deletes one phrase at once; **Delete all** asks for confirmation. Matching ignores case and requires non-letter boundaries. Triggers remain while the agent is disabled, and editing them does not enable it. See [Agents](agents.md) and [Channels and discussions](channels-and-discussions.md).

## Users, ownership and rules

| Command | Access | Result |
|---|---|---|
| `/user` | Admin, private chat | Open the list of authorized people |
| `/user USER_ID` | Admin, private chat | Open the card of one person, authorized or not |
| `/owner` | Admin, private chat | Open the application owner of the bot |
| `/rules` | Admin | Open the bot-wide `AGENTS.md` |

### Users

People are sorted by role (owner, admin, manager, user), then by user ID. A person who has not written to the bot is shown by the name that Telegram gave when they were picked, otherwise by ID.

- **➕ Add** offers Telegram's own person picker. Alternatively reply to the request with a numeric user ID. Choosing a person gives no access: the card opens as `not authorized`, and access starts when a role is pressed. The picker temporarily replaces the chat's reply keyboard and is removed afterwards.
- A role changes with one press. Admin manages only `user` and `manager`, cannot appoint admins and cannot change itself. Owner also manages admins. The owner cannot be changed here. Unavailable roles are visible but disabled.
- **Delete** asks for confirmation, removes the authorization, and deletes the person's private dialogue with its context, notes and tasks.

### Ownership

Only the owner sees **Transfer ownership**. Choose one of the authorized people and confirm. The change is atomic; the previous owner becomes admin, and only the new owner can return the ownership. This is application ownership, not BotFather ownership. Master assignment differs; see [Master bot](master-bot.md).

### Rules

The screen shows the size, the modification time and up to the first 20 lines or 1,500 characters. **Download** sends the complete file.

**Replace** asks for a [reply](#answers-to-a-panel) with a UTF-8 document or with text that fits into one message. Telegram removes Markdown markers from ordinary text, so put Markdown into a code block or send a document. The panel then shows the beginning of the new rules and asks for confirmation. Empty text, invalid UTF-8 and documents over 256 KiB are rejected before that. Spacing and a byte order mark are kept.

To use a wiki file, open a `.md` file in [`/browse`](#interactive-file-browser) and press **Use as rules**. The file is copied; its later edits do not change the rules.

Rules are shared by all agents of the bot. An update waits for the current work of each agent and clears its context to replace the instructions; history, notes, wiki and tasks remain. See [Security](security.md).

## Files and Git

All commands below require Admin. `/browse` is available in private child-bot chats, groups and supergroups; `/git` and `/temp` require a private child-bot chat. Paths refer to this bot's directory. Path traversal, symlinks and protected dot directories are rejected; `.temp` is accessible to administrators. See [Storage](storage.md) for the layout.

| Command | Result |
|---|---|
| `/browse [PATH]` | Open the [file browser](#interactive-file-browser) at a file or folder; without `PATH`, or when it is missing, at the bot root |
| `/git` | Open the [Git screen](#git-screen) of the browser |
| `/git setup BRANCH [URL [TOKEN]]` | Connect or change the repository after a confirmation |
| `/temp` | Open the `.temp` folder of the browser with its totals and cleanup |

Format a path with spaces as one inline-code argument, for example `wiki/Project notes.md`.

The former commands `/ls`, `/cat`, `/download`, `/upload`, `/edit`, `/mv` and `/rm` and the former subcommands of `/git` and `/temp` have no effect of their own. Typed by hand, they open the browser at the given path, or at its nearest existing folder, and name the replacement button. A document sent as a reply to `/upload` is not saved.

### Interactive file browser

`/browse [PATH]` opens one rich message with clickable breadcrumbs, directory/file information, and actions. It runs in the controller without a model turn or enabled agent. Forbidden paths and read errors remain errors.

Directories show a `📁 ..` parent entry first on every page, with the folder icon and label inside one clickable button, followed by folders first and ten entries per page. The parent entry is omitted at the root and is excluded from pagination totals. Root uses the home icon (`🏠`); other breadcrumb segments use folder icons for directories and a file icon for the selected file; clickable segments include their icon in the same button. Their centered navigation row always contains five positions: back (`↩️`), previous (`◀️`), disabled entry range (`1-10/33`, or `0-0/0` when empty), next (`▶️`), and refresh (`🔄`). Unavailable controls remain visible and disabled; the row never changes shape. Active icon buttons in the navigation panels use the green `success` style, while disabled navigation controls remain unstyled. Breadcrumb/list links and file-action buttons keep their existing styles. File views have a centered five-position gallery row: back (`↩️`), previous file (`◀️`), a disabled one-based file position (`7 / 15`), next file (`▶️`), and refresh (`🔄`). The gallery includes all accessible regular files in the same directory, in listing order, and skips directories. First/last arrows are disabled without wraparound. Back returns to the directory page containing the selected file; Refresh recalculates the sibling list. Action and confirmation rows are centered too. Files show their full bot-relative path as inline code after `Path:`, followed by size and modification time. Valid UTF-8 text shows up to its first 3,000 characters in a pre block with a known language when available. Truncation is marked outside the block. PNG/JPEG/WebP images up to 10 MiB use native photo previews; a confirmed Telegram preview rejection falls back to file information and document access.

| Action | Directory | File |
|---|---|---|
| `Upload` | Reply to an invitation with a document; preserve its name inside this directory | Replace this exact file regardless of the uploaded document's name |
| `Download` | Embed a fresh ZIP archive | Embed the original file as a document |
| `Edit` | – | Reply with the new text of the whole file. Available for UTF-8 files of up to 4096 characters |
| `Copy` | Store this directory's path | Store this file's path |
| `Cut` | Store this directory's path for moving | Store this file's path for moving |
| `Paste` | Copy the clipboard source inside this directory with its original name | Replace this file with the clipboard file |
| `Move here` | Replaces `Paste` after `Cut`: move the clipboard source inside this directory with its original name | – |
| `Rename` | Reply with a new name, or with a path from the root to move it | The same |
| `New file` | Reply with a name, or with a path from the root, to create an empty file and open it | – |
| `Use as rules` | – | For `.md` files outside `.temp`: copy the file into the [bot rules](#rules) after confirmation; rejected if the file changed meanwhile |
| `Delete` | Confirm recursive deletion | Confirm file deletion |

**Moving.** `Cut` changes nothing until `Move here`; a second `Cut` or `Copy` replaces the clipboard, and a successful `Move here` clears it. `Rename` keeps the clipboard and follows the object if its path changed. `Rename` accepts a plain name such as `plan.md`, which keeps the folder, or a path from the bot root such as `archive/2026/plan.md`; missing folders are created. An existing file at the destination is replaced only after confirmation. An existing folder is never replaced or merged, and a folder cannot be moved into itself. The root and `.temp` itself cannot be cut or renamed.

**Editing.** The answer replaces the whole file and is written at once. If the file changed after the request, nothing is written. Telegram removes Markdown markers from ordinary text, so send Markdown or code in a code block. The final line break of the old file is kept. `New file` never replaces an existing file.

`Edit`, `Rename` and `New file` follow the general rules for [answers to a panel](#answers-to-a-panel). A request of the browser and a request of another panel can be open together; then answer the right message, because a hidden answer without a quote is not accepted.

Clipboard stores a path, not a snapshot: Paste reads its current contents. A directory cannot replace a file. Overwrites require confirmation; directory copies merge recursively, replace conflicting files and preserve other destination entries. Type conflicts, self/descendant copies and changed confirmation targets are rejected. Root deletion/copying is disabled. Deletion refuses directories with protected/unsupported descendants and never recursively removes hidden contents as a side effect.

One browse session exists per user per bot across chats. Another `/browse` deletes the old message and transfers clipboard, prepared cache and in-flight work. Old controls, confirmations and unused invitations become inactive. Upload invitations bind the exact user, bot, chat/topic, native message and fixed destination; navigation does not retarget them. An upload already admitted before another `/browse` continues to its original destination. Expired or restarted invitations cannot authorize writes.

Long operations disable controls and display status. A reopened browse carries the active operation without retargeting it. A failed merge may leave explicitly reported partial results; related prepared media are invalidated even after partial failure.

`Download` removes the previous visible attachment, rereads or rearchives the source and uploads a fresh document. Other redraws reuse prepared data and confirmed Telegram file IDs when available. Ephemeral edit responses alone provide no new IDs; the controller learns them from later callbacks. Switching objects hides the previous attachment. Refresh updates information/preview but leaves a download as its last requested snapshot. Mutations invalidate media.

Sessions expire after one idle hour or restart. Trees are limited to 2000 entries and 32 MiB of source bytes; individual files/uploads have a 32 MiB browser limit, subject to Telegram limits. Prepared media use at most 64 MiB per session. Unsafe paths, upload names, symlinks and non-regular files are unavailable. Each effect checks current admin/owner access. Ephemeral interfaces/invitations stay private; unknown delivery is not automatically replayed or retried publicly. Send a new `/browse` after an unknown-delivery error.

### Git screen

In a private chat the browser root shows `🌿 Git` with the number of changed files, or `not set up`. The screen shows the branch, HTTPS remote, whether a token is saved, up to ten changed files and up to five unpushed commits. It does not fetch.

**Sync** asks for a commit message by reply, stages all changes including deletions, commits and pushes. Without changed files it pushes ready commits immediately. It never pulls, so push conflicts require manual resolution. After a failed push the panel names the created local commit.

`/git setup BRANCH [URL [TOKEN]]` requires an HTTPS remote without embedded credentials. An omitted URL or token keeps the saved one; the first setup needs a URL. The controller deletes the command message, then opens the screen with a confirmation that counts the changed files and unpushed commits to be lost. The token stays only in memory until **Confirm**; another button, another command, an idle hour or a restart discards it. Setup clones into staging first, so a failed clone keeps the current files. Success replaces all bot files, including ignored ones, and resets the contexts of all agents of the bot; `.temp` stays. Remote branches containing `.temp` are rejected.

### Temporary files

The `.temp` folder shows its total file count and size and how much of it is older than 24 hours by modification time. **🧹 Clean up old files** deletes only those files without a confirmation and reports the count, size and failures.

## Vault and MCP

These commands require Admin and a private child-bot chat.

| Command | Result |
|---|---|
| `/vault` | Open the list of secret names |
| `/vault NAME` | Open the card of one secret |
| `/vault set NAME VALUE` | Save a secret |
| `/mcp` | Open the list of HTTP MCP servers with their connection states |
| `/mcp NAME` | Open the card of one server |
| `/mcp set NAME PRE_CONFIG` | Save one server from a pre block of JSON or TOML |
| `/mcp auth NAME` | Start OAuth; send the browser callback URL replying to your own unedited command within ten minutes |

Secrets are accepted only in the commands `/vault set`, `/mcp set` and `/git setup`, never as an answer to a panel. A new name is saved at once. An existing name asks for confirmation; until then the new value stays only in memory and disappears with any other button, a new command, an idle hour or a restart. The controller deletes the command message before it opens the panel and does not quote it. It tries to delete invalid commands too. If Telegram refuses the deletion, the bot asks you to delete the message yourself. Values never appear in the panel, statuses, errors or message history.

A secret card offers **Delete** with a confirmation. The value cannot be displayed; agents read it through `vault_get`. A server card shows its origin, state, login and number of tools, with **Tools**, **Settings** (secret values hidden), **Log out** and **Delete**; the last two ask for confirmation. A secret named `set` or a server named `auth` opens only from the list, because these words are subcommands.

OAuth callback replies are service input, excluded from agent history and best-effort deleted. Their quoted `/mcp auth NAME` command must belong to the same user/chat and must not be edited. Login completion and logout refresh agents after active work while retaining context. Replacing or deleting a server removes its local OAuth credentials; logout does not remove static headers or necessarily revoke the external account grant. See [MCP](mcp.md) for exact fields and [Security](security.md) for secret handling.

## WebSocket connections

`/ws` opens the connections of the current chat's agent, and `/ws CONNECTION_ID` opens one connection of this bot. Admin is required; the command works in private chats and groups.

The list shows 🟢 open, 🟡 opening and ⚪ closed connections with the number of queued messages. A card shows the server origin, state, opening and closing time in UTC, traffic, queue and file sizes; the full address stays hidden because it may contain secrets. **Close** keeps unread messages and files for one hour; **Delete** removes them now. Both ask for confirmation and notify the agent. **💬 Other chats** lists only chats that have connections. See [WebSocket](websocket.md) for the lifecycle.

In [forum groups](forum-groups.md), panels and command replies stay in the invoking topic. **Turn on** in `/agent` enables one agent for the entire forum; topic changes do not create separate agents.

## Programmable widgets

`/widget` opens the widgets of the current chat's agent, and `/widget WIDGET_ID` opens one widget of this bot. Admin is required; the command works in private chats and groups. A widget belongs to the agent that created it, even when it is published in another chat. `/help widget` links to the [React-widget handbook](widgets.md).

- The list shows each widget as `active` or `error`. **Delete all** deletes every widget of the selected chat's agent and reports partial failures; there is no bot-wide form. **💬 Other chats** lists only chats that have widgets.
- A card shows the state, owner, number of views, creation time in UTC, last error and publications. Publications in channels and supergroups are links; private views name only their recipient and chat.
- **Details** shows the handler, store version and revision, and the props and errors of the views. Saved state is not shown.
- **Delete** removes the registration and its saved state after a confirmation. Telegram messages stay, their buttons stop working, and the owning agent is notified.

Zero-view React registrations are retained and share their agent's runtime memory limit. There are no administrator state-edit or manual stop/resume forms. Repair uses agent `update_widget` or a view remount.
