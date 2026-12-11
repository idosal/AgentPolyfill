## Server Cards in this plugin

This plugin includes a copy of Server Cards from AgentPolyfill. When you ask
Claude to discover servers on a listed site, it reads the site's public MCP
Server Cards and shows a `claude mcp add` command for each usable remote.
You decide whether to run a command. The lookup leaves your server configuration alone.

## What runs on this machine

At session start the copy checks for the full Server Cards plugin with
`claude plugin list --json`. The enabled full plugin takes precedence.
Short-lived Node 20 or newer processes coordinate the copies and read their
declared origins from `bundle.json`. An empty list offers no tool. Plugins
that allow combining share a tool for their listed origins.

A lookup starts a Node process that reads the selected site's public page,
catalogs and cards. It sends no credentials, stays on that origin and refuses
redirects. It retains no cards on disk. Running an add command yourself is
what lets Claude Code connect to the described server over MCP.

Under `~/.claude/plugins/`, `cards-claims/` holds session claims and
`store/` holds the plugin's saved answer and session marker. A first-use
question reserves `.mcp-server-cards-asked-<plugin>/` inside the plugin's
`data/<plugin>-<marketplace>/` directory. With `CLAUDE_CONFIG_DIR` set,
these folders live under its `plugins/` directory.

## Turn it off

Type `/<plugin>-cards off` at the Claude Code prompt, using the installed
plugin's name. Type `/<plugin>-cards on` to turn it back on. If the plugin
asks before first use, `/<plugin>-cards preference` opens the question again.

To turn off every bundled copy of Server Cards, set `MCP_SERVER_CARDS_DISABLED=1`
in your shell or set `"MCP_SERVER_CARDS_DISABLED": "1"` in the `env` block of
Claude Code's settings. Start a new session for the setting to take effect.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)
