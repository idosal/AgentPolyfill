# A plugin that brings a polyfill with it

An example Muse Code plugin whose MCP server would use MCP Events. On the
first prompt in a trusted terminal session, Muse shows a status notice if
the Events plugin is missing. The notice gives the commands to install and
approve it. The person runs them in a shell. The
[guide for plugin authors](https://agentpolyfill.com/guide/plugin-authors)
explains the choice.

## Set your own plugin up

Copy two files into your plugin and add one hook to its manifest.

| File | What it holds |
| --- | --- |
| [hooks/offer-polyfill.mjs](hooks/offer-polyfill.mjs) | The hook command. Copy it as it is. |
| [hooks/polyfills.json](hooks/polyfills.json) | A JSON array such as `["mcp-event-monitor"]`. Name the polyfills your plugin uses here only. |
| [.muse-plugin/plugin.json](.muse-plugin/plugin.json) | Append the entry below to `capabilities.hooks`. Keep your other capabilities and hooks. |

```json
{
  "id": "offer-polyfill",
  "event": "SessionStart",
  "command": ["node", "--disable-warning=ExperimentalWarning", "hooks/offer-polyfill.mjs"],
  "timeoutMs": 6000
}
```

Use the names in the [Muse marketplace](../../../muse-marketplace.json).
Events is `mcp-event-monitor`, Skills is `mcp-skill-reference`, Tasks is
`mcp-task-monitor`, Files is `mcp-files`, Server Cards is `mcp-server-cards` and ARD is
`ard-discovery`. The catalog has no Apps plugin. The hook needs Node.js
22.18 or later with its built-in SQLite module, and `muse` on the hook's
PATH. There is no build step or package to install.

## Try it

From the root of a clone, install the example and approve its hook.

```sh
muse plugins validate examples/plugin-with-polyfill/muse
muse plugins install examples/plugin-with-polyfill/muse
muse plugins approve example-with-polyfill:hook:offer-polyfill
```

Start a new trusted Muse terminal session and send a message. The hook uses
Muse's status line. The guide address comes first because Muse clips the
notice to the terminal width. The full notice names the asking plugin, the
missing polyfills and their publisher, AgentPolyfill (github.com/idosal/AgentPolyfill,
an independent community project). It adds nothing to the model's conversation.

To add Events by hand, run the following lines in a shell. If you already
have a clone, skip the first line and use the catalog's absolute path in
the second. If you already added this catalog, start with the install line.

```sh
git clone https://github.com/idosal/AgentPolyfill
muse plugins marketplace add agent-polyfill "$PWD/AgentPolyfill/muse-marketplace.json"
muse plugins install mcp-event-monitor@agent-polyfill
muse plugins approve mcp-event-monitor
```

The approved hooks and MCP servers load in a new trusted session. You can
ignore the notice or use the same lines later if a command fails. Muse
gives the hook no install dialog or way to reload those capabilities.

Several missing polyfills share one notice. An installed copy from any
source counts, including a disabled copy or one awaiting approval. Plugins
share the record in `muse/agent-polyfill/offered.sqlite` under Muse's data
home. It remembers polyfills already installed and those in a notice, so
removing one or ignoring the notice leaves later sessions quiet.

The hook uses `muse sessions --json` to identify its own top-level terminal
session and `muse plugins list --json` to read the installed IDs. An
unattended run leaves the notice for a terminal session. If Muse cannot
identify the session, list installed plugins, or read or save the record,
the hook stays quiet. Muse requires fresh approval when an update changes
the asking plugin's package.

## Tests

```sh
node --test examples/plugin-with-polyfill/muse/test/offer-polyfill.test.mjs
```

Checked with Muse Code 1.4.25 (1.4.25-R9361.1) and Node.js 22.23.1 on macOS.
