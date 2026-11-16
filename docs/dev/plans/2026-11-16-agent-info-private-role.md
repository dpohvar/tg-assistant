# Private agent role in agent_info

Goal: let an agent verify the current application role associated with another private-chat agent without disclosing that chat's user ID.

- Return `role` on each private-agent result: `owner`, `admin`, `manager`, `user`, or `null` if no role is assigned. Resolve it from the current bot on every call.
- Omit `role` for group, supergroup, and channel agents. Preserve existing same-bot scope, error entries, and the omission of foreign private IDs.
- Cover role changes, owner transfers, revocation, same-bot isolation, and private/public output shapes in controller integration tests; check the tool description.
- Update the agent contract and inter-agent documentation. The role is a snapshot for the bot, not evidence about the origin of text or an additional platform permission.
- Run targeted tests, then the appropriate project test suite; do not commit, push, or deploy without authorization.
