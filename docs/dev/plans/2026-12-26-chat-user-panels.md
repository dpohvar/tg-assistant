# Chat, user, owner and rules panels Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. The user chose inline execution in this session.

**Goal:** Replace the subcommands of `/chat`, `/triggers`, `/user`, `/owner` and `/rules` with screens of the existing control panel and accept text as a reply to a bot prompt.

**Architecture:** New sections plug into `src/panels/control.mjs`; each owns its screens and actions. One `input.mjs` module owns prompts and matches answers before command routing. Effects stay controller functions.

**Tech Stack:** Node.js ESM, `node:sqlite`, `node:test`, Telegram Bot API 10.5.

**Spec:** [chat-user-panels-design.md](../chat-user-panels-design.md)

## Global Constraints

- Controller text and wiki in English; roles keep their current powers.
- One panel per user and bot; every effect rechecks the role and the target's current state.
- Numeric IDs of other people's private chats are not shown on chat screens.
- Triggers: 2–50 characters, at most 200, atomic. Rules: nonempty valid UTF-8, at most 256 KiB.
- Former subcommands never take effect.
- Merge, server update and push only on the user's command.

## Review Focus

1. A forwarded, edited, foreign or late answer must not take effect.
2. A command typed into the opened reply field must run as a command.
3. A role lost between opening a confirmation and pressing Confirm.
4. Leaving the current chat must not try to redraw in it.
5. A person picker left on screen after cancellation or restart must not reach the agent.

### Task 1: Role names, schema 24

**Files:** create `src/storage/migrations/024.sql`; modify `src/storage/database.mjs`; test `test/integration/migrations.test.mjs`, new `test/integration/role-names.test.mjs`.

**Produces:** columns `roles.name`, `roles.username` (nullable TEXT); `db.setRole(botId,userId,role,{name,username}={})` keeps stored names when none are given.

- [ ] Failing test: migrate a schema 23 file, old roles survive with NULL names; setRole stores and preserves names. Run, implement, run, commit.

### Task 2: Input requests

**Files:** create `src/panels/input.mjs`, `test/integration/panel-input.test.mjs`; modify `src/panels/host.mjs` (`send(s,view,cb,method,body,options)`, `leave(s)`).

**Produces:** `createInputRequests({db,telegram,host,now,onError})` with
`ask(s,cb,{text,documents=false,picker=false,run})`, `cancel(s)`, `receive(botId,message)→boolean`, `forget(botId)`.
`run({text,document,user})` returns a status or throws a safe error, which sends a fresh prompt with the reason.

- [ ] Failing tests, one per matching rule and Review Focus 1, 2, 5. Run, implement, run, commit.

### Task 3: Chat and trigger screens

**Files:** create `src/panels/blocks.mjs` (primitives moved from `views.mjs`), `src/panels/chat.mjs`, `test/integration/chat-panel.test.mjs`; modify `control.mjs`, `views.mjs`, `src/telegram/triggers.mjs`.

**Produces:** section contract `{screens:{name:{role(s,screen),draw(s,screen,button,common),enter?(s)}},actions:{name(s,entry,cb)}}`; screens `chat`, `triggers`; `chats` accepts `to:'chat'`.

- [ ] Failing tests: facts and rights in words, Telegram failure, leave current/other, list with channels, add/delete/clear triggers, roles, Review Focus 3 and 4. Run, implement, run, commit.

### Task 4: User and owner screens

**Files:** create `src/panels/people.mjs`, `test/integration/people-panel.test.mjs`.

**Produces:** screens `users`, `user`, `owner`, `heirs`.

- [ ] Failing tests: list order and names, picker and ID input, no access before a role, full role matrix, delete, transfer, lost ownership before Confirm. Run, implement, run, commit.

### Task 5: Rules screen and Browse action

**Files:** create `src/panels/rules.mjs`, `test/integration/rules-panel.test.mjs`; modify `src/browse/service.mjs`, `src/browse/render.mjs`, `src/controller.mjs`.

- [ ] Failing tests: preview, download, replace by text and document, rejected input, confirm, `.md` in Browse, changed file before Confirm. Run, implement, run, commit.

### Task 6: Commands, removal of old code, wiki

**Files:** create `src/commands/sections.mjs`; modify `router.mjs`, `administrative.mjs`, `arguments.mjs`, `uploads.mjs`, `help.mjs`, `registry.mjs`, existing tests, `docs/commands.md`, `docs/agents.md`, `docs/files-and-media.md`, `docs/master-bot.md`, `docs/operations.md`; delete `src/commands/chat.mjs`.

- [ ] Failing tests: every command and former subcommand. Run, implement, port existing tests, run, commit.

### Task 7: Verification

- [ ] Full suite in parallel parts, `node docs/dev/check-wiki.mjs`.
- [ ] Live acceptance on the test bots through Telegram Web: private and group panels, picker, hidden reply.
- [ ] Self-review of the branch diff; report.
