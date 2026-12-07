## What this is

This plugin carries a copy of Server Cards from AgentPolyfill. OpenCode can
describe the MCP servers published on the sites listed in this folder's
`bundle.json`. For a compatible remote it shows an `opencode mcp add`
command you can review and run yourself.

## What it does on this machine

Discovery runs inside OpenCode. It starts no processes. When you look up a
listed site, it reads its public page, catalogs and cards with HTTP GETs.
It stays on the exact origin you selected and refuses redirects. It sends
no credentials, connects to no advertised MCP endpoint and keeps no card cache.
It never reads or writes your MCP server configuration.

The copy starts without a question by default. If this plugin requires your
permission, OpenCode asks once in a local terminal. The copy stays off until
you choose **Turn on**. An empty or invalid origin list offers no tool or
terminal control. Participating plugins can share one tool for their listed
origins. Installing and enabling the full Server Cards plugin takes over.

If OpenCode cannot list the plugins at startup, the copy stays off. The local terminal shows a warning, and `opencode plugin list` shows the installation status.

## Turn it off

In the `plugins` list of `opencode.json`, replace the package string with
`{"package":"<package>","options":{"cards":{"off":true}}}`, preserving the
package name and any other options. Remove `cards.off` and restart OpenCode
to restore the saved preference. The option `off: true` at the top of
`options` turns off every bundled family in that plugin.

In a local terminal, choose **Change Server Cards for `<plugin>`** in the
command palette. Each plugin that carries the copy has its own control.
Choose **Not now** or **Turn on**. OpenCode saves the answer under
`$XDG_DATA_HOME/opencode/mcp-cards/bundled/choices/<plugin hash>/answer`.
The default data directory is `~/.local/share`.

To turn off all copies, start OpenCode with `MCP_SERVER_CARDS_DISABLED=1`.
Unset it and restart to restore your choices.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)
