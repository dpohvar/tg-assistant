# Agent Model and Effort Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task. Checkboxes track progress. Do not commit, push or merge without user authorization. Delegation requires explicit authorization.

**Goal:** Let bot administrators select and inspect each agent's model and reasoning effort, with compatible bot defaults and automatic startup repair.

**Architecture:** Persist model/effort pairs in SQLite, temporarily allowing an internally unresolved effort during migration and catalog outages. Use the Codex App Server catalog for model capabilities, startup reconciliation and command validation; submit a single saved pair for each new model turn. Recovery is best effort, repeatable and never blocks service startup solely because the catalog is unavailable.

**Tech Stack:** Node.js >=24.18.1, SQLite (`node:sqlite`), Codex App Server, Telegram Bot API, `node:test`.

**Spec:** [Agent model and reasoning effort](../agent-model-effort-design.md). The user approved the design; the spec describes intended behavior, not an already implemented feature.

## Global Constraints

- Preserve existing local changes. Use an isolated worktree for this substantial change if feasible; follow repository rules and do not commit without authorization.
- Keep controller replies and wiki articles in English. `/agent models`, model and effort administration remain restricted to admin/owner.
- Changes apply next turn, do not interrupt active work and do not clear context. Validate all bulk targets before one atomic write.
- `default` is a target for future agents, never an effort value. No user-facing `runtime` effort exists.
- Default recommendations are catalog metadata, not evidence of effective runtime settings or successful inference.

## Review Focus

1. A later catalog page fails: retain existing values; never repair against a partial catalog (Tasks 1, 3).
2. Startup repair overlaps an administrator's new selection: never overwrite the newer pair with a stale snapshot (Tasks 3, 4).
3. An old database has no effort and the catalog is offline: start the service, retain the old model and attempt the turn without inventing an effort (Tasks 2, 3, 5).
4. Bulk changes involve heterogeneous models, disabled agents and incompatible efforts: reject the whole operation and identify the incompatibility (Task 4).
5. A resumed thread, model change or active turn handles effort differently than expected: verify the actual protocol behavior before implementation; do not promise untested inheritance or inference (Tasks 0, 5, 6).

## Task 0: Verify the runtime contract

**Files:** Read `docs/dev/tools/codex-runtime-check.mjs`, `docs/dev/archive/runtime-check-results.md`, `src/codex/threads.mjs`; add a focused probe under `test/live/` only if an existing probe cannot establish the contract. Record results under `docs/dev/`.

**Interfaces:** Consumes `model/list`, `thread/start`, `thread/resume`, and `turn/start`; produces observed protocol behavior and a documented fallback for unresolved effort, without changing product state.

- [ ] Inspect the schema produced by the deployed supported runtime and probe `model/list` pagination, `supportedReasoningEfforts`, `defaultReasoningEffort`, `isDefault` and empty or absent fields. Record runtime version, account context without secrets, and whether metadata was live or cached.
- [ ] In disposable owned threads, verify explicit effort on successive turns, model and effort change together, resume, and omission of effort with an existing thread. Verify whether a response reports the effective effort; do not infer it from an omitted field. Verify child-agent behavior separately or document it as unverified.
- [ ] Verify that a migrated record with no effort can attempt a turn using its saved model without an explicit effort while the catalog is unavailable. If that cannot be made consistent with the approved design, stop and present the observed limitation rather than inventing a value.
- [ ] Make real inference probes only with the designated test configuration and bounded scope. Record skipped probes and account access failures; they are not proof of production behavior.

## Task 1: Complete catalog and selection logic

**Files:** Modify `src/codex/threads.mjs`; create `src/codex/model-catalog.mjs`; create `test/integration/model-catalog.test.mjs`.

**Interfaces:** `CodexAgent.models(): Promise<Model[]>` returns all visible pages; `selectModelPair(catalog, model, effort)` returns a supported `{ model, effort }` or an unresolved result, without mutating inputs. Catalog entries retain `model`, `supportedReasoningEfforts`, `defaultReasoningEffort`, and `isDefault`.

- [ ] Add tests for multi-page retrieval, repeated/invalid cursors, later-page failure, duplicate names and empty catalogs. A failed or incomplete retrieval rejects as a whole; no partial list reaches reconciliation.
- [ ] Add selection tests: preserve valid pair; replace missing/unsupported effort with the recommended supported one or first supported effort; replace absent model with `isDefault` model or first model, then select its effort. Missing/invalid recommendation is not a supported effort. Empty/malformed capabilities yield unresolved, never a guessed effort.
- [ ] Implement the catalog helper and `models()` pagination with bounded cursor-cycle detection. Run `node --test test/integration/model-catalog.test.mjs`; expect all tests to pass.

## Task 2: Persist pairs and preserve upgrades

**Files:** Create `src/storage/migrations/022.sql`; modify `src/storage/database.mjs`, `src/commands/master.mjs`, `src/main.mjs`; update version assertions in affected integration tests; add tests to `test/integration/migrations.test.mjs` and `test/integration/master.test.mjs`.

**Interfaces:** Add nullable internal `bots.defaultEffort` and `agents.effort`; null means unresolved, never a user-selectable value. `registerBot` accepts optional `defaultEffort`; `ensureAgent` copies both model and effort in the same insert. New and existing bots are resolved by startup/retry logic in Task 3.

- [ ] Test upgrading schema 21: all existing models, agents, disabled state, other data and context survive; efforts start unresolved; reopen is idempotent; newer-schema guard uses version 22. Update existing tests which assert schema version 21.
- [ ] Test new agents copy the bot pair and retain it after bot defaults change; unresolved defaults copy as unresolved. New bot creation through both initial configuration and `/bot add` retains the configured default model until resolution.
- [ ] Implement migration and persistence, including all registration paths. Run `node --test test/integration/migrations.test.mjs test/integration/master.test.mjs`; expect all tests to pass.

## Task 3: Reconcile startup and retry without blocking service

**Files:** Create `src/codex/model-reconcile.mjs`; modify `src/main.mjs`, `src/controller.mjs` as needed for lifecycle; create `test/integration/model-reconcile.test.mjs`.

**Interfaces:** `reconcileModelSettings({ db, models, log }): Promise<{ updated, unresolved }>` fetches one complete catalog before writes and uses `selectModelPair`. A lifecycle-owned retry runs after failure and stops on shutdown.

- [ ] Test startup repair across bots and agents: supported pairs remain; missing models and unsupported or null efforts are replaced according to Task 1; each replacement logs identifiers and old/new settings without credentials or message content.
- [ ] Test offline, empty and malformed catalogs: service startup continues, saved pairs remain unchanged, unresolved values remain null, and a later successful retry resolves them. Failure on page two must not cause replacement from page one.
- [ ] Test concurrency: pause catalog lookup, change a pair through an administrative command, resume lookup; reconciliation must not overwrite the changed pair. Use synchronous transaction and compare original pair before update, or re-read and re-evaluate under the write lock. Run repair before pollers/scheduler can dispatch when catalog is promptly available; retries must not interrupt active turns.
- [ ] Integrate a bounded background retry with no overlapping jobs and cleanup on shutdown. Run `node --test test/integration/model-reconcile.test.mjs`; expect all tests to pass.

## Task 4: Telegram model and effort commands

**Files:** Modify `src/commands/agent.mjs`, `src/commands/help.mjs`, and `src/commands/router.mjs` only as needed; extend `test/integration/command-contract.test.mjs` and relevant help tests.

**Interfaces:** Preserve `/agent model set [target] MODEL`; add optional `EFFORT`, `/agent effort [target]`, `/agent effort set [target] EFFORT`, and enriched `/agent models`. Targets follow the spec and `parseTarget`; use the complete catalog from Task 1.

- [ ] Test current agent, ID, `in CHAT_ID`, `*` and `default` for model/effort reads and writes; existing syntax remains valid. Validate explicit model/effort pairs and retain saved effort when omitted. For unresolved effort and a model-only change, resolve from the new model's catalog recommendation; fail clearly if no usable effort can be determined.
- [ ] Test mass model and effort changes across heterogeneous and disabled agents: an incompatible target causes zero writes; a valid explicit pair updates model and effort together. Reject absent models, unknown efforts and catalog failures without mutation. Report unresolved stored effort honestly in read commands.
- [ ] Test argument parsing against target/model/effort ambiguity using the catalog and actual agent IDs. If more than one parse is valid, reject with a clear usage error rather than select an unintended target. Test admin/owner authorization and rejection for lower roles.
- [ ] Render `/agent models` as one response with each model as a `pre` entity and the recommended supported effort as an `underline` entity; test UTF-16 entity offsets and catalog-controlled text. Inspect the existing 4000-character truncation path: preserve complete entries and communicate truncation if the catalog exceeds a Telegram message limit.
- [ ] Update help strings and run `node --test test/integration/command-contract.test.mjs` plus affected help tests; expect all to pass.

## Task 5: Submit the saved pair to Codex

**Files:** Modify `src/codex/threads.mjs`; extend `test/fixtures/codex-server.mjs` and `test/integration/codex.test.mjs` as needed.

**Interfaces:** Read a single `{ model, effort }` snapshot immediately before each `turn/start`; include explicit effort when resolved and follow the Task 0-verified unresolved behavior otherwise.

- [ ] Test recorded RPC calls for a fresh thread, resumed thread and subsequent turn after a command: the correct saved pair is sent and there is no context deletion. If a command occurs during a turn, the active request retains its original pair and the next turn uses the new pair.
- [ ] Test a migrated unresolved pair with an offline catalog: the saved model is attempted according to Task 0; no fictional effort is stored or displayed. Test concurrent model/effort update cannot produce a mixed pair.
- [ ] Implement the verified protocol integration and run `node --test test/integration/codex.test.mjs`; expect all tests to pass. Record any unsupported behavior discovered by the probe rather than claiming it works.

## Task 6: Documentation and final verification

**Files:** Modify `docs/commands.md`, `docs/agents.md`, `docs/operations.md`, `docs/storage.md` where schema or operations change; update `docs/dev/agent-model-effort-design.md` status and link evidence after implementation.

- [ ] Document command forms, exact target/default semantics, atomic mass errors, catalog recommendations versus saved values, startup repair, offline/deferred behavior and schema version. Keep master-bot command details in `docs/master-bot.md` if affected; do not duplicate its command table.
- [ ] Check examples and links against command handlers and tests. Run `npm test`; report skips or environmental failures precisely. Run focused catalog, migration, command and Codex tests after final changes.
- [ ] Where a designated environment is available, perform a bounded live verification of catalog listing and one effort change across turns, and report separately from automated tests. Verify Telegram rendering only if actually observed in a client.
- [ ] Review the diff for unrelated changes, secrets, regressions and exact command syntax. Report updated wiki articles, verification results and remaining runtime limitations. Do not commit, push or merge unless separately authorized.
