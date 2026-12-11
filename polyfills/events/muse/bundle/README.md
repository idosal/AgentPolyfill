## What this is

This is Events from AgentPolyfill, an [independent open-source project](https://github.com/idosal/AgentPolyfill).
The plugin that contains this folder carries its own copy. Installing the plugin installs Events with it.
Its servers can notify Muse Code. An alert can wake an idle session once Muse connects its monitor and you approve the watch. Muse requires shell tools for that connection. If its shell policy blocks the watch, start Muse without `--disable-shell` and ask for the alert again.
Recurring notifications arrive with your next message.

## What it does on this machine in Muse Code

Muse starts a Node process to discover tools. It runs short Node commands when you submit a prompt, when you read an alert notice, when a tool fails and when a turn finishes. These commands need Node 22.13 or later with SQLite. They call Muse to check installed plugins, permissions and sessions. A serving process runs a worker for each participating plugin.
It starts local servers or connects to remote ones to discover events and receive notifications.
An attached monitor listens on this machine. Each subscription needs your approval.

For webhook delivery you can choose a relay in the plugin’s Events settings
(`MCP_EVENTS_RELAY_URL`, a private `relay.json`, or `MCP_EVENTS_RELAY=public` for the public relay).
With `MCP_EVENTS_PUBLIC_URL`, it can listen locally for your own forwarder. The publisher can also
name a relay it runs, used only for this plugin’s servers, only for event types they deliver by
webhook alone, and only when you chose none of your own. `MCP_EVENTS_RELAY=off` turns it off.
Whoever runs a relay can read the event payloads it carries. A webhook subscription also needs a
connection that carries your credentials, and a Muse plugin cannot declare any for its servers, so
their webhook-only event types cannot be watched here.

The default data folder is `~/.local/share/muse/plugins/data/<plugin>/mcp-events/`.
It holds your answer in `bundle-choice`, subscriptions, recent events, cursors, approvals,
a log and session locks. Copies coordinate in `~/.local/share/muse/events-claims/`.
If set, `$XDG_DATA_HOME` replaces `~/.local/share`.

If the copy cannot read the workspace server settings or confirm its plugin with Muse, it offers no tools. Its prompt hook shows the reason once in a session and the server writes it to stderr. Where the organisation's Muse policy is what the copy cannot confirm, the hook stays quiet at ordinary prompts. Type `events help` to see what to check.

## Turn it off

In Muse Code, type `turn off events for <plugin>` or `turn on events for <plugin>`
using the plugin’s ID, then open a new session. Type `events help` to see the names and phrases.
A plugin that asks first shows one notice instead of starting. Events stays off until you
type `turn on events for <plugin>`, and `not now for <plugin>` keeps it off.

Use the spelling in `events help`. A final period belongs to a matching plugin ID
first, so `turn off events for alpha.` selects `alpha.` when both `alpha` and `alpha.` are installed.

For any copy, set `"MCP_EVENTS_OFF": "1"` in its data folder’s `settings.json`.
For every copy, set that key in `~/.local/share/muse/plugins/data/mcp-event-monitor/settings.json`.
Create the file with `{"MCP_EVENTS_OFF":"1"}` if needed. Remove that key to enable Events
again and open a new session. Your saved answer still applies.

## More

[Bundled Events guide](https://agentpolyfill.com/guide/bundled-events) · [Report a security issue](https://github.com/idosal/AgentPolyfill/security)
