## What this is

Events from AgentPolyfill, an independent open-source project
(https://github.com/idosal/AgentPolyfill), comes inside the plugin that contains
this folder. It lets that plugin's servers notify Copilot, which starts a turn
in the session when they do. Installing the plugin supplies its own copy.

## What it does on this machine in Copilot CLI

With experimental mode on, Copilot can ask permission to launch two extensions.
One checks which plugins are installed. The other serves Events while the session
is open. The first exits when its check is done, and Copilot CLI 1.0.121 then
lists it as `failed`. Events is working while the second is running.
One copy can do that work for several plugins that carry Events.
If the plugin asks to turn Events on, you can choose Not now or Turn on.
Without experimental mode neither extension loads or shows a notice.
The plugin's own server still works.

When you use Events, or resume a session with notifications set up, the serving
copy connects to the participating plugins' own servers. For a local server it
starts another copy of that server.
Webhook delivery can also contact a relay you set in `MCP_EVENTS_RELAY_URL` or
`~/.mcp-events/relay.json` (or `MCP_EVENTS_RELAY_FILE`). `MCP_EVENTS_RELAY=public`
opts into the public relay. A configured direct webhook receiver listens locally.

A plugin can name a relay its publisher runs. Only that plugin's servers use it,
and only for event types they deliver by webhook alone. Your own relay or
forwarder, or the public relay you select with `MCP_EVENTS_RELAY=public`, takes
precedence. `MCP_EVENTS_RELAY=off` turns off the plugin's relay. Whoever runs
it can read the event payloads it carries.

Under `~/.copilot/` (or `COPILOT_HOME`), `events-choices/` holds answers,
`events-notices/` remembers which plugins have reported an unavailable question,
`events-start/` holds temporary startup files, `events-claims/` and `events-locks/`
coordinate copies, `events-mounts/` identifies folders loaded for an open session,
and `events-wake/` holds session counts. Under `bundled-events/<plugin key>/`
you'll find `mcp-events.log`, `servers-without-events.json`, notification settings,
cursors and webhook keys in `threads/<session>/`, and received events in
`sessions/<session>/`. `MCP_EVENTS_STATE` can move the `bundled-events/` folder.
Windows uses PowerShell for permission checks. Operation on Windows is
unconfirmed in a live Copilot session.

Copilot uses `events-start` to pass the installed plugin list to the copy. On macOS and Linux,
the copy sets this directory to `0700` if you own it and other users can only read or
traverse it. On macOS it must also have no access control list. If it cannot verify the
directory, the copy stays off and gives the reason in the session and on stderr. Running
`node choice.mjs on` in the installed copy also shows the directory problem.

## Turn it off

In this folder, run `node choice.mjs off` to turn Events off for this plugin
or `node choice.mjs on` to turn it on. This works even before a plugin asks.
Run `node choice.mjs reset` to restore the plugin's default.
The command needs Copilot CLI and Node 22.13 or
newer with SQLite. It briefly starts Copilot to look up installed plugins.
For a folder opened with `--plugin-dir`, keep that Copilot terminal open while
running the command. Restart each open session after changing an answer.

To turn off every Events copy, run `export MCP_EVENTS_OFF=1` (PowerShell:
`$env:MCP_EVENTS_OFF='1'`). Restart Copilot from that environment with
`copilot --experimental`. To turn Events back on, run `unset MCP_EVENTS_OFF`
(PowerShell: `Remove-Item Env:MCP_EVENTS_OFF`) and restart Copilot.
Each plugin keeps its own answer.

## More

Guide: https://agentpolyfill.com/guide/bundled-events
Security reports: https://github.com/idosal/AgentPolyfill/security
