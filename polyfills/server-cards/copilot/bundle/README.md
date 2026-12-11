## Server Cards in this plugin

Copilot starts `server.mjs --bundled` with Node. The server briefly starts
headless Copilot to look up installed plugins. The copy needs Node 22.13 or
newer with SQLite for per-plugin controls.

The full Server Cards plugin takes over when enabled. Among recognized copies,
the newest serves the combined origin lists. Plugin name breaks a version tie.
With `"combine": false` a copy serves only its own plugin.

A participating plugin lists up to 64 origins in `bundle.json`. The read-only
tool `cards_discover_mcp_servers` looks for public catalogs and cards on one
listed origin. It refuses redirects. It shows the command you can run to add a
compatible server to Copilot. Looking up a card never runs that command, reads
your MCP server configuration, or saves a card to disk.

When a session starts, a hook runs `server.mjs --session-context`. While the
copy is on or can still ask, it tells Copilot's model which origins the tool
covers. Once the copy is off, it adds nothing.

The copy starts by default. With `"ask": true`, an interactive Copilot session
offers “Not now” and “Turn on” when it lists the tools. It remembers your
selection for this plugin. If Copilot cannot show the form, the copy stays
off for that session and sends one notice with the command to turn it on.

If Copilot cannot confirm the installed copy, the server offers no tools. It sends
an MCP log notification and writes the reason on stderr. Start Copilot with
`--log-level debug` to see that message in its host log.

## Controls

The per-plugin command in this folder is `node choice.mjs off`. Use
`node choice.mjs on` to turn it on or `node choice.mjs reset` to restore the
plugin's default. Restart open sessions after changing an answer. The kit
stores choices in `cards-choices/`, records notices in `cards-notices/`,
and coordinates service in `cards-claims/`
and `cards-locks/` under `COPILOT_HOME`, normally `~/.copilot/`.

To turn off every copy, start Copilot with `MCP_SERVER_CARDS_DISABLED=1`.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)
