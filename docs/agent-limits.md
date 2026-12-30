# Subscription limits and context load

GitHuman shows how much of a subscription the open agents have used, and how full
the context window of each chat is (ADR 0123).

## Subscription limits

The **Subscription limits** widget in the window panel (in the header on a narrow
screen) lists the limit windows of each agent: the used share, the reset time and
the time of the last check. The badge counts agents with a used-up limit.
A Codex spending cap also counts when Codex reports that it has been reached.

| Agent | Source |
|---|---|
| Claude Code | `claude -p /usage --output-format json` |
| Codex | `codex app-server`, method `account/rateLimits/read` |
| OpenCode | `opencode api --standalone get /api/experimental/usage/limits` |
| Cursor, pi | No documented source, so the widget does not list them. |

The check applies to the presets `claude`, `codex` and `opencode`. It uses no tokens. The server
starts the installed CLI from `PATH` without a shell, with the environment of the
preset and in the home directory, so project settings are not loaded. The Claude
check also turns off tools, user hooks and MCP servers. An override of the preset command
does not change the command of the check.

The first check starts with the first session of an agent. The next checks run every
five minutes and after a response, but at most once a minute; opening another chat
repeats a failed check. The checks stop one
minute after the last session of the agent closes. Validator and wiki sessions count
too; the short sessions that read the model list do not.

An error, a timeout (30 seconds) or an unknown format shows **No information**. Old
numbers are not kept, because they would look current. The text of the Claude command
can change between versions; then the parser needs an update. For OpenCode, GitHuman shows the 5-hour, weekly and monthly meters of the Go plan.
Without a signed-in Go plan it shows **No information**. Console budgets are not
shown. The route is experimental and can change between versions.

The OpenCode answer contains the workspace ID and name. The Codex answer also
contains an account ID. GitHuman does not store these values, log them or send them to the browser.

`GET /api/agent/limits` returns the current values. The `agent-limits:changed` event
on `GET /api/events` announces a new answer. The values live in memory only.

## Context load and response usage

The button under the message input shows the context load that the agent reported
last. Its menu also shows the tokens and cost of the last response, as the
[task journal](task-journal.md#response-usage) stores them, and the subscription
limits of the agent of this chat. The button is hidden until
the agent reports something. A dash in place of the ring means the context load
is unknown. During a handoff, the same button is available in the read-only chat
banner. Clearing the chat resets the values.
