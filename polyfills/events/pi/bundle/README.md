## What this is

This is Events from AgentPolyfill, an [independent open-source project](https://github.com/idosal/AgentPolyfill).
The Pi plugin containing this folder carries its own copy. It comes with that plugin in one install.
Its servers can notify Pi, which starts a turn in the session that requested the notification.

## What it does on this machine in Pi

Events runs inside Pi. Once enabled, it can start the plugin’s local server commands or
connect to its remote servers to discover events or resume subscriptions. A server setting
beginning with `!` can run a shell command to get a header or environment value.
Pi asks before starting a new subscription. Plugins that carry Events share one service:
the newest copy serves their servers, and the copy Pi loads first keeps the answers and
handles `events preference`.

Pi keeps the setup answer in `~/.pi/agent/mcp-events-choices/<plugin hash>/choice`.
Subscriptions, cursors, recent events and logs are under
`~/.pi/agent/mcp-events/bundled/<plugin hash>/`. Session notification counts are in
`~/.pi/agent/mcp-events/bundled/wake/`. The hash identifies the package and its location.
`PI_CODING_AGENT_DIR` replaces `~/.pi/agent`. `MCP_EVENTS_STATE` can move the
`mcp-events` folder independently of the setup answer.

Normally Events contacts only the participating plugins’ own servers.
For webhook delivery you can choose a relay with `MCP_EVENTS_RELAY_URL`, a relay settings
file (normally `~/.mcp-events/relay.json`), or `MCP_EVENTS_RELAY=public` for the public relay.
With `MCP_EVENTS_PUBLIC_URL` it can listen locally for your own forwarder.

This plugin can name a relay its publisher runs in `bundle.json`. Pi uses it only for this
plugin’s servers and only for event types they deliver by webhook alone. Your own relay or
forwarder, or `MCP_EVENTS_RELAY=public`, takes precedence. `MCP_EVENTS_RELAY=off` disables
the plugin’s relay. Whoever runs it can read the event payloads it carries.

## Turn it off

Type `events preference <package>` in Pi, using the plugin’s package name.
Typing `events preference` alone lists the names it accepts.
Choose **Not now** to turn Events off for that plugin, or **Turn on** to enable it.
Closing the dialog changes nothing.
The choice applies to this session and future starts, including when another copy serves the plugin.

For all copies, start Pi with `MCP_EVENTS_OFF=1 pi`. Pi then has no `events preference`.
To enable them again, unset `MCP_EVENTS_OFF` and restart Pi. Your saved answers still apply.

## More

[Bundled Events guide](https://agentpolyfill.com/guide/bundled-events) · [Report a security issue](https://github.com/idosal/AgentPolyfill/security)
