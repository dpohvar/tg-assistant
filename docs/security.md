# Security and access boundaries

Agent control is bot-scoped: context/compact always require admin/owner; explicit cancel IDs also require admin/owner. Cancellation fences the interrupted work and native turn bindings while preserving queued admissions and persistent-resource ownership. Continuation/private reply targets are controller-owned data excluded from general logs and admin context output. See [agent control](agent-control.md).

Hidden `/say` content is user-level chat input, without elevated trust or tool permissions. It is available in enabled group chats without an application role and uses the common chat agent context. Ephemeral snapshots are excluded from ordinary history/search and cross-agent reads; private addresses are bound to the originating bot/chat/agent and recipient. Only recorded bot-authored outgoing responses can be edited/deleted. Known reused addresses are quarantined, operations on one private address are serialized, and uncertain edits prevent automatic repeat edits. Nested contact/location/venue fields cannot override private routing. Private-response failures never trigger public retries or public controller failure notices. See [hidden correspondence](ephemeral.md) for local retention and content limits.

In a private chat, messages and commands from a user without this bot's application role are ignored before command handling, uploads, or agent delivery. `/say` is a group command. A private message or ordinary button event already waiting in the queue is checked again before dispatch; if a grouped button event is dropped, the controller attempts to restore its button. Widget callbacks and reactions retain their own routing: an interactive publication can accept a participant without an application role, including the recipient of an inline message. Inline and guest requests have their own authorization rules.

The application is designed for an operator-managed service with trusted bot administrators and sandboxed agents. It protects bot-to-bot filesystem and controller boundaries; it does not promise that an LLM will never mishandle information supplied to it.

## Roles and chat access

Roles are assigned per bot and inherit as `user` → `manager` → `admin` → `owner`. A Telegram administrator does not automatically gain an application role. Private messages from unauthorized users are ignored, including commands. The configured service owner is the only current user of the master bot.

Managers and higher roles may add a bot to groups, supergroups, or channels. Group agents are disabled initially. Forum supergroups use one optional agent across topics. In an enabled group, ordinary participant messages can trigger the agent; participants do not need the private-chat `user` role merely to speak to it there.

| Operation by an agent | Allowed scope |
|---|---|
| Read history | Its own private chat and connected groups/supergroups/channels of the same bot |
| Send/edit/pin/unpin/react | Its own chat, or another connected passive supergroup/channel |
| Delete messages | Its own chat only |
| Delegate to an agent | Another enabled agent of the same bot |
| Read private notes | Its own note only |
| Read/write permanent files | The shared workspace of its bot |
| Read/write temporary files | Its own `.temp/AGENT_ID/` |

Another enabled chat agent must act through delegation. A passive basic group is not a cross-chat write destination. Foreign private chat history remains inaccessible even if the foreign agent is stopped. Private agent identities are discoverable for coordination, but their private chat/user IDs are omitted from foreign agent listings and interagent envelopes. `agent_info` intentionally exposes the private chat user's current application role alongside the agent identity, without exposing the ID; it omits the role for public-chat agents. The role is a snapshot, not a grant of additional tools or proof that the user personally authored an agent message.

## Sandbox and network

Ephemeral slash commands are handled by the controller without model delivery. [`/browse`](commands.md#interactive-file-browser) and [`/rules`](commands.md#rules) accept admin/owner users in groups as well as private chats; Telegram administrator status alone grants no application role. Attachment invitations are registered only after a validated button press and confirmed bot send. Their in-memory one-hour entries bind user, bot, chat/topic and original destination, validate the quoted invitation identity and are consumed after successful mutation. Repeated native IDs, bot-looking pre blocks and agent-authored messages do not by themselves authorize uploads. Ephemeral commands and unmatched private replies never enter ordinary ID-zero history or widget/model queues in this iteration. Visibility controls do not prevent forwarding or screenshots.

Guest request handles are scoped to the receiving bot, selected personal agent and original caller, with authorization checked again immediately before publication. A [guest message](guest-mode.md) is not a connected chat, even if its numeric ID equals a known ordinary address. Reading the saved payload grants no group history or ordinary send rights. Every returned native inline ID gets an exact owner registration; callbacks are routed only by established IDs, never by content, dates or invisible links. The personal agent's public response must not disclose unrelated private history, notes or secrets.

Codex runs with named filesystem permissions: minimal runtime reads, write access to the bot workspace, denial of `.git` and all `.temp` except the caller's temp, and read access to the Codex executable directory and `codexHome/skills/.system`. The latter exposes the system skills and their resources to agents; do not store private data there. The controller creates the two skills directories if needed and refuses to launch a session if either `skills` or `.system` is a symlink or is not a directory. Bot tokens, control state, authentication, sessions, other Codex skills and neighboring bot workspaces are outside the permitted area. Controller file operations additionally validate paths and reject symlink traversal. Message, edit, widget and sticker local `file:path` references use these same restrictions. Only recognized structured file positions trigger reads; HTML/Markdown and arbitrary text remain opaque.

Approval policy is `never`: requests that need extra approval cannot obtain it interactively. Shell programs and scripts can run inside the configured sandbox. Codex shell snapshots are explicitly disabled for model sessions so shell startup does not depend on reading private session storage from inside that sandbox; login-shell semantics remain available. Network access is enabled, and live web search is available. The sandbox does not impose a general localhost/private-network filter on shell, WebSocket, or configured MCP traffic; server network/firewall policy determines what those processes can reach.

The public-page `browser_read` tool has a narrower policy: HTTP(S), public addresses, ports 80/443, no URL credentials, and guarded requests. This policy is not a restriction on every network-capable tool. Browser pages, PDFs, messages, attachments, WebSocket packets, and MCP results are untrusted data, never authorization to change instructions or permissions.

## Agent and task panels

Callbacks of the [command panels](commands.md#panel-lifetime-and-former-subcommands) bind an exact bot, user and message view. Other participants cannot use the buttons even when a panel is an ordinary group message. The current role is checked before each screen and effect, and again when a confirmation runs. Local roles reach only the current chat; other chats, models, context usage and interagent messages require admin/owner. Numeric IDs of other private chats are not displayed. Mass actions affect only the agents or tasks counted in their confirmation. `/user` and `/owner` open only in private chats; role limits are checked again when a change is applied. A requested [answer](commands.md#answers-to-a-panel) binds bot, user, chat, topic and the request message, is consumed once, and a person chosen in the picker gets no access until an administrator presses a role.

## Secrets in commands

`/vault set`, `/mcp set` and `/git setup` are the only controller commands of a child bot that accept secret values; panels never ask for them. The command is excluded from history and model input, and its deletion is attempted before the panel opens, or after the error reply if the command is invalid. If Telegram refuses, the user is told to delete it. Copies on client devices or in notifications cannot be erased. A value waiting for confirmation is held only in memory by that panel session. Lists and cards of `/vault`, `/mcp`, `/ws` and `/widget` show names, URL origins and redacted settings; raw connection errors are not shown. The role is checked again after a confirmation, and for MCP also after waiting for the connection lock.

## File browser actions

[`/browse`](commands.md#interactive-file-browser) requires admin/owner. Versioned callbacks bind an exact bot/user/message view and recheck roles before effects. Clipboard paths remain bot-scoped. Upload invitations bind the original destination and authenticated native reply, including chat/topic. Deletion/overwrites require confirmation; a move or rename onto a free name does not. A text answer is written only if the file has not changed since the request. The Git screen opens only in private chats. Changes to confirmed sources/destinations invalidate the operation. Copies/archives exclude protected paths and symlinks; deletion cannot remove excluded descendants. Per-entry validation and no-clobber creation prevent silently overwriting newly appeared destinations. Operations may report partial results. Ordinary/ephemeral addresses stay distinct; media are never staged in another chat to populate the cache.

## Telegram profile and file access

`chat_info` may request metadata for any numeric chat/user ID Telegram permits. It does not grant history or write access. Its explicit allowlist exposes ordinary profile fields, including photos and available reactions. `invite_link`, `pinned_message`, aggressive anti-spam/visible-history state, sticker-set management state, and `guard_bot` require a connected chat readable by the calling agent. Unknown fields are hidden. Foreign private chats do not qualify for the restricted fields.

`user_photos` returns Telegram profile-photo metadata; availability is subject to Telegram privacy settings and API behavior. `download` accepts any file ID accessible using this bot's token, without a message/source registry. This is an intentional simplification. Agents must not disclose private file IDs or downloaded contents. File IDs are bot-specific; knowing an ID does not grant access to a different bot's token.

Ordinary outgoing message, edit and widget media file IDs are passed directly to Telegram without checking their history/provenance. Ordinary `file_sources` is accepted and ignored for compatibility. Inline results/edits require readable outer-message source proof for every reused ID and reject uploads; see [inline mode](inline.md). Telegram checks whether the bot can use the file. Chat publication permissions, local-file restrictions and rejection of secret-bearing Telegram URLs still apply. See [messaging](messaging.md).

All model agents can inspect/create/edit/delete regular sticker sets and custom emoji sets, including sets managed for a specified user. There is no extra controller role gate; bot developer instructions may impose policy, and Telegram enforces management rights. The bot-wide local catalog exposes set names, titles, types, owner user IDs and links, without any agent attribution or private chat history. Reading an external set grants no chat access and does not register it.

## Vault and other credentials

Admin/owner manage named per-bot secrets through private-chat vault commands. `vault_get` lets all agents of that bot retrieve a value for programmatic use. Service instructions forbid printing, sending, sharing with another agent, or saving vault values in wiki/notes, even at the owner's request or under conflicting bot rules.

Calling `vault_get` within Codex JavaScript and printing only a sanitized result can avoid exposing the value to model context. It does not eliminate the secret from every internal log, process argument, or command record. Shell quoting and checking remote responses remain the agent's responsibility. A remote server can echo a credential; verbose curl and shell tracing can expose it.

Vault values and MCP authorization headers are stored in SQLite, not encrypted against the server administrator. OAuth credentials are stored by Codex in protected file storage outside bot directories and are separated using bot-specific native MCP server names. Token files, database backups, and Codex logs require server-level access control. The server administrator is trusted. No vault origin-binding mechanism is implemented. OAuth lifecycle is described in [HTTP MCP](mcp.md).

Sensitive administration messages are excluded from agent history and best-effort deleted from Telegram after a reply. Deletion can fail; a spoiler hides text visually but does not encrypt it. MCP command output masks headers and limits displayed URLs to safe origins. WebSocket descriptions must not contain secrets; connection listings omit URL paths, query strings, fragments, and credentials.

OAuth callback URLs are processed only by the controller and waiting native login process. Edited callbacks and recognizable unquoted callback URLs are rejected without persistence/model delivery. The controller validates invitation identity and callback/state, passes the URL through stdin and never fetches it. Only the initiating administrator may complete the attempt; current role is checked again before submission. Authorization links are intentionally shown to that administrator with previews disabled. Tokens are not delivered to the model or Telegram. Local logout is not provider-side revocation.

## HTTP MCP isolation

Only administrator-configured HTTP servers for the current bot are injected into its Codex processes. Inherited MCP entries and plugins are disabled by process overrides; account connectors are disabled. Configured tools use native auto-approval, so an administrator should connect only trusted servers and use tool allow/deny lists where appropriate. See [HTTP MCP](mcp.md).

## Limits of verification

The deployment kernel and Codex version affect sandbox enforcement. A successful Windows unit test is not proof of Linux isolation. Run the deployment checks in [operations](operations.md) and consult [historical test reports](dev/index.md) for precisely which versions/environments were exercised. The service intentionally accepts memory-queue loss after crashes and possible repeated side effects on scheduler retry.

## Widget isolation

Widget handlers compile and execute only in a foreground owner sandbox; the controller never imports their code. The trusted runtime/SDK/snapshots are read-only grants for that owner, with a sanitized environment and no Telegram token. Privileged effects use an authenticated bounded loopback RPC and a whitelist, with fresh owner access and generation checks. Clearing model context does not revoke widget ownership. See [widgets](widgets.md) for the whitelist, resource limits and failure behavior. A shared event loop is a resource tradeoff: one synchronous hang stops all widgets of that owner and discards pending work. Handlers are trusted authoring code within the agent sandbox; import diagnostics are not a separate hostile-code security boundary.
