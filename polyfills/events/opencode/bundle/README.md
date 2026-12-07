## What this is

This is Events from AgentPolyfill, an [independent open-source project](https://github.com/idosal/AgentPolyfill).
The plugin containing this folder carries its own copy. It comes with that plugin in one install.
Its servers can notify OpenCode, which starts a turn in the session that requested the notification.

## What it does on this machine in OpenCode

Events runs inside OpenCode. Its server part can start the plugin’s local server commands
or connect to its remote servers when you use Events or when saved subscriptions resume.
The terminal part shows the setup question if the plugin asks first. Participating plugins
can share a copy, with separate subscriptions and answers for each.

The default state folder is `~/.local/share/opencode/mcp-events/` (under `$XDG_DATA_HOME`
if set, or at `$MCP_EVENTS_STATE` if set). The setup answer is in `choices/<plugin hash>/answer`.
Subscriptions, cursors, events and logs are in `owners/<plugin hash>/`. OpenCode also stores
“Allow always” permissions in its plugin storage.

For webhook delivery you can choose a relay with `MCP_EVENTS_RELAY_URL`,
a relay settings file (normally `~/.mcp-events/relay.json`), or `MCP_EVENTS_RELAY=public`
for the public relay. With `MCP_EVENTS_PUBLIC_URL` it can listen locally for your forwarder.

This plugin can name a relay its publisher runs. Only this plugin’s servers use it,
and only for event types they deliver by webhook alone. Your own relay or
forwarder, or the public relay you select with `MCP_EVENTS_RELAY=public`,
takes priority. `MCP_EVENTS_RELAY=off` turns off the plugin’s relay.
Whoever runs it can read the event payloads it carries.

If OpenCode cannot list the plugins at startup, the copy stays off. The local terminal shows a warning, and `opencode plugin list` shows the installation status. When the project, personal configuration or an earlier plugin already defines a server name, the copy skips it. The `list_event_types` answer and the local command palette’s settings for this copy give the reason. Run `opencode mcp list` to inspect the project’s servers.

## Turn it off

In a local OpenCode terminal, open the command palette and choose
**Change Events for `<plugin>`**. Choose **Not now** to turn Events off for that
plugin or **Turn on** to enable it again. The saved answer applies across sessions.
Closing the entry without choosing changes nothing.

You can also turn Events off in `opencode.json`. In the `plugins` list, replace
the plain string `"<package>"` with
`{"package": "<package>", "options": {"off": true}}`, keeping any other
options. This turns off every bundled family in that plugin. To turn off
only Events, use `"options": {"events": {"off": true}}`. Removing the
option restores the saved preference.

To turn off all copies, start the OpenCode server or standalone terminal with
`MCP_EVENTS_OFF=1` in its environment. Unset it and restart to restore your choices.

## More

[Bundled Events guide](https://agentpolyfill.com/guide/bundled-events) · [Report a security issue](https://github.com/idosal/AgentPolyfill/security)
