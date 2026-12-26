# Agent and Task Panels Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Executed inline in one session with one final whole-branch review.

**Goal:** Replace the `/agent` and `/task` text subcommands with interactive panels and stop large Codex sessions from failing after a restart.

**Architecture:** `src/panels/host.mjs` owns sessions, button binding, redraw, delivery, expiry and operations, extracted from `src/browse/service.mjs`. `src/panels/control.mjs` owns one agent/task panel per user and bot: navigation, permissions, confirmations and actions. `src/panels/views.mjs` renders screens without effects.

**Tech Stack:** Node.js ESM, node:sqlite, node:test, Telegram rich messages. No new dependency.

**Spec:** [Agent and task panels](../agent-task-panels-design.md)

## Global Constraints

- Controller replies and labels are in English; user-supplied names stay unchanged.
- Roles stay as they are: `user` in private and `manager` in groups for the current chat; `admin`/`owner` for models, context usage, compaction, inter-agent messages and other chats. Check on every press and again before the effect.
- `Turn off`, `Clear`, `Delete` and every mass action need `Confirm`; a mass action touches only the set shown at confirmation.
- Old subcommands have no effect: they open the panel with a hint.
- Existing `/browse` tests pass without changed expectations.
- `thread/resume` waits 300000 ms; every other request keeps 30000 ms.

## Review Focus

- A role removed while the panel is open: neither a button nor a pending confirmation has an effect.
- An agent, chat or task that disappears while its screen is open: a clear status, not a dead panel.
- A failing or slow model catalog: the card opens and the other controls work.
- Two quick presses on one button: one effect.
- Names or task text with markup, emoji or great length: shown literally, within Telegram limits.

## Tasks

### Task 1: Codex session opening and failure texts

**Files:** `src/codex/threads.mjs`, `src/controller.mjs`; tests `test/integration/codex-control.test.mjs`, `test/integration/agent-failure-text.test.mjs`.

- [ ] Failing tests: resume passes `excludeTurns:true` and 300000, start passes neither; a failed run sends `The agent could not respond. Waiting messages were dropped; please send them again.`; a `thread/resume` timeout sends `The agent's saved session took too long to open. Waiting messages were dropped; please send them again.`
- [ ] Implement; translate the context-reset failure and the scheduled-task failure notice; the latter offers `/task TASK_ID`.
- [ ] Run, commit.

### Task 2: Panel host

**Files:** create `src/panels/host.mjs`; modify `src/browse/service.mjs`; test `test/integration/panel-host.test.mjs`.

**Produces:** `createPanelHost({db,telegram,now,onError,prefix,name,command,authorize,draw,act,errorText,onDispose,onDelivered,onRejected})` → `{open(botId,message,{create,prepare}),callback(botId,cb),publish(s),operation(s,status,fn),say(s,cb,text),assert(s),find(botId,userId),track,close(botId),idle}`.

- [ ] Failing test for the host with a minimal section; then extract; browse tests stay green unchanged; commit.

### Task 3: Agent settings

**Files:** create `src/agents/settings.mjs`; test `test/integration/agent-settings.test.mjs`.

**Produces:** `changeModel({db,botId,catalog,agentIds|useDefault,model})` → `{changed,adjusted}` and `changeEffort({db,botId,catalog,agentIds|useDefault,effort})` → `{changed}`. Both are atomic. An unsupported effort falls back to the model's recommended one and counts as `adjusted`.

### Task 4: Control panel

**Files:** create `src/panels/control.mjs`, `src/panels/views.mjs`; test `test/integration/control-panel.test.mjs` with `test/helpers/panel.mjs`.

**Produces:** `createControlPanel(deps)` → `{open(botId,message,{section,target,hint}),callback,close,idle}`.

- [ ] Failing tests per screen, role, confirmation, race and Review Focus line; implement; commit.

### Task 5: Commands, help and wiring

**Files:** `src/commands/{agent,task,router,help,registry}.mjs`, `src/controller.mjs`, delete unused formatters; port tests that used the old text subcommands.

- [ ] Failing tests: `/agent`, `/agent ID`, `/task`, `/task ID`, old subcommands without effect, help forms; implement; whole suite; commit.

### Task 6: Wiki

**Files:** `docs/{commands,agent-control,agents,scheduler,operations,security,storage}.md`, `docs/dev/index.md`, design status.

- [ ] Update, run `node docs/dev/check-wiki.mjs`, commit.
