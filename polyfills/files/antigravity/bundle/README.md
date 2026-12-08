# Files in this plugin

This copy can send a regular local file to a plugin tool. Its question shows the full path, size and type. Approval lets the server receive the file inline or name storage for its bytes. The model receives the outcome and any saved download paths.

This plugin carries a copy of the experimental MCP Files extension from AgentPolyfill. When one of the plugin's MCP tools returns a file, Antigravity can save it on your computer. Your conversation receives the tool's result and the saved path. File contents stay out of the conversation.

## What runs on this machine

Antigravity starts a local Node.js server and runs Node.js hooks when a session starts, before a Files tool or model call, and when a turn stops. The copy checks installed plugins with `agy plugin list --json`. It needs Node.js 20 or newer and the Antigravity CLI.

Each Files tool call opens its own connections to the participating plugins' declared MCP servers and closes them when it finishes. This can start a local server process or contact the server's configured HTTP address. Antigravity asks before each call that can save files. Its card shows the tool, the server and the arguments. An approved call can contact download addresses returned by that server. Files leaves saved files unopened.

By default the copy starts without a setup question. Plugins carrying Files can share one set of tools. Each participating plugin keeps its log and downloads under `~/.gemini/agentpolyfill/mcp-files/bundles/owners/<plugin>/`. The log is named `<plugin>-files.log`. The `downloads/` directory holds a new folder for each call that saves files. A configured `MCP_FILES_DIR` changes the destination. The bundles directory also holds choices, claims, locks and temporary approval tickets.

## Turn Files off

Replace `<plugin>` with the installed plugin's name. If this README is in a different folder, use the absolute path to the `server.mjs` beside it.

```sh
node "$HOME/.gemini/config/plugins/<plugin>/lib/files/server.mjs" --choice off
node "$HOME/.gemini/config/plugins/<plugin>/lib/files/server.mjs" --choice on
node "$HOME/.gemini/config/plugins/<plugin>/lib/files/server.mjs" --choice reset
```

Reopen the conversation after changing the setting. Turning Files off excludes this plugin from shared service too. Reset restores the plugin author's default. If the plugin asks before starting, approval is needed in the interactive CLI or App. Display of the App notice and the bundled transfer card in a live session is unconfirmed.

To turn off Files for all plugins, set `"MCP_FILES_OFF": "1"` in `~/.gemini/agentpolyfill/mcp-files/settings.json`, preserving any other settings, and restart Antigravity.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)
