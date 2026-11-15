# Agent model and effort: runtime evidence

This is a bounded development check, not a production acceptance report.

- On Windows, local Codex CLI 0.169.0 was launched with an empty temporary `CODEX_HOME`, no API credentials and no model turns. `model/list` returned nine models and the controller's paginated catalog reader accepted the response. The returned entries included model names, supported reasoning efforts and default recommendations. This checks response compatibility, not account access or current production settings.
- The earlier [Codex 0.159.3 model-switch check](archive/runtime-check-results.md#динамическая-смена-модели--2026-10-07) used explicit `effort: low` on two models and subsequently resumed the thread without an explicit effort. It does not establish behavior for every effort, unsupported combination, child agent or deployment.
- Automated tests use a synthetic App Server fixture to check the exact saved pair passed to `turn/start`, a later change and a resumed unresolved setting. These tests do not make real inference requests.

No live model turn, Telegram command, client rendering, or production server acceptance was performed for this change. Verify the supported deployed Codex version and real account in the designated acceptance environment before claiming those results.
