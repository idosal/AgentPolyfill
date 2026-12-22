# MCP Apps in the OpenCode terminal (experimental)

OpenCode 2.5 shows MCP Apps in its desktop app when its experimental MCP Apps flag is on. The terminal shows only the call's text. This plugin draws the app in the session's side panel in the terminal, for any MCP server configured in OpenCode.

OpenCode keeps each app's view and result with the session. It reads the app and runs the app's tool calls over its own connection to the server, with its sign-in and permission rules, so servers that need you to sign in work too. The plugin never connects to a server itself. It draws nothing in the desktop app.

## Requirements

- OpenCode 2.5 or later, with MCP Apps turned on. Add this to `opencode.json`, or start OpenCode with `OPENCODE_FLAGS=mcp_apps`:

  ```json
  { "experimental": { "mcp_apps": true } }
  ```

  OpenCode records an app only for calls made while the flag is on. If it's off, `/mcp-app` tells you how to turn it on.
- Node 22.18 or later as `node` on your `PATH`, and Chrome or Chromium. The shared renderer runs in Node, draws the app in a local browser and turns it into colored terminal cells. Set `MCP_APPS_CLI_CHROME` to choose a browser executable.

## Install

**From a platform archive.** The [terminal Apps archives](https://github.com/idosal/AgentPolyfill/releases?q=pi-mcp-apps) contain this plugin, the renderer and its browser driver. Extract one and add the absolute path of its `package/polyfills/apps/opencode` directory to `plugins` in `opencode.json`.

**From a checkout.** Install the renderer's dependencies from the repository root, then add the absolute path of this directory to `plugins` in `opencode.json`. Keep the checkout, because the plugin loads the renderer from it.

```sh
npm ci --prefix polyfills/apps/claude-code/mod/helper --omit=dev --ignore-scripts
```

For native cell rendering, also run `node polyfills/apps/pi/build-cell-worker.mjs` with Rust and Cargo installed. The plugin uses JavaScript if the worker is missing or fails. Set `MCP_APPS_CLI_CELL_ENGINE=js` to choose JavaScript.

## Use it

1. Ask for something a tool with an app can do. When the call returns an app in the session on screen, OpenCode shows a notice.
2. Run `/mcp-app`. If the session has several apps, choose one. The latest is first.
3. A dialog shows what the app gets and every external address it may reach. Confirm to open the app in the side panel.

Click, drag and scroll the wheel over the app as in a browser. A click also gives the panel the focus, and keys then go to the app: Tab moves between controls, Enter or Space presses, text is typed into the focused field, and the app gets its own keyboard shortcuts. Ctrl+O lists the app's controls so you can focus one, and Ctrl+W closes the app. Esc and Ctrl+C stay with OpenCode. With OpenCode's `mouse` setting off, or mouse reporting off in your terminal, use the keyboard.

The app is drawn in full color when OpenCode draws in full color, including in a terminal that doesn't set `COLORTERM`, and in 2×3 blocks in Ghostty, WezTerm and kitty. While OpenCode reports the mouse, the app is told the pointer can hover.

Before each tool call from the app, you see the server, the tool and its arguments. OpenCode then runs it under its permission rules, so a rule set to `ask` asks again. OpenCode runs only the tools the server makes available to its app and refuses the rest. It reads the server's `ui://` resources for the app without asking, and any other resource only as its permission rules allow the model's own reads.

A message from the app goes to the session as your prompt, a link opens in your browser, text goes to the terminal's clipboard, and a file goes to your Downloads folder. Each asks you first.

## Limits

- The app opens in the side panel, not under the call. When a dialog is open, keys stay with the dialog.
- An app can fill the screen but can't float over the terminal. An app that handles only the inline mode stays in it when you make the panel fill the screen.
- OpenCode has no place for context an app gives the model, so those requests are refused.
- An app sees its tool's name but not its input schema, because OpenCode doesn't give plugins the server's tool list.
- Every app is treated as remote, even one from a local server, so it can't reach your local network.

## Checks

From the repository root:

```sh
npm ci --prefix tools/opencode
npm ci --prefix polyfills/apps/opencode
node --test polyfills/apps/opencode/test/views.test.mjs
node --test polyfills/apps/opencode/test/host.test.ts polyfills/apps/opencode/test/browser.test.ts
node --test polyfills/apps/opencode/test/terminal.test.mjs
```

The host test runs the plugin's connection against OpenCode 2.5 with a scripted model and a local MCP server, with MCP Apps on and off. The browser test renders that server's app through OpenCode. The terminal test drives OpenCode's own terminal with Python 3 on macOS or Linux: it opens the app, presses its buttons, approves and declines calls, and checks the message shown when MCP Apps are off.

The [bounded model](model/TerminalView.tla) checks that an approved call goes out only for the app still in the panel, in the session it came from. Run it with `node tools/formal-verification/run.mjs apps`.
