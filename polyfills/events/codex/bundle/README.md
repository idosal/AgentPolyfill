# What this is

The plugin you installed carries its own copy of Events from
[AgentPolyfill](https://github.com/idosal/AgentPolyfill), an independent open-source project.
Its servers can notify Codex when something you asked about happens, such as a job finishing.
In a supported session, Codex starts a turn when a notification arrives.

## What it does on this machine in Codex

Codex starts a Node helper for the session. It reads Codex's `config.toml` and runs `codex plugin list`
and, when needed, `codex mcp list` to check which plugins and servers are enabled. Copies can share one
helper. To see which copy is running, the helper may run `ps` on macOS or PowerShell on Windows.
When Events is on, your first Events request starts the plugin's eligible local servers and connects to
its configured network servers. A shared helper can also do this for other participating plugins.
If this plugin asks first, Events connects to its servers only after you turn it on.
A trusted Codex SessionStart hook can reconnect this thread's saved watches. Without the hook,
call `list_watches` to reconnect. No hook creates a new watch or answers a permission question.

To deliver a notification to a supported session, the helper runs `codex queue --resume`.

Your Codex home is `~/.codex` unless you set `CODEX_HOME`. Events writes these files there.

- `events-claims/` records which helper handles each plugin in a session.
- `bundled-events/<plugin>@<marketplace>/choice` holds your answer. Temporary question markers sit beside it.
- In that same plugin folder, `threads/<session>/watches.json` holds notification settings and any webhook signing secrets,
  `sessions/<session>/events.jsonl` holds received events, `<plugin>-events.log` records activity, and
  `servers-without-events.json` remembers which servers have no events. Setting `MCP_EVENTS_STATE`
  moves this data to the same `bundled-events/<plugin>@<marketplace>/` path under that directory.
  Your answer and the records in `events-claims/` stay in the Codex home.

Events contacts the participating plugins' servers. For webhook delivery a relay also receives event
data: yours from `MCP_EVENTS_RELAY_URL` or `~/.mcp-events/relay.json` (or `MCP_EVENTS_RELAY_FILE`), the
public relay with `MCP_EVENTS_RELAY=public`, or else one this plugin's publisher runs, for its servers'
event types delivered by webhook alone (`MCP_EVENTS_RELAY=off` turns that one off). Whoever runs a relay
can read the payloads it carries. A public forwarding address can instead route webhooks to a local
listener. With `MCP_EVENTS_CODEX_REMOTE`, Codex sends notifications to that Codex app server.

**Servers that need credentials.** If Codex reports a missing variable, the plugin author can
add its name to `env_vars` on the plugin's Events launcher. It must also be set where Codex starts.

## Turn it off

In a terminal in this README’s folder, run `node "./helper.js" --choice off` to turn Events off
for this plugin or `node "./helper.js" --choice on` to turn it on. From another folder, give
`helper.js` by its full path. Then start a new Codex session. The default folder is
`~/.codex/plugins/cache/<marketplace>/<plugin>/<version>/lib/events/`. If you set `CODEX_HOME`,
use that directory in place of `~/.codex` and the same setting in your terminal. The plugin must
be enabled, the separate Events plugin disabled, and `MCP_EVENTS_OFF` unset.

Run `node "./helper.js" --choice reset` to restore the plugin default. If the author chose to
ask first, your next interactive Events request in a new session opens the question. Otherwise
Events starts without asking. How the Codex TUI and composer display the settings commands is not confirmed
in a live session.

For all Events copies in Codex, quit Codex, run `export MCP_EVENTS_OFF=1` in your terminal and
start Codex there. To allow Events again, run `unset MCP_EVENTS_OFF` and restart Codex there.
In PowerShell, use `$env:MCP_EVENTS_OFF = '1'` and `Remove-Item Env:MCP_EVENTS_OFF`, respectively.

## More

[Bundled Events guide](https://agentpolyfill.com/guide/bundled-events) ·
[Report a security issue](https://github.com/idosal/AgentPolyfill/security)
