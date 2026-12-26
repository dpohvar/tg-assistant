# Master bot

[Wiki home](index.md) · [Child bot commands](commands.md) · [Operations](operations.md)

The master bot manages child registrations. It has no conversational agent. Only the configured `serviceOwnerId` may use it, in a private Telegram chat; messages elsewhere or from other users are ignored. The master token is configured at startup, separately from child tokens. See [Architecture](architecture.md), [Storage](storage.md), and [Security](security.md).

## Commands

| Command | Result |
|---|---|
| `/help`, `/help bot`, `/help usage` | English command help |
| `/bot` | Panel with the registered child bots |
| `/bot @BotName` | Card of one bot |
| `/bot add TOKEN [OWNER_ID]` | Register a child bot and assign its application owner |
| `/bot token TOKEN` | Replace the token of a registered bot |
| `/usage` | Panel that compares the usage of all bots |
| `/usage @BotName` | Usage of one bot |

Bot lookup is case-insensitive and accepts a name with or without `@`. Argument formatting and errors follow the [command syntax](commands.md#syntax-formatting-and-help); no pre blocks are accepted here.

`/bot` and `/usage` share one panel. It works like the [child-bot panels](commands.md): a new command replaces the previous panel, buttons act only in the latest view, and an idle panel expires after one hour or a restart. Access is checked at every press.

Former subcommands (`/bot list`, `info`, `owner`, `owner set`, `delete`, `/usage all`, `/usage @BotName days`) change nothing: they open the matching screen.

The service owner's Telegram command menu lists `/help`, `/bot` and `/usage`; other users get no list from the master. It is refreshed at startup.

## Bot cards

The list is sorted by username, ten bots per page, with the owner and the number of chats. A card shows the profile name, username, numeric Telegram bot ID, owner, token state, connected chats, and enabled and disabled agents. The token state comes from `getMe` after the card opens: `works`, `rejected by Telegram`, or `not checked` when Telegram did not answer within ten seconds. Token values are never shown.

## Inline preview fallback

The master's Telegram profile photo is the fallback for a child bot without an available avatar in the first [inline drum](inline.md#pagination-and-lifetime) item. Set it using Telegram's normal bot profile controls; no controller command or photo message is required. Each child obtains the master's profile photo through its own token, without downloading or reuploading it. An available child avatar takes priority. If neither profile photo is available, the ordinary drum remains usable with the known Desktop preview limitation. Profile changes can take up to five minutes to appear because lookups are cached. Sending a photo to the master does not configure this fallback.

## Registration and ownership

Create a Telegram bot and obtain its token through BotFather, then send `/bot add TOKEN [OWNER_ID]` to the master. The controller validates token syntax and probes `getMe`. The master itself and already registered bots cannot be registered as children. Without `OWNER_ID`, the command sender becomes owner. Owner IDs must be positive safe integers; prior child-bot authorization is not required. After registration the card of the new bot opens.

Registration creates a separate bot directory and controller records, stores its token outside the wiki with restrictive permissions, and starts its Telegram poller. Set rules and authorize users through the child bot's [commands](commands.md). Chat connection and passive/active behavior are documented in [Channels and discussions](channels-and-discussions.md) and [Agents](agents.md).

**Change owner** in the card asks to choose a person with the Telegram picker or to reply with a numeric user ID, and then for **Confirm**. It also accepts a person who is not authorized in the child yet. This differs from **Transfer ownership** in the child's [`/owner`](commands.md#ownership), which requires the new owner to be authorized already. The old owner becomes admin, and the menus of both people in the child bot are [updated](commands.md#command-menus). Other bot data and agent contexts remain. Ownership here is application ownership, not a BotFather transfer.

### Tokens

Tokens are entered only by command, never by reply. The controller deletes a message with `/bot add` or `/bot token` before the card opens, also when the command fails; if Telegram refuses, the bot asks you to delete it yourself. Deletion cannot erase copies already held by clients. Tokens are never given to agents and do not appear in replies or logs.

`/bot token TOKEN` recognizes the bot by the token itself, using `getMe`. The token of an unregistered bot or of the master is rejected, and the saved token stays. A valid token atomically replaces the saved file. Its data, settings and agents do not change and no restart is needed: polling picks up the new token at its next request, normally within a minute. The master's own token is changed only in its [configured file](operations.md#configuration-and-authentication).

```text
/bot add 123456789:TOKEN
/bot token 123456789:TOKEN
```

## Deletion

**Delete** in the card describes the losses and offers two forms: **Keep files** leaves the wiki and the Git repository on disk, **Delete everything** removes the entire bot directory. Both then ask to reply with the numeric Telegram bot ID. Any other answer deletes nothing. The request closes when you leave the screen or open another panel.

Deletion first stops the poller. It removes the bot's database records, token and Git credential files, rules, registered generated-image sources and `.temp`. It does not delete the Telegram bot in BotFather. Retained files do not preserve the removed conversations, agents, notes, schedules or settings. Take a [backup](operations.md#backups-and-restoration) before deletion if those data must remain recoverable. Both forms retain numerical usage statistics.

Controller command replies and errors are in English. User-supplied content retains its original language.

## Usage statistics

Usage is collected from Codex notifications and attributed to the stable Telegram bot ID, including native subagents. Removed bots remain with a `(removed)` mark; re-registering the same Telegram bot continues its totals.

The panel opens on `7d` and compares all bots over one period:

| Period | Window |
|---|---|
| `24h` | Current UTC hour and 23 preceding hours |
| `7d`, `30d` | Current UTC day and 6 or 29 preceding days |
| `12m` | Current month and 11 preceding months |
| `All` | Everything since collection started; the date is shown |

`New in` is input without cached tokens, and bots are sorted by it. `Cached` is the cached share of all input. `Images` counts native generation starts, including failed attempts. Bots without usage in the period are only counted below the table; `Total` covers all pages.

Open a bot to see exact numbers: new, cached and all input, output, reasoning tokens inside the output, image starts and the total bytes of successful native files. Bars show new input by hour, day, month or, for `All`, year. Empty buckets are omitted and the current one is marked `in progress`.

Reusing, copying, exporting or sending an image does not count as another generation. A missing or unreadable generated file contributes no bytes. These numbers do not measure API prices, subscription credits, local CPU usage or every external tool's cost. Usage per chat is not recorded.

Collection does not reconstruct earlier history: existing sessions seed their baseline when it begins. Counters update when Codex reports them, not continuously during an unreported model operation. Resume replays and repeated notifications are deduplicated with durable thread/item records. A transport crash can lose unreported expense; compaction's own consumption is not fully exposed by the tested runtime. See [storage](storage.md#usage-accounting) for persistence and retention.

### Usage marks

**Set mark** sends a separate message that remembers the current lifetime counters of all bots. **Update** under it shows what each bot used since then. Set as many marks as you need, for example one per task; removing the message removes the mark.

The counters are stored only in that message, in the address of an invisible link, and not on the server. A mark therefore survives restarts, and an open panel is not needed. A bot registered later counts from zero. Renamed and removed bots are matched by ID. If a counter decreased, for example after restoring an old database, that bot is listed as `Counters reset` and left out of `Total`.

If Telegram does not send the content of an old mark with a press, reply to the mark with `/usage`: the bot sends a new message with the same mark. Only an unforwarded message of this master works. The link address contains bot IDs and token counts, so keep in mind that forwarding a mark shares them.

**Delete** removes the message. When Telegram refuses, for example because of its age, the bot replaces it with `Mark deleted.`.
