# MCP Apps for Pi and OpenCode

This platform package contains the Pi Apps extension, the experimental OpenCode terminal form, and their shared Rust cell renderer. Use a local Chrome or Chromium installation. Set `MCP_APPS_CLI_CHROME` to select an executable.

**Pi.** Extract the archive, run `pi install /absolute/path/to/package`, and restart Pi. Run an MCP tool that returns an app and type `/mcp-app` to open it.

**OpenCode.** Use OpenCode 2.5 or later with `"experimental": {"mcp_apps": true}` in `opencode.json`, and add the absolute path to `package/polyfills/apps/opencode` to its `plugins` array. After a tool returns an app, type `/mcp-app` in the terminal to open it in the session's side panel.

The worker fits screenshots into colored terminal cells. The host manages input, app permissions and the MCP connection. Set `MCP_APPS_CLI_CELL_ENGINE=js` to force JavaScript. See the [Pi guide](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/apps/pi) and [OpenCode guide](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/apps/opencode) for supported versions and configuration.
