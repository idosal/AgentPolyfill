## Apps in this plugin

This plugin carries a copy of Apps from AgentPolyfill. In an interactive Claude Code
terminal, a tool from one of the plugin's MCP servers can show a view under its
result. The result still reaches Claude as usual. Personal MCP servers stay outside
the copy's scope.

Claude Code checks its installed plugins at startup. The full `mcp-apps-cli`
plugin takes precedence. Otherwise a short-lived Node process (Node 20 or newer)
coordinates copies. The newest eligible copy renders for the participating plugins,
with ties decided by plugin name. A plugin can keep its own renderer.

The first eligible MCP call starts the helper for your platform. It listens on a
private Unix socket or on Windows loopback, connects to the declared server, and
runs the view in headless Chrome. A stdio server may start a second time. A view
can reach sites its resource policy allows. Your tool permissions and the prompts
for messages, links and downloads still apply. If no browser is available, Apps
may offer to download Chrome for Testing from Google. Your choice controls the download.

Claude keeps claims under `~/.claude/plugins/apps-claims/` and choices, saved
views and layout settings in the serving plugin's store. Each declaring plugin
keeps its own on/off choice. Under the renderer plugin's data directory,
`mcp-apps-cli/<renderer>/` holds browser and helper files and per-view browser
storage. Each view store includes its scoped server name in its identity.
Claude uses its configured home when you set `CLAUDE_CONFIG_DIR`.

Type `/<plugin>-apps off` to turn Apps off for one plugin, replacing
`<plugin>` with its name. Type `/<plugin>-apps on` to turn it back on.
Set `MCP_APPS_OFF=1` in your shell or in the `env` block of Claude Code's
settings and start a new session to turn off every copy.

[Bundled copies guide](https://agentpolyfill.com/guide/bundled-copies)
