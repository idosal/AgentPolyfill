# MCP Apps for Pi and OpenCode

This platform package contains the Pi Apps extension, the experimental OpenCode counter, and their shared Rust cell renderer. Use a local Chrome or Chromium installation. Set `MCP_APPS_CLI_CHROME` to select an executable.

**Pi.** Extract the archive, run `pi install /absolute/path/to/package`, and restart Pi. Run an MCP tool that returns an app and type `/mcp-app` to open it.

**OpenCode.** Add the absolute path to `package/polyfills/apps/opencode` to the `plugins` array in your project’s `opencode.json`. In OpenCode 2.4.1, ask to run `show_app_counter`, then open the panel. Press Enter on **Increment** and approve the request to update the count.

The worker fits screenshots into colored terminal cells. The host manages input, app permissions and the MCP connection. Set `MCP_APPS_CLI_CELL_ENGINE=js` to force JavaScript. See the [Pi guide](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/apps/pi) and [OpenCode guide](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/apps/opencode) for supported versions and configuration.
