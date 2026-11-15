# Agent model and reasoning effort

Status: approved design. Command syntax and behavior below are intended for implementation; they are not current behavior. Runtime-specific details must be verified before implementation. The [implementation plan](plans/2026-11-15-agent-model-effort.md) tracks execution.

## Goal and scope

Allow a bot administrator to select a model and a supported reasoning effort for each agent and set defaults for new agents. Keep the existing model commands and their access control. Apply changes to subsequent turns without interrupting active work or resetting context.

The selected approach supports setting the pair together and changing effort independently. Restricting effort changes to model-setting commands was considered less convenient, especially for agents with different models. Effort is always a concrete selection; `default` identifies the target for new agents, not an effort value.

## Commands

- `/agent models` lists each runtime model and its supported efforts, underlining the runtime's recommended effort. The listing comes from the runtime catalog, not a hard-coded list. A recommendation is not necessarily an agent's effective setting.
- `/agent model [AGENT_ID|in CHAT_ID|default]` shows the selected model and stored effort; `/agent effort [AGENT_ID|in CHAT_ID|default]` shows only the stored effort.
- `/agent model set [AGENT_ID|in CHAT_ID|*|default] MODEL [EFFORT]` changes the model and optionally the effort together. Without an effort it retains the target's saved effort and rejects an unsupported combination.
- `/agent effort set [AGENT_ID|in CHAT_ID|*|default] EFFORT` changes only the effort and rejects it if the relevant model does not support it.
- `default` selects settings copied to new agents; changing them does not modify existing agents. No `runtime` or `default` effort value is exposed.
- `*` selects all existing agents, including disabled ones. All target pairs are validated before any change; if any are invalid, the command reports the problem and changes none. The same all-or-nothing rule applies when setting a model and effort together.

The catalog is authoritative for command validation, subject to actual runtime availability. A successful catalog lookup does not guarantee successful inference. Unavailable catalog information must not be treated as proof that a pair is unsupported.

## Startup and migration

On every server startup, validate agent settings and each bot's defaults against the current Codex catalog. Where a stored model exists and supports the stored effort, retain the pair. For a model that exists but has no saved effort (migration), or does not support the saved effort, choose its recommended supported effort; if unavailable, choose the first supported effort. For a missing model, choose the catalog's recommended model, or the first model if no recommendation is available, and choose its effort by the same rule. Persist replacements and report them in the server log. New agents copy the bot's saved default pair.

If the catalog is unavailable, do not prevent the service from starting or overwrite existing pairs on that basis. Retry the check later and attempt to run agents with their saved settings; report individual launch errors. Records migrated without a saved effort require a deferred resolution once the catalog becomes available. Details of handling those records and an empty or incomplete catalog need verification so that no unsupported value is invented and the service remains available.

## Implementation and verification considerations

- Persist effort alongside model for agents and bot defaults; migrate existing data without losing model choices. Read and update each pair atomically, including bulk operations and startup repair.
- Pass the selected effort to Codex with the selected model on subsequent turns. Verify thread start, resume, model changes, effort changes, in-flight turns, subagents and restart behavior against the supported runtime before relying on any protocol semantics.
- Verify `model/list` field names, pagination, missing recommendations, empty effort lists, runtime errors and actual account behavior. Catalog metadata is not proof of inference access.
- Test migration, startup repair, unavailable catalogs and retries, model/effort validation, atomic bulk failures, defaults copied to new agents, permissions and command output. Include a bounded native runtime check where available; distinguish it from automated tests.
- Update `docs/commands.md` and `docs/agents.md`, help text and any affected operational documentation to match the implemented behavior.
