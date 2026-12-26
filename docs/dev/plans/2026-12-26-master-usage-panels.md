# Master bot and usage panels Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. The user chose inline execution in this session.

**Goal:** Turn `/bot` and `/usage` of the master bot into panels, measure usage with marks stored inside Telegram messages, and add token replacement.

**Architecture:** `src/panels/master.mjs` owns one `createPanelHost` session for both commands. Registration operations stay in `src/commands/master.mjs` as plain functions. Marks are independent messages handled without a session by `src/usage/mark.mjs`.

**Tech Stack:** Node.js ESM, `node:sqlite`, `node:test`, Telegram Bot API 10.5. No schema change.

**Spec:** [master-usage-panels-design.md](../master-usage-panels-design.md)

## Global Constraints

- Controller text and wiki in English. Access only for `serviceOwnerId` in the private master chat, checked at every press.
- Tokens never reach output or logs; their command is deleted before a panel opens.
- Former subcommands never take effect. Only `/bot add` and `/bot token` act as commands.
- A mark is accepted only from an own, not forwarded message with exactly one valid link.
- Merge, server update and push only on the user's command.

## Review Focus

1. A mark with a damaged, foreign, forwarded or duplicated link must fail as a whole.
2. A callback without message content must lead to the reply path, not to a wrong comparison.
3. A deletion answer for one bot must not delete another after navigation or re-registration.
4. A failed token replacement must keep the old token file byte for byte.
5. A slow or revoked child token must not delay or break its card.

### Task 1: Usage data and marks

**Files:** modify `src/storage/usage.mjs`; create `src/usage/mark.mjs`, `test/integration/usage-mark.test.mjs`; extend `test/integration/usage-storage.test.mjs`.

**Produces:** store `summary(period,now)`→rows `{telegramId,username,removed,startedAt,counters}`, `history(id,period,now)`→`[{slot,counters,inProgress}]`; `createMarks({db,telegram,config,now})` with `send(chatId)`, `reply(message)`, `callback(cb)`; `encodeMark`, `readMark`, `compareMark`.

- [ ] Failing tests for windows, sums, round trip, new and reset bots, invalid marks. Run, implement, run, commit.

### Task 2: Master operations and panel

**Files:** rewrite `src/commands/master.mjs`; create `src/panels/{master,usage}.mjs`, `test/integration/master-panel.test.mjs`; modify `src/panels/{host,input}.mjs`, `src/commands/{router,registry,help,arguments}.mjs`, `src/controller.mjs`, `src/main.mjs`; delete `src/commands/usage.mjs` and its test.

**Produces:** `createMaster(...)`→`{add,replaceToken,setOwner,remove}`; `createMasterPanel(...)`→`{open,receive,callback,close,idle}`; `createPanelHost({selfId})`.

- [ ] Failing tests for access, lists, cards, owner, deletion, tokens, former commands and usage screens. Run, implement, run, commit.

### Task 3: Menu log, wiki, verification

**Files:** modify `src/commands/menus.mjs`, `test/integration/command-menus.test.mjs`, `docs/{master-bot,operations,storage}.md`, design status.

- [ ] Failing test: `chat not found` for an unopened private chat is not reported, other errors are. Implement, update the wiki, run the full suite and wiki check.
- [ ] Live check with a test master and a test child, self-review, fixes, commit.
