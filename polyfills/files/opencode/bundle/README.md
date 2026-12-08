## What this is

This copy can send a regular local file to a plugin tool. Its question shows the full path, size and type. Approval lets the server receive the file inline or name storage for its bytes. The model receives the outcome and any saved download paths.

This is Files from AgentPolyfill, an [independent open-source project](https://github.com/idosal/AgentPolyfill).
The plugin carrying this folder can save files returned by its MCP servers. The
terminal shows the server, tool, arguments and destination before each transfer.
The saved file stays on your computer. Its contents stay out of the conversation.

## What it does on this machine in OpenCode

When you use a Files tool, it can start a local server command or connect to a
remote server declared by a participating plugin. It closes its own connections
when the call ends. After you approve a transfer, OpenCode checks the server
tool's permission. Files can then download from the server or from an address
it supplies, within the limits shown in the question. Nothing opens the files.

Under OpenCode's data directory (normally `~/.local/share/opencode`, or
`$XDG_DATA_HOME/opencode`), `mcp-files/bundled/choices/<plugin hash>/answer`
holds your preference. Each owner's `mcp-files/bundled/owners/<plugin hash>/`
holds its log and its `downloads/` folder. If you set `MCP_FILES_DIR`, files
go there. Participating plugins can share one set of tools. The full Files
plugin takes over when enabled.

If OpenCode cannot list the plugins at startup, the copy stays off. The local terminal shows a warning, and `opencode plugin list` shows the installation status. When the project, personal configuration or an earlier plugin already defines a server name, the copy skips it. The `list_servers` answer and the local command palette’s settings for this copy give the reason. Run `opencode mcp list` to inspect the project’s servers.

## Turn it off

In a local OpenCode terminal, open the command palette and choose **Change Files
for `<plugin>`**. Choose **Not now** to turn it off or **Turn on** to enable it.
In `opencode.json`, you can also set `"options": {"files": {"off": true}}`
on this plugin in the `plugins` list. Setting `"options": {"off": true}`
turns off all bundled families in this plugin.

To turn off Files for every plugin, start OpenCode with `MCP_FILES_OFF=1`.
Unset it and restart to restore your choices.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)
