# A plugin that brings a polyfill with it

An example GitHub Copilot CLI plugin whose MCP server would use MCP Events.
In an experimental terminal session, Copilot asks once whether to install
the missing polyfill. Install adds the AgentPolyfill marketplace if needed,
installs the polyfill and reloads plugins in the same session. The
[guide for plugin authors](https://agentpolyfill.com/guide/plugin-authors)
explains why a plugin offers its dependencies.

## Set your own plugin up

Copy the [offer-polyfill folder](extensions/offer-polyfill/) into your plugin's
extensions directory. The two files run as they are, with the SDK Copilot
supplies. You need no build step.

| File | What it holds |
| --- | --- |
| [plugin.json](plugin.json) | Your plugin's name. Add `"extensions": "extensions/"` if it has no extensions entry. If it already names a directory, use that directory. |
| [extensions/offer-polyfill/extension.mjs](extensions/offer-polyfill/extension.mjs) | The extension, copied as it is. |
| [extensions/offer-polyfill/polyfills.json](extensions/offer-polyfill/polyfills.json) | The names your plugin wants, as a JSON array such as `["mcp-events"]`. Name them here only. |

The Copilot marketplace offers `mcp-events`, `mcp-tasks`, `mcp-files`, `mcp-server-cards`
and `ard-discovery`. Several missing plugins share one question.

## Try it

From the root of a clone, start Copilot with the example loaded.

```sh
copilot --experimental --plugin-dir examples/plugin-with-polyfill/copilot
```

Copilot first asks whether it may launch the extension, unless you have already
allowed it. The offer appears when the terminal session opens, or on your first
message if the terminal is still starting.

> example-with-polyfill works with the mcp-events plugin from AgentPolyfill
> (github.com/idosal/AgentPolyfill, an independent community project), which
> is not installed. Install it?

- **Not now** is first. Choosing it or dismissing the dialog leaves everything
  uninstalled. A terminal notice gives the commands to type later.
- **Install** installs only the missing plugins and reloads them. Copilot can
  ask for permission to launch each extension, including this one again.
  Allow the new extension to run to use it in the same session. If reload
  fails, start the next session with `copilot --experimental`.

To install Events by hand, run these commands in a shell. Skip the first if
you already added the AgentPolyfill marketplace.

```sh
copilot plugin marketplace add idosal/AgentPolyfill
copilot plugin install mcp-events@agent-polyfill
```

The question and notices stay out of the model's conversation. Plugins share
the record of answers in `$COPILOT_HOME/agent-polyfill/offered.json`
(Copilot's home defaults to `~/.copilot`). A failed install also stays
recorded. A notice gives the commands to retry.

An installed, disabled or session-mounted copy from any source counts. With a
local marketplace, Copilot lists even its never-enabled entries as disabled,
so those entries also suppress the offer. An existing marketplace named
`agent-polyfill` must be the project's GitHub repository, or a clone whose
origin is that repository, for the extension to install from it. Otherwise it
installs nothing and gives the install command.

An unattended run leaves the offer for another session. Copilot CLI 1.0.121
also advertises dialogs in prompt mode, so the extension checks the terminal's
open-session record and its process lock. If it cannot confirm a terminal,
read the installed and session plugin lists, or read its answers, it stays
quiet. The terminal records and extension API depend on the host version.

## Tests

```sh
node --test examples/plugin-with-polyfill/copilot/test/offer-polyfill.test.mjs
```

Checked with GitHub Copilot CLI 1.0.121 on macOS and Node.js 22.
