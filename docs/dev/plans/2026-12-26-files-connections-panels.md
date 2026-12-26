# File, Git, secret and connection panels Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. The user chose inline execution in this session.

**Goal:** Replace the file, Git, temp, vault, WebSocket, MCP and widget subcommands with buttons; only secrets are still typed as commands.

**Architecture:** `/git` and `/temp` become screens of the Browse session. Vault, WebSocket, MCP and widgets are new sections of `src/panels/control.mjs`. Browse gets its own `createInputRequests` instance.

**Tech Stack:** Node.js ESM, `node:sqlite`, `node:test`, Telegram Bot API 10.5. No schema change.

**Spec:** [files-connections-panels-design.md](../files-connections-panels-design.md)

## Global Constraints

- Controller text and wiki in English; admin role for everything here; `/git`, `/temp`, `/vault`, `/mcp` only in private chats.
- Secret values never reach Telegram output, history, agents or logs; the command is deleted before the panel opens.
- Former commands and subcommands never take effect; they open the matching screen with a hint.
- Preview 3000 characters; Edit up to 4096 characters; Browse limits of 2000 entries and 32 MiB stay.
- Merge, server update and push only on the user's command.

## Review Focus

1. A secret held for confirmation must vanish on Cancel, navigation, a new command and expiry.
2. A file changed between a request and its answer or confirmation must not be overwritten.
3. A hidden unquoted answer must not reach the wrong one of two open requests.
4. `/git setup` must not touch files before Confirm and must keep them when cloning fails.
5. A slow or failing MCP server must not delay or break the panel.

### Task 1: File operations

**Files:** modify `src/browse/files.mjs`, `src/files/cleanup.mjs`, `test/integration/browse-files.test.mjs`.

**Produces:** `BrowseFiles.planMove(source,destination)`, `.create(path)`, `.resolve(answer,directory)`, `.initial(path,{nearest})`; `preview()` returns `{text,truncated,editable,language?}`; `apply` accepts `kind:'move'`; `tempStats(root,now)` returns `{files,bytes,expired,expiredBytes}`.

- [ ] Failing tests for moves, conflicts, self-nesting, missing parents, `.temp`, previews and totals. Run, implement, run, commit.

### Task 2: Browse screens

**Files:** modify `src/browse/{service,render}.mjs`, `src/panels/{host,input}.mjs`, `src/git/{operations,setup}.mjs`, `src/controller.mjs`; create `src/browse/git.mjs`, `test/integration/browse-manage.test.mjs`, `test/integration/browse-git.test.mjs`.

**Produces:** `browse.open(botId,message,path,{hint,nearest,screen,setup})`, `browse.receive(botId,message)`; `parseGitSetup(args,old)`→`{branch,remote,token}`; `ask({status})`; `createInputRequests({peers})`; host messages with `unquoted:true` are not quoted.

- [ ] Failing tests: Cut/Move here, Rename by name and path, Edit, New file, `.temp`, Git screen against real local repositories, setup confirmation, Review Focus 1–4. Run, implement, run, commit.

### Task 3: Vault and MCP sections

**Files:** create `src/panels/{vault,mcp}.mjs`, `src/mcp/actions.mjs`, tests `vault-panel`, `mcp-panel`; modify `control.mjs`, `src/commands/mcp.mjs`.

**Produces:** screens `secrets`, `secret`, `servers`, `server`; `createMcpActions({db,mcpOAuth,requestMcpRefresh})` with `set`, `remove`, `logout`; `panels.open(...,{confirmation})`.

- [ ] Failing tests: names only, replace confirmation, Review Focus 1 and 5, statuses, redaction. Run, implement, run, commit.

### Task 4: WebSocket and widget sections

**Files:** create `src/panels/{websocket,widget}.mjs`, tests `websocket-panel`, `widget-panel`; modify `control.mjs`.

**Produces:** screens `sockets`, `socket`, `widgets`, `widget`, `owners`.

- [ ] Failing tests: lists, cards, confirmations, partial failure of Delete all, other chats. Run, implement, run, commit.

### Task 5: Commands and cleanup

**Files:** modify `src/commands/{router,registry,help,sections,arguments}.mjs`; delete `administrative.mjs`, `uploads.mjs`, `files.mjs`, `widget.mjs`, `widgets-format.mjs`, `websocket.mjs` where nothing uses them; port tests.

- [ ] Failing tests: menus without the seven file commands, every former form changes nothing and opens its screen, secrets deleted on success and failure. Run, implement, run, commit.

### Task 6: Wiki, live check, review

- [ ] Update commands, storage, security, MCP, WebSocket, widgets and operations articles; `node docs/dev/check-wiki.mjs`; full suite.
- [ ] Press every screen in Telegram Web with the test bot and made-up secrets; record the result in the design.
- [ ] Review the branch diff, fix, report. Merge and server update wait for the user's command.
