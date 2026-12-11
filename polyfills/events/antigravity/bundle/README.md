# What this is

This plugin carries its own copy of Events from [AgentPolyfill](https://github.com/idosal/AgentPolyfill), an independent open-source project. It comes with the plugin as part of the same install.

Events lets the plugin's servers notify Antigravity, for example when a job finishes. The App can start a turn in that session if you enable the plugin's wake sidecar. Otherwise, including in the CLI, notifications arrive on the next turn.

## What it does on this machine in Antigravity

Antigravity starts a local Node.js process for Events. It also runs Node.js when a session starts, before an Events tool or model call, and when a turn stops. The copy checks installed plugins with `agy plugin list --json`. It needs Node.js 20 or newer on Antigravity's PATH.

When you first use an Events tool after enabling Events, the copy opens connections to eligible servers. For a local server this starts another copy of the server process. Plugins carrying Events can share one process that serves each participating plugin's own servers.

In `~/.gemini/agentpolyfill/mcp-events/bundles/`, `choices/` holds your answer and notice status, `gates/` holds temporary approvals, and `claims/` coordinates copies. Under `owners/<plugin>/` it keeps subscriptions and progress in `threads/`, event contents in `sessions/`, wake requests in `wake-requests/` and a log in `mcp-events.log`. It also keeps locks and shared wake limits under the bundles folder.

For idle turns, enable `"<plugin>/events-wake": {"enabled": true}` under `sidecars` in `~/.gemini/config/config.json`, using the installed plugin name. Restart the App. It runs the Node.js sidecar, which calls `agentapi send-message` for the session with pending events. Antigravity keeps sidecar data under `~/.gemini/antigravity/sidecar_data/<plugin>/`.

For webhook delivery you can configure your own relay with `MCP_EVENTS_RELAY_URL` or a relay settings file, or the public relay with `MCP_EVENTS_RELAY=public`. A relay receives event contents. Using a relay requires Node.js 22 or newer on this machine. With your own forwarder, the copy listens locally instead.

This plugin can name a relay its publisher runs. It carries events only for this plugin's servers and only for event types delivered exclusively by webhook. Your own relay or forwarder, or the public relay you select with `MCP_EVENTS_RELAY=public`, takes precedence. Set `MCP_EVENTS_RELAY=off` to disable the plugin's relay. Whoever runs it can read the event payloads it carries.

## Turn it off

To turn Events off for this plugin, run the first command below from any directory. To turn it on again, run the second. Replace `<plugin>` with the installed plugin's name. The default folder is `$HOME/.gemini/config/plugins/<plugin>/lib/events/`. If the plugin uses a different folder, use the absolute path to the `server.mjs` beside this README.

```sh
node "$HOME/.gemini/config/plugins/<plugin>/lib/events/server.mjs" --choice off
node "$HOME/.gemini/config/plugins/<plugin>/lib/events/server.mjs" --choice on
```

Reopen the conversation after changing the setting. Restart the App to relaunch an enabled wake sidecar.

These commands work before any question. Turning Events off also stops other copies from serving this plugin. If this plugin's copy was serving other plugins as well, restart Antigravity so that one of theirs takes over. Use `--choice reset` to clear your answer and restore the plugin's default.

By default Events starts without asking. If the author requires approval, Events runs in the App or interactive CLI only after you choose on. The interactive CLI can offer an approval card. For an unanswered plugin that requires approval, the App session-start hook sends the commands once as Markdown. Display of that notice and service after approval are unconfirmed in a live App session.

For all Events copies in Antigravity, set `"MCP_EVENTS_OFF": "1"` in `~/.gemini/agentpolyfill/mcp-events/settings.json`, keeping other settings. Remove that entry to restore service. Restart Antigravity and any enabled sidecar.

## More

[Bundled Events guide](https://agentpolyfill.com/guide/bundled-events) · [Report a security issue](https://github.com/idosal/AgentPolyfill/security)
