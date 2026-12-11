## What this is

The plugin that contains this folder carries Server Cards from AgentPolyfill.
It lets Muse Code describe the MCP servers published on sites the plugin author
lists in `bundle.json`. The person who wants to connect one can review and run
the displayed `muse mcp add` command in a terminal.

## What it does on this machine

Muse Code starts a Node process for the tools and runs a short Node command
when you submit a prompt. At startup the shared Muse adapter reads plugin approvals
and checks personal and project settings for server conflicts. This requires Node
22.13 or later with SQLite.

A lookup reads the selected origin's public page, AI Catalog and Server Cards.
It stays on that origin and refuses redirects. It never connects to the advertised
MCP server, checks your configured server names or changes your MCP configuration.
The copy keeps no cache of the documents. An empty or invalid list offers no origins.

Approved copies can share one tool for their combined origins. A plugin can set
`"combine": false` to serve its own list separately. Installing and enabling the
full `mcp-server-cards` plugin turns the copies off.

If the copy cannot read the workspace server settings or confirm its plugin with Muse, it offers no tools. Its prompt hook shows the reason once in a session and the server writes it to stderr. Where the organisation's Muse policy is what the copy cannot confirm, the hook stays quiet at ordinary prompts. Type `cards help` to see what to check.

## Turn it off

In Muse Code, type `turn off cards for <plugin>` or `turn on cards for <plugin>`
using the plugin ID, then open a new session. Type `cards help` for the phrases.
A plugin that asks first shows a notice in a terminal. Use the decline phrase
shown there to keep its copy off.

Muse stores your answer in `~/.local/share/muse/plugins/data/<plugin>/mcp-server-cards/bundle-choice`
and session locks beside it in `bundle-service/`. Copies coordinate in
`~/.local/share/muse/cards-claims/`. If set, `$XDG_DATA_HOME` replaces `~/.local/share`.

To turn off every copy, set `"MCP_SERVER_CARDS_DISABLED": "1"` in
`~/.local/share/muse/plugins/data/mcp-server-cards/settings.json` and start a new
session. The same setting in the folder holding a plugin's `bundle-choice` turns
off that plugin's copy.

[Bundled copies guide](https://agentpolyfill.com/guide/bundled-copies)
