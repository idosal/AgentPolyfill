## What this is

This is ARD from [AgentPolyfill](https://github.com/idosal/AgentPolyfill).
The plugin that contains this folder gives OpenCode tools to find MCP servers
on the origins and registries its author lists in `bundle.json`.

## What it does on this machine

In a local OpenCode terminal, choose **Turn on** to let this plugin use ARD.
An unanswered copy stays off unattended. Enabled plugins can share one set of
tools. The full `ard-discovery` plugin takes over when active.

ARD runs inside OpenCode and starts no other process. Discovery reads the
selected origin's public manifests, catalogs and Server Cards. It displays
what it finds and can show an OpenCode command for adding a checked remote.
You choose whether to run that command. The copy never reads or writes your
MCP server configuration.

Each registry search asks for OpenCode permission to send the words of that
query to up to three listed endpoints. Search results, card links and referrals
are displayed as text. The copy never opens those links or follows referrals.
The request carries the exact query and destinations. OpenCode's terminal
may show only the action name in its permission prompt.

The terminal saves your choice in
`~/.local/share/opencode/mcp-ard/bundled/choices/<plugin hash>/answer`.
If you set `XDG_DATA_HOME`, the path starts there, under `opencode/`.

If OpenCode cannot list the plugins at startup, the copy stays off. The local terminal shows a warning, and `opencode plugin list` shows the installation status.

## Turn it off

Choose **Change ARD for `<plugin>`** in the local command palette and select
**Not now**. Choose **Turn on** there to enable it again. You can also set
`"options": {"ard": {"off": true}}` on this plugin's entry in `opencode.json`.
The plugin option `"off": true` turns off all copies it carries.

To turn off all ARD copies, start OpenCode with `ARD_DISCOVERY_DISABLED=1`.
Unset it and restart to restore your choices.

[Bundled copies guide](https://agentpolyfill.com/guide/bundled-copies)
