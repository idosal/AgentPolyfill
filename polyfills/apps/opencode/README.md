# MCP Apps counter for OpenCode (experimental)

Open a counter beside an OpenCode conversation and increment it from the terminal. The counter is a local MCP server bundled with this experiment. Its opening tool returns the initial count and declares a UI resource. Its increment tool is visible only to the app. The panel uses the same MCP connection for both calls.

## Try it from the checkout

Use OpenCode 2.4.1, Node 22.18 or later, and a local Chromium installation supported by the shared renderer. From the repository root, install the renderer dependencies.

```sh
npm ci --prefix polyfills/apps/claude-code/mod/helper --omit=dev --ignore-scripts
```

For native cell rendering, run `node polyfills/apps/pi/build-cell-worker.mjs` from the checkout with Rust and Cargo installed. The counter uses the same worker as Pi. The JavaScript renderer takes over if the worker is missing or fails. Set `MCP_APPS_CLI_CELL_ENGINE=js` to choose JavaScript explicitly.

The [platform packages](https://github.com/idosal/AgentPolyfill/releases/tag/pi-mcp-apps-v0.1.1) include the worker and browser driver. With that package, extract it and add the absolute path to its `package/polyfills/apps/opencode` directory to OpenCode’s plugin list.

For a source install, add the absolute path of this directory to the `plugins` array in your project’s `opencode.json`. Keep this directory in the checkout so it can load the shared renderer.

1. Ask OpenCode to call `show_app_counter`.
2. Confirm opening the panel in that session. The app starts at **0**. You can reopen the latest counter with `/mcp-app`.
3. Focus **Increment** with Tab if needed, press Enter, and approve the increment. The app shows **1**. Opening a new counter starts it at zero and invalidates the preceding panel’s receipt.

OpenCode manages panel focus and presentation. The server rechecks the receipt after its permission check. The counter lives in memory until replacement, session deletion or server exit. Stock OpenCode 2.4.1 exposes MCP server configuration to plugins. Rendering results from arbitrary MCP servers configured in OpenCode would also require their tool metadata and access to the originating MCP connection.

Run the protocol and session regressions with `node --test polyfills/apps/opencode/counter.test.mjs` and the bounded models with `node tools/formal-verification/run.mjs apps` from the repository root.

With Chromium available, `node --test polyfills/apps/opencode/browser.test.mjs` also checks the rendered count before and after keyboard activation.

For the OpenCode server and its native permission dialog, run `npm ci --prefix tools/opencode` and then `node --test polyfills/apps/opencode/host.test.ts`. This uses the pinned OpenCode CLI with a throwaway home and a local scripted model.
