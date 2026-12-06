## What this is

The Pi plugin containing this folder carries Server Cards from AgentPolyfill.
You can ask Pi which MCP servers a site publishes. The plugin author lists
the sites this copy can look up in the adjacent `bundle.json`.

## What it does on this machine

Server Cards runs inside Pi. When you look up a listed site, Pi reads its
public catalog and cards on that same origin. Requests omit credentials and
stop at redirects. The result describes each card and shows a `pi mcp add`
command for remotes Pi can use. You decide whether to run it. The copy
starts no processes and never reads or writes your MCP configuration.

With an empty origins list the copy offers no lookup. By default the newest
enabled copy serves the participating plugins' combined origins. A plugin
can keep its own list separate with `"combine": false`. The full Server Cards
extension takes over when it is enabled.

## Turn it off

Type `cards preference <package>` in Pi and choose **Not now** to turn off
this plugin's copy. Choose **Turn on** to enable it again. Type
`cards preference` to see the package names. Pi saves your answer in
`~/.pi/agent/mcp-server-cards-pi-choices/<plugin hash>/choice`.
`PI_CODING_AGENT_DIR` replaces `~/.pi/agent`. Card lookups have no disk cache.

To turn off Server Cards for all plugins, start Pi with
`MCP_SERVER_CARDS_DISABLED=1 pi`. Unset the variable and restart Pi to
restore your saved preferences.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)
