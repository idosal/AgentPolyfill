# What this folder does

Server Cards comes with the Hermes plugin that contains this folder. It lets
you ask which MCP servers the publisher lists on a site. For each usable
remote, Hermes shows a command you can run to add it.

Hermes starts a short-lived Node.js helper to check the plugin's origin list
when the copy becomes available. A lookup starts another helper. It reads the
public page, AI Catalogs and Server Cards on the selected origin. It sends no
credentials and follows no redirects. The copy never runs the add command,
opens your server configuration, starts an MCP server or keeps a card cache.

By default, one copy handles lookups for all participating plugins. Each
plugin contributes only the origins its publisher listed. A plugin can
choose to serve its origins on its own. Installing and enabling the full
`mcp-server-cards` plugin hands discovery over to it.

## Turn it off

For a plugin named `weather`, type `/weather-cards` in a local Hermes TUI
session and choose **Not now**. Choose **Turn on** to enable it again. Use
your plugin's name in place of `weather`. The publisher can also have Hermes
ask once before the first lookup. An unattended session cannot answer.

Hermes saves your choice in the owning plugin's state under
`$HERMES_HOME/plugin-data/`. For a copy that asks, the same directory holds
a `cards-picker-offered` marker. The default Hermes home is `~/.hermes`.

To turn off every Server Cards copy, set `MCP_SERVER_CARDS_DISABLED=1` in
the environment that starts Hermes and restart it. Unset the variable and
restart Hermes to use the copies again.

[About bundled copies](https://agentpolyfill.com/guide/bundled-copies)
