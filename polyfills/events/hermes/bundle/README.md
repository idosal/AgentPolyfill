# What this is

Events comes with the Hermes plugin that contains this folder. It lets that
plugin's servers notify Hermes, which starts a turn in the session that asked
for the notification. When a notification arrives, the agent can start working
on its own without you typing anything. This is the plugin's own copy,
included with your install.
Events comes from [AgentPolyfill](https://github.com/idosal/AgentPolyfill),
an independent open-source project.

## What it does on this machine in Hermes

Hermes loads the copy with the plugin. When you first use an Events tool,
or when Hermes resumes saved notifications, it starts a Node helper. The
helper can start the plugin's local server programs or connect to its remote
servers. Hermes asks before starting or stopping an individual subscription.

Plugins that carry Events can share one copy, which starts a separate helper
for each plugin. For webhook delivery you can set `MCP_EVENTS_RELAY_URL` or
supply a relay settings file (`MCP_EVENTS_RELAY_FILE` or `relay.json` in the
plugin's Events data folder). With your own HTTPS forwarder, the helper
listens on the configured local port.

A plugin can name a relay its publisher runs. Only that plugin's servers use
it, and only for event types they deliver by webhook alone. Your own relay or
forwarder, or the public relay you select with `MCP_EVENTS_RELAY=public`,
takes precedence. `MCP_EVENTS_RELAY=off` turns off the plugin's relay.
Whoever runs a relay can read the payloads it carries.

The default profile is `~/.hermes`. Other profiles use their own
`$HERMES_HOME`. For a plugin named `deploy-watch`, Events stores subscriptions,
session keys, received events, delivery progress and logs under
`~/.hermes/bundled-events/deploy-watch/`. Hermes saves your answer in
`state.json`, in the folder under `~/.hermes/plugin-data/` whose name contains
the plugin's name, such as `agent-plugin-deploy-watch-runtime-fc2480bc`.
The same folder holds a state lock, an `events-picker-offered` marker for
the one-time question, and an `events-grant-notice` marker for the permission
reminder.

## Turn it off

Type `/deploy-watch-events` and choose
**Not now** to turn Events off or **Turn on** to turn it on again. Put the
plugin's name in place of `deploy-watch`. This works even if the plugin has
never asked.

Use `hermes --tui`, Hermes Desktop, or another local gateway session where
you can answer approval prompts. In the classic CLI, chat apps, unattended runs
and sessions that skip approvals, the command directs you to `hermes --tui`.
That message, and how Desktop and other local clients show the choice, have
not been checked in a live session.

Events tools appear only after you give the plugin one permission in Hermes.
While it is missing, the command above shows the terminal command that grants it, such as
`hermes config set plugins.entries.deploy-watch/runtime.allow_gateway_injection true`.
If you typed that dotted name into `config.yaml` as one line yourself, remove that line first.

To turn off Events for every plugin, run `export MCP_EVENTS_OFF=1`
in the shell that starts Hermes and restart Hermes from that shell.
Run `unset MCP_EVENTS_OFF` and restart Hermes to restore the previous settings.

## More

[Guide to bundled Events](https://agentpolyfill.com/guide/bundled-events) ·
[Report a security issue](https://github.com/idosal/AgentPolyfill/security)
