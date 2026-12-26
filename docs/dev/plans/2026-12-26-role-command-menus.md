# Role Command Menus Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every user sees in Telegram exactly the commands their role allows in that chat type, and stale lists are removed.

**Architecture:** A registry describes each command once and feeds both Telegram menus and `/help` section availability. A background service, created in `main.mjs` and injected into the controller, reconciles Telegram scopes with roles and records confirmed personal lists in SQLite. Menus are hints; handlers keep enforcing permissions.

**Tech Stack:** Node.js >=24.18.1, `node:sqlite`, Telegram Bot API, `node:test`. No new dependencies.

**Spec:** [Списки команд по ролям](../role-command-menus-design.md) (approved)

## Global Constraints

- Work in an isolated worktree branched from `main`. Preserve unrelated local files. Commit steps apply only if the user authorizes commits; never push or merge without authorization.
- Command descriptions, wiki and logs are in English.
- Group commands carry `is_ephemeral:true`; private and master commands omit the field.
- Lists are always set without `language_code`. Languages cleaned: `''`, `en`, `ru`.
- Command syntax and permission checks do not change.
- Calls for one bot are sequential; `retryAfter` (seconds) is honored; a failed scope is retried at most once per 10 minutes, except on restart or role change.
- Logs contain bot ID, scope type and error code only.

## Review Focus

Each line has a test in Task 2 or 3.

1. Role removed while Telegram is failing: the old personal list is still tracked and is deleted after restart.
2. Promotion immediately followed by demotion: the final role wins, whatever the queue order.
3. An admin writes many messages in a group: one `setMyCommands`, not one per message.
4. A long `retry_after` or hung request: polling, command handling and other bots continue.
5. Bot removed during synchronization: no unhandled rejection and no rows recreated.

---

### Task 1: Command registry

**Files:**
- Create: `src/commands/registry.mjs`
- Modify: `src/commands/help.mjs:3-48`
- Test: `test/integration/command-registry.test.mjs`

**Interfaces (produces):**
- `COMMANDS`: array of `{command, section, description, private, group}`. `private`/`group` is the minimum role (`'user'`, `'manager'`, `'admin'`), `'anyone'`, or `null` when absent from that chat type. Descriptions come from the current `registration.mjs`.
- `menuFor({master=false, role=null, group=false})` → array of `{command, description, is_ephemeral?}` in registry order.
- `sectionsFor({master=false, role=null, group=false})` → `Set<string>` of help sections.

| Commands | section | private | group |
|---|---|---|---|
| `say` | `say` | null | anyone |
| `help` | null | user | anyone |
| `start` | null | user | null |
| `agent`, `task`, `chat` | same name | user | manager |
| `triggers` | `triggers` | null | manager |
| `rules`, `ws`, `widget` | same name | admin | admin |
| `browse`, `ls`, `cat`, `download`, `upload`, `edit`, `mv`, `rm` | `file` | admin | admin |
| `user`, `owner`, `git`, `temp`, `vault`, `mcp` | same name | admin | null |

Master menu: `help` "Command help", `bot` "Manage child bots", `usage` "Show usage statistics".

- [ ] **Step 1: Write failing tests** asserting `menuFor(...).map(c=>c.command)` as sets:

```js
const FILES=['browse','ls','cat','download','upload','edit','mv','rm'];
const expected=[
  [{role:null},[]],
  [{role:'user'},['help','start','agent','task','chat']],
  [{role:'manager'},['help','start','agent','task','chat']],
  [{role:'admin'},['help','start','agent','task','chat','rules','ws','widget','user','owner','git','temp','vault','mcp',...FILES]],
  [{role:null,group:true},['say','help']],
  [{role:'user',group:true},['say','help']],
  [{role:'manager',group:true},['say','help','agent','task','chat','triggers']],
  [{role:'admin',group:true},['say','help','agent','task','chat','triggers','rules','ws','widget',...FILES]],
  [{master:true},['help','bot','usage']],
];
```

Also assert: `owner` equals `admin`; `is_ephemeral===true` on every group entry and absent elsewhere; every description is 1–256 characters; for every row above `Object.keys(helpSections(options))` as a set equals `sectionsFor(options)`.

- [ ] **Step 2:** `node --test test/integration/command-registry.test.mjs` → FAIL, module not found.
- [ ] **Step 3:** Implement the registry. In `help.mjs`, keep the role-specific syntax strings but take section availability from `sectionsFor` instead of separate role conditions. Output must not change.
- [ ] **Step 4:** `node --test test/integration/command-registry.test.mjs test/integration/help-rules.test.mjs test/integration/command-contract.test.mjs` → PASS.
- [ ] **Step 5:** Commit `refactor: define commands in one registry`.

### Task 2: Storage and synchronization service

**Files:**
- Create: `src/storage/migrations/023.sql`, `src/commands/menus.mjs`
- Modify: `src/storage/database.mjs:20-36` (apply 23, raise the supported version to 23)
- Test: `test/integration/command-menus.test.mjs`; version assertions `22`→`23` in `guest-storage`, `migrations`, `model-effort-storage`, `react-widget-upgrade` and any other test the full suite reports

**Interfaces:**
- Consumes: `menuFor` from Task 1.
- Produces: `createCommandMenus({db, telegram, config, now=Date.now, sleep, onError})` with synchronous, never-throwing methods that enqueue work:
  - `start(botId)`: full reconciliation; reopens a closed bot.
  - `observe(botId, message)`: a message was received.
  - `rolesChanged(botId, userIds)`
  - `joined(botId, chatId)`, `migrated(botId, oldChatId)`
  - `close(botId?)`: abort requests and waits; without an ID, permanently.
  - `idle()` → Promise.
- `sleep(ms, signal)` is injectable. `onError({botId, scope, code})`.

Migration:

```sql
CREATE TABLE command_menus(
  botId TEXT NOT NULL REFERENCES bots ON DELETE CASCADE,
  scope TEXT NOT NULL CHECK(scope IN ('chat','chat_member','group_cleanup')),
  chatId INTEGER NOT NULL,
  userId INTEGER NOT NULL DEFAULT 0,
  hash TEXT,
  PRIMARY KEY(botId,scope,chatId,userId)
);
INSERT INTO schema_migrations VALUES(23);
```

`hash` is the SHA-256 of the confirmed JSON command list, `'done'` for `group_cleanup`, and `NULL` while pending or stale.

**Decided behavior:**
- Broad scopes are not stored and are re-applied on every `start`, because BotFather can change them between restarts. Child: set `all_group_chats` to `menuFor({role:null,group:true})`, delete its `en`/`ru` variants, and delete `default`, `all_private_chats`, `all_chat_administrators` in all three languages. Master: delete all four broad scopes in all three languages, then set scope `chat` for `config.serviceOwnerId`. The master has no `bots` row, so nothing is stored for it.
- `start` order for a child: broad scopes; private lists for the owner and every `roles` user; recorded rows; cleanup of known groups.
- Group cleanup deletes `chat` and `chat_administrators` in all three languages, once per group.
- A personal list is computed from the current role when its job runs, not when it is enqueued. Jobs for the same scope coalesce.
- Private target: any role. Group target: manager or higher. Otherwise the target is absent: call `deleteMyCommands` and remove the row, but only if a row exists.
- Write the row with `hash=NULL` before calling Telegram; store the hash after confirmation. A matching hash makes no call.
- `observe` ignores `sender_chat`, missing `from`, channels, and groups absent from `chats`.
- For a group absent from `chats`, make no calls: set affected rows to `NULL` and leave them. `joined` sets all rows of that chat to `NULL`, then reconciles them and the cleanup. `migrated` deletes rows of the old ID.
- With `retryAfter`, wait that long and repeat the same call, at most 3 attempts. Any other error fails only that scope.
- The 10-minute cooldown is in memory. A `chat not found` error on a private list does not start it, so the user's first message succeeds.
- Requests receive an `AbortSignal` that `close` aborts. After any await, do not write rows if the bot is closed or gone.

- [ ] **Step 1: Write failing tests** with an in-memory database and a fake Telegram that keeps a map of scope+language → commands:
  - `start clears stale broad lists`: seed `default` and `all_private_chats/ru`; afterwards only `all_group_chats` without language remains and contains `say`, `help`.
  - `start sets private lists for owner and role users`: each equals `menuFor({role})`.
  - `group list appears after the first message`: none after `start`; present after `observe`; 20 further `observe` calls add 0 API calls.
  - `anonymous, channel and unknown-group messages make no calls`.
  - `group cleanup runs once`: seeded `chat/ru` is deleted; a second service on the same DB makes no `chat` or `chat_administrators` calls for that group.
  - `demotion removes recorded lists`: admin→user deletes the group list and shrinks the private one; removing the role deletes both.
  - `failed demotion is completed after restart`: reject deletes, change the role, create a new service, `start` → list gone, row gone.
  - `last role wins`: hold the first request; promote, then demote; after release no group list remains.
  - `one failing scope does not stop others`, and `onError` receives only `botId`, `scope`, `code`.
  - `cooldown`: a second `observe` at +9:59 makes no call, at +10:00 makes one; `rolesChanged` ignores the cooldown.
  - `private chat not found retries on first message`.
  - `retry_after 7`: `sleep` receives 7000 and the same call repeats; another bot finishes while this one waits.
  - `rejoin and migration` follow the rules above.
  - `bot removal during a request`: `close`, delete the bot, release the request; `idle()` resolves and `command_menus` is empty.
  - `master`: the owner's list is `help`, `bot`, `usage`; no rows are stored.
- [ ] **Step 2:** `node --test test/integration/command-menus.test.mjs` → FAIL, module not found.
- [ ] **Step 3:** Add the migration and implement `createCommandMenus` with one promise chain per bot.
- [ ] **Step 4:** Update version assertions; run the new file and `migrations.test.mjs` → PASS.
- [ ] **Step 5:** Commit `feat: reconcile command menus by role`.

### Task 3: Runtime integration

**Files:**
- Modify: `src/main.mjs:17,56-62`, `src/controller.mjs` (`createController` options, `receive`, `my_chat_member`, migration, `createCommands`/`createMaster` calls), `src/commands/router.mjs` (`/owner set`), `src/commands/administrative.mjs:200-206`, `src/commands/master.mjs:24`
- Delete: `src/commands/registration.mjs`
- Create: `test/helpers/group-menu.mjs`
- Modify: `test/manual/agent-control-telegram.mjs`, `browse-acceptance.mjs`, `ephemeral-command-acceptance.mjs`, `test/integration/ephemeral-commands.test.mjs:70-86`
- Test: `test/integration/command-menus-controller.test.mjs`

**Interfaces:**
- Consumes: the service from Task 2.
- Produces: optional `commandMenus` in `createController`, defaulting to no-op methods so existing tests see no extra Telegram calls; `rolesChanged(botId,userIds)` dependency for commands and master; test helper `registerGroupCommands({telegram,botId})`, which sets the full admin group menu in the two broad group scopes the manual harnesses back up and restore.

**Wiring:**
- `main.mjs`: create the service and pass it in. `startBot` starts the poller first, then calls `menus.start(botId)` without awaiting. `onBotRemoved` calls `menus.close(botId)` before removing the poller. Signals call `menus.close()`; await `menus.idle()` before `db.close()`. Log `command_menu_failed BOT SCOPE CODE`.
- `receive`: call `observe` for `update.message` after the private-role and deletion checks and before `commands.handle`.
- `my_chat_member`: call `joined` after `saveChat` for an authorized addition. Call `migrated` after `db.migrateChat`.
- Role commands: call `rolesChanged` after the database change commits; ownership changes pass the old and new owner.

- [ ] **Step 1: Write failing tests** with a recording `commandMenus`:
  - `/user set 7 manager` → `['b',[7]]`; `/user delete 7` → `['b',[7]]`; a rejected change → no call.
  - `/owner set 7` and master `/bot owner set @test 7` → both owners; transfer to self → no call.
  - Ordinary and ephemeral group messages → one `observe` each; an unauthorized private message → none.
  - Authorized `my_chat_member` → `joined`; unauthorized → none; group migration → `migrated` with the old ID.
  - With the real service and a never-resolving Telegram menu request, `/agent status` still gets its reply.
- [ ] **Step 2:** `node --test test/integration/command-menus-controller.test.mjs` → FAIL, no recorded calls.
- [ ] **Step 3:** Wire the service, remove `registration.mjs`, move harness imports to the helper, and drop the two old registration tests now covered by Tasks 1–2.
- [ ] **Step 4:** Run the new test and `node --check` on each changed manual harness → PASS. `grep -rn "commands/registration" src test` → no output.
- [ ] **Step 5:** Commit `feat: keep command menus current`.

### Task 4: Read-only inspector, wiki and final verification

**Files:**
- Create: `test/manual/command-menus-inspect.mjs`
- Modify: `docs/commands.md`, `docs/master-bot.md`, `docs/storage.md:16`, `docs/operations.md:76,181`, `docs/dev/index.md`, `docs/dev/role-command-menus-design.md` (status)
- Test: `test/integration/command-menus-inspect.test.mjs`

**Interfaces (produces):** `inspectMenus({sql, telegram, serviceOwnerId})` → array of `{botId, scope, chatId?, userId?, language, commands}` for non-empty lists, or `{…, error}` with the error code. CLI: `node test/manual/command-menus-inspect.mjs CONFIG`, one JSON line per result.

The script opens SQLite with `readOnly:true`, never calls `openDatabase` (it must not migrate), works on schema 22 and 23, and calls only `getMyCommands`. It checks the four broad scopes, `chat` and `chat_administrators` for known groups, private `chat` for role users and, on schema 23, recorded `chat_member` rows, in all three languages. Token lookup matches `main.mjs`. Output never contains tokens or file paths.

- [ ] **Step 1: Write failing tests**: a schema 22 fixture reports a seeded stale `chat/ru` list; a schema 23 fixture also reports a `chat_member` list; every recorded method is `getMyCommands`; a failed scope reports its code and the scan continues.
- [ ] **Step 2:** `node --test test/integration/command-menus-inspect.test.mjs` → FAIL, module not found.
- [ ] **Step 3:** Implement the script with an exported function and a CLI entry guard.
- [ ] **Step 4:** Run the test → PASS.
- [ ] **Step 5:** Update the wiki: role-based lists and first-message behavior in groups; master menu; schema 23 and the new table; background registration, `command_menu_failed`, BotFather lists being replaced, and the inspector command. Fix the outdated "current schema is 16" line.
- [ ] **Step 6:** Run `npm test` → 0 failures, and `node docs/dev/check-wiki.mjs` in the clean worktree → no errors. The Wordle UI test stays disabled: the widget engine is unchanged.
- [ ] **Step 7:** Commit `docs: describe role-based command menus`.
- [ ] **Step 8: Live acceptance, only with the user's go-ahead.** Run the inspector against the running installation before upgrading and record which scope held the stale list. After the upgrade, run it again and check in Telegram: private chat and group, with and without a role, then a demotion.
