# A plugin that brings a polyfill with it

An example Codex plugin with a clock tool and a pollable MCP Events event.
Where the Events polyfill is missing, Codex offers to install it the first
time someone uses the clock tool. The clock works with either answer. An
installed polyfill loads in the next Codex session.
[Guide for plugin authors](https://agentpolyfill.com/guide/plugin-authors)

## Set your own plugin up

Copy [offer-polyfill.mjs](offer-polyfill.mjs) and
[polyfills.json](polyfills.json) to your plugin root, beside
`.codex-plugin/`. The wrapper needs Node.js 20 or later. There is no build
step. Name the plugins you want in `polyfills.json`:

```json
["mcp-events"]
```

In one local stdio entry in your MCP config, put the original command and
each of its arguments after `--`. Keep the server's other settings. The
wrapper's path is relative to the server's `cwd`. Codex starts a server that
has no `cwd` in the session's folder, where that path does not resolve, and
adding `"cwd": "."` starts your server in the plugin's folder too. Add it only
if your server does not need the session's folder. For a server that runs from
the plugin root, the entry looks like this:

```json
{
  "mcpServers": {
    "example-clock": {
      "command": "node",
      "args": ["./offer-polyfill.mjs", "--", "node", "./server.mjs"],
      "cwd": ".",
      "env_vars": ["CODEX_HOME", "CODEX_CLI_PATH"]
    }
  }
}
```

| File | What it holds |
| --- | --- |
| [polyfills.json](polyfills.json) | The list of wanted polyfills. Name each one here. |
| [offer-polyfill.mjs](offer-polyfill.mjs) | The wrapper, copied as it is. |
| [.mcp.json](.mcp.json) | The launch entry. Append the two names to any existing `env_vars`. For a server in a subdirectory, keep its `cwd` and make the wrapper path relative to it. |
| [.codex-plugin/plugin.json](.codex-plugin/plugin.json) | The asking plugin's existing `name`. This example points `mcpServers` at `"./.mcp.json"`. Use the file or inline entry your manifest already declares. |

A plugin with only remote HTTP servers runs no local wrapper. A plugin with
several servers can wrap the one whose tools people use first.

## Try it

From the root of a clone, start Codex with the example server for one session:

```sh
cd examples/plugin-with-polyfill/codex
codex -c 'mcp_servers.example-clock={command="node",args=["./offer-polyfill.mjs","--","node","./server.mjs"],env_vars=["CODEX_HOME","CODEX_CLI_PATH"]}'
```

Ask Codex to use `current_minute`. A client that supports MCP forms can show
one question during the first tool call marked `user` or `composer`. The
form names your plugin, the missing polyfills and their publisher. The
choices are **Not now** and **Install**, in that order.

- **Install** adds the AgentPolyfill marketplace if needed and installs the
  missing plugins. The form explains that they load in the next session.
  The wrapper has no reload command or notice of a later startup failure.
- **Not now** or closing the form leaves the install for later. The form
  itself gives the commands. If an install fails, the tool result gains one
  text block with the commands for the remaining plugins.
- The form and its answer stay out of the tool result. The wrapper waits up
  to 30 seconds for an answer. Other requests and notifications keep flowing.
- Installed copies count by exact name from every marketplace, including
  disabled copies and copies cached after their marketplace was removed.
  The wrapper checks the CLI listing and can read ordinary plugin tables in
  `config.toml` if the listing fails. An uncertain inventory, unreadable
  history or another offer in progress defers the question. A busy wrapper
  can try again on the next call from a person.
- Plugins share their answers in `$CODEX_HOME/agent-polyfill/offered.json`.
  Either choice and a dismissal are remembered. An unanswered form, an
  interrupted request or an unseen policy refusal leaves the offer for later.
  Codex can return the same bare `decline` for a person and for policy, so a
  bare decline can be asked again. An `exec` or unmarked turn gets no form.
- An existing marketplace named `agent-polyfill` must identify the project's
  GitHub repository. For a local checkout, the wrapper checks its Git origin.
  Installing from GitHub needs network access.

For the example, type these commands later. Skip the first if the
AgentPolyfill marketplace is already added.

```sh
codex plugin marketplace add idosal/AgentPolyfill
codex plugin add mcp-events@agent-polyfill
```

## Tests

```sh
node --test examples/plugin-with-polyfill/codex/test/offer-polyfill.test.mjs
```

Checked with Codex CLI 0.172.0 and Node.js 22 on macOS.
