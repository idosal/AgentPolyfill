## What this is

This plugin includes Events from [AgentPolyfill](https://github.com/idosal/AgentPolyfill),
an independent open-source project. Its servers can notify Claude Code, which then
starts a turn in the session. This folder is the plugin’s own copy, included when you installed it.

## What it does on this machine in Claude Code

At session start, the copy runs `claude plugin list --json` to find installed plugins.
An enabled standalone Events plugin takes precedence. Some plugins ask before first use.
Enabled copies can share one set of tools. A short-lived process coordinates which
copy runs the helper for each plugin. Each helper uses only that plugin’s servers.

The helper starts in an attended session or when Claude calls an Events tool.
It runs on Node 20 or newer, or Bun. If neither is available on PATH, the copy can
start your interactive login shell to look for them, running your shell startup files.
The helper listens on `127.0.0.1` and opens its own connection to eligible servers
that Claude Code has connected to. A local command-based server runs a second time.
A server can also specify a command to supply its sign-in headers.
The helper exits when the session ends, when you turn the plugin’s Events off,
or by default after 20 idle seconds with no connected event servers, active
subscriptions or waiting deliveries. A tool call can start it again.

For webhook delivery, set your own relay's URL in `MCP_EVENTS_RELAY_URL` or
`~/.mcp-events/relay.json` (override with `MCP_EVENTS_RELAY_FILE`), or select the
public relay with `MCP_EVENTS_RELAY=public`. This plugin can also name a relay its
publisher runs. Events uses it only for this plugin's servers, only for event types
they deliver by webhook alone, and only when you set up no relay or forwarder of your
own. `MCP_EVENTS_RELAY=off` turns it off. Whoever runs a relay can read the payloads
it carries. With no relay, the helper contacts only the plugin's servers.

On macOS or Linux,
`/<plugin>-events setup` can download Bun from GitHub only after you choose **Download**. The full download and
installation have not been confirmed in a live Claude Code session.

Claude Code normally stores these files under your home directory, in `~/.claude/plugins/`.
If you set `CLAUDE_CONFIG_DIR`, look under its `plugins/` folder instead.

- `data/<plugin>-<marketplace>/mcp-events/<plugin>/` holds `projects/<project-hash>/watches.json`,
  `sessions/<session>/events.jsonl`, delivery state, `servers-without-events.json`, `mcp-events.log` (older log `mcp-events.log.1`),
  and optional `runtime/`.
- `store/<plugin>_<marketplace>-<hash>.json` holds the saved answer. The first question
  creates `data/<plugin>-<marketplace>/.mcp-events-asked-<plugin>/`.
- `events-claims/` holds the records that keep two copies from serving the same plugin.

## Turn it off

At the Claude Code prompt, replace `<plugin>` with the installed plugin’s name.
Type `/<plugin>-events off` for this plugin only, or `/<plugin>-events on` to turn
it back on. Type `/<plugin>-events` to see the setting. Other open sessions keep their setting.

To turn Events off everywhere in Claude Code, set `MCP_EVENTS_OFF=1` in your shell
environment or add `"MCP_EVENTS_OFF": "1"` to the `env` block in `~/.claude/settings.json`.
Start a new session. Remove the variable and start a new session to restore each plugin’s choice.

## More

[Bundled Events guide](https://agentpolyfill.com/guide/bundled-events) ·
[Report a security problem](https://github.com/idosal/AgentPolyfill/security)
