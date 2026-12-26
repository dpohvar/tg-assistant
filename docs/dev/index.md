# Development archive

This directory contains development material, not the current project specification. The maintained English wiki starts at [../index.md](../index.md).

The original documentation was preserved under `archive/` during the wiki reorganization. Files retain their original language and historical claims. Later appendices may supersede earlier statements within the same document; use the current wiki and source code for present behavior.

| Material | Location |
|---|---|
| Agent cancellation and context management | [Cancellation and queue eviction design](agent-cancel-design.md), [context management design](context-management-design.md), [combined implementation plan](plans/2026-10-23-agent-control.md), [test-environment preflight](agent-control-preflight.md), [automated verification and review](agent-control-verification.md), [native and Telegram acceptance](agent-control-native-verification.md) |
| Hidden /say correspondence | [Accepted design and verification](ephemeral-command-verification.md#say-accepted-next-iteration-design), [execution plan](plans/2026-10-20-say-ephemeral-agent.md); [current interface](../ephemeral.md) |
| Sticker-set management | [Accepted specification](sticker-sets-spec.md), [implementation plan](sticker-sets-plan.md), [live verification](sticker-sets-verification.md); [current tool contract](../agent-contract.md#sticker-sets-and-custom-emoji-sets) |
| Sticker and custom emoji investigation | [Original proposal and final scope](sticker-custom-emoji-plan.md): custom emoji downloading and on-demand inspection using system renderers; [current contract](../agent-contract.md#inspecting-stickers-and-custom-emoji) |
| Original discussion and agent contract | [discussion](archive/discussion.md), [agent contract](archive/agent-contract.md) |
| Command redesign | [commands](archive/commands.md) |
| Plans | [initial implementation](archive/superpowers/plans/2026-10-07-v1.md), [agent commands](archive/superpowers/plans/2026-10-09-agent-state-and-commands.md), [browser/PDF](archive/superpowers/plans/2026-10-09-browser-pdf-read.md), [vault](archive/superpowers/plans/2026-10-10-vault-network-spoiler.md), [WebSocket](archive/superpowers/plans/2026-10-10-active-websocket.md), [HTTP MCP](archive/superpowers/plans/2026-10-10-http-mcp.md) |
| Runtime and platform probes | [Codex](archive/runtime-check-results.md), [Alpine](archive/alpine-check-results.md), [Telegram](archive/telegram-check-results.md), [Croner](archive/croner-check-results.md) |
| Alpine shell/file-access failures | [Native reproduction and diagnosis](shell-file-access-investigation.md): inaccessible Codex snapshots, ash exit 2, and tested launch-policy options |
| Ephemeral slash commands | [Live experiment](ephemeral-command-verification.md): per-command flags, manual input, client behavior and participant visibility; production support is not enabled |
| Later feature checks | [vault](archive/vault-check-results.md), [WebSocket and MCP](archive/websocket-mcp-check-results.md) |
| MCP OAuth | [Implementation task](mcp-oauth-plan.md), [verification report](mcp-oauth-probe.md) |
| Widget message handlers | [Current wiki](../widgets.md), [implementation verification](widgets-verification.md), [consolidated specification](widgets-spec.md), [implementation plan](widgets-plan.md), [design discussion](react-messages-discussion.md), [event examples](widget-event-examples.md), [render field reference](react-message-render-fields.md), [type conversion verification](widget-type-conversions.md), [sandbox verification](widget-sandbox-verification.md), [memory comparison](widget-memory-verification.md), [memory limits](widget-memory-limits-verification.md) |
| React widget replacement and games | [Accepted design](react-widgets-design.md), [implementation plan](plans/2026-10-26-react-widgets-wordle.md), [Wordle/Nerdle specification](react-wordle-spec.md), [offline and live verification](react-wordle-verification.md) |
| Agent-callable widget actions | [Accepted design](widget-actions-design.md), [implementation plan](plans/2026-10-26-widget-actions.md), [offline and live verification](widget-actions-verification.md); [current API](../widgets/state.md) |
| Forum group agents | [Design discussion](forum-groups-discussion.md), [implementation plan](forum-groups-plan.md): one agent per forum and topic-aware messaging; [verification](forum-groups-verification.md) |
| Master usage accounting | [Initial counter verification](usage-counters-verification.md), [implementation plan](master-usage-plan.md), [final verification](master-usage-verification.md): aggregate usage, reply comparisons and native image bytes |
| Audits and progress | [contract review](archive/contract-review.md), [v1 audit](archive/v1-audit.md), [implementation progress](archive/implementation-progress.md) |
| Original rich-message examples | [JSON examples](archive/rich-message-examples.json) |
| Historical standalone probes | [Probe scripts](tools/index.md) |
| Example bot rules | [Minion](examples/Agents_Minion.md): an English AGENTS.md template for a personal and group assistant |
| Wiki validation | [check-wiki.mjs](check-wiki.mjs): run `node docs/dev/check-wiki.mjs` from the repository |
| Inline agent / shared widget views | [Accepted design](inline-agent-concept.md), [execution plan](plans/2026-10-18-inline-agent-widget-views.md), [verification](inline-widget-verification.md), [completion review](inline-agent-widget-views-completion.md), [calibration](inline-calibration-results.md), [native media matrix](inline-media-matrix-verification.md), [unchanged Wordle migration](wordle-migration-verification.md) |
| Guest Mode v1 | [Accepted concept](guest-message-concept.md), [implementation plan](plans/2026-10-19-guest-mode-v1.md), [live transport evidence](guest-message-verification.md); [reply routing investigation](guest-message-reply-routing-future.md) is deferred |

New development documents may be written in any language. Preserve historical evidence rather than rewriting it to claim newer behavior. Keep executable tests in `test/`; untracked local runtime files and credentials do not belong in this archive.

- [Interactive file browser design](browse-design.md): agreed `/browse` behavior, clipboard, uploads, confirmations, session replacement and proposed implementation details.

The legacy standalone probes were copied from the original development checkout so they are preserved in the repository. Its local originals were left intact. Personal bot-rule files remain excluded; the Minion template is a separately adapted, reusable example. Active application tests remain in `test/`; legacy probe copies are archival artifacts, not required service dependencies.

- [Unknown-destination inline reply/reaction control](inline-unknown-events-verification.md)

- Incremental inline results: [accepted design](inline-streaming-design.md), [implementation plan](plans/2026-10-20-inline-streaming.md), [verification and live procedure](inline-streaming-verification.md).

- Group file commands and help aliases: [scope and implementation plan](plans/2026-10-20-group-files-help.md), [verification](group-files-help-verification.md).

- [Widget callback diagnostics](widget-callback-diagnostics.md): standalone read-only comparison of working and failing registrations, queue admission and saved handlers.

- [Browse implementation plan](plans/2026-10-22-browse.md): scoped files, rich sessions, controller integration and bounded acceptance.
- [Browse verification](browse-verification.md): automated evidence, independent review, bounded test runner and live acceptance limits.

- [Role-based command menus](role-command-menus-design.md) and [implementation plan](plans/2026-12-26-role-command-menus.md): stage 1 of the interactive command panels, implemented and accepted on live bots. [Current behavior](../commands.md#command-menus).
- [Agent and task panels](agent-task-panels-design.md) and [implementation plan](plans/2026-12-26-agent-task-panels.md): stage 2 of the interactive command panels, implemented and accepted on live bots. [Current behavior](../commands.md#agent-panel).
- [Chat, user, owner and rules panels](chat-user-panels-design.md) and [implementation plan](plans/2026-12-26-chat-user-panels.md): stage 3 of the interactive command panels, implemented and checked live with a test bot. [Current behavior](../commands.md#chats-and-group-triggers).
- [File, Git, secret and connection panels](files-connections-panels-design.md) and [implementation plan](plans/2026-12-26-files-connections-panels.md): stage 4 of the interactive command panels, implemented. [Current behavior](../commands.md).
- [Master bot and usage panels](master-usage-panels-design.md) and [implementation plan](plans/2026-12-26-master-usage-panels.md): stage 5 of the interactive command panels, implemented. [Current behavior](../master-bot.md).
