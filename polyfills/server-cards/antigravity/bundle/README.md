# Server Cards in this plugin

This plugin carries a copy of Server Cards from AgentPolyfill. When you ask about a site the plugin author listed, Antigravity can read its MCP Server Cards and show the command you can run to add a compatible server.

Antigravity runs the lookup and its hooks locally with Node.js 20 or newer. The copy checks installed plugins with `agy plugin list --json`. An enabled `mcp-server-cards` plugin takes over globally or in conversations that include its workspace. The gate gives each lookup a one-use ticket for its conversation. Unused tickets expire at the next model invocation or when the turn ends.

Each lookup reads public pages, catalogs and cards on the selected origin. It rejects redirects. You decide whether to run the displayed `agy mcp add` command. The lookup leaves your MCP server configuration alone and keeps no card cache.

Plugins carrying copies can share the origins in their `bundle.json` files. The newest eligible copy serves the group, with plugin name breaking a tie. A plugin with `"combine": false` serves its own list. An empty or invalid list contributes no sites.

## Your controls

Use the absolute path to the installed `server.mjs` next to this README. For a plugin called `weather-kit` in the default location, run one of these commands, then reopen the conversation.

```sh
node "$HOME/.gemini/config/plugins/weather-kit/lib/server-cards/server.mjs" --choice off
node "$HOME/.gemini/config/plugins/weather-kit/lib/server-cards/server.mjs" --choice on
node "$HOME/.gemini/config/plugins/weather-kit/lib/server-cards/server.mjs" --choice reset
```

Off excludes this plugin’s origins from other copies too. Reset restores the author’s default. The default `"ask": false` allows lookups without a question. With `"ask": true`, the interactive CLI offers one approval card for this plugin. Deny for **Not now** or approve to **Turn on**. The copy remembers your answer. The App supplies a one-time session-start notice with the command. Its display in a live App conversation is unconfirmed. In unattended sessions and the IDE, a copy that asks stays off.

Choices, notice records, tickets and claims are stored under `~/.gemini/agentpolyfill/mcp-server-cards/bundles/`. To turn off all copies, set `"MCP_SERVER_CARDS_DISABLED": "1"` in `~/.gemini/agentpolyfill/mcp-server-cards/settings.json` and restart Antigravity.

[Bundled copies guide](https://agentpolyfill.com/guide/bundled-copies)
