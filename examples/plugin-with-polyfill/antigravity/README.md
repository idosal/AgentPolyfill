# A plugin that brings a polyfill with it

An example Antigravity plugin whose MCP server would use MCP Events. When
Events is missing, the plugin gives the model one short hint at session start.
The model can call a tool to offer Events through Antigravity's approval card.
Approving installs Events for use in a new conversation.
[Guide for plugin authors](https://agentpolyfill.com/guide/plugin-authors)

## Set your own plugin up

Copy the following entries into the root of your plugin, beside `plugin.json`.
The drop-in needs Node.js 20 or later on `PATH`. There is no build step.

| File | What to copy |
| --- | --- |
| [offer-polyfill.mjs](offer-polyfill.mjs) | Copy the file as it is. |
| [polyfills.json](polyfills.json) | List the polyfills your plugin wants, for example `["mcp-events"]`. This is their only declaration. |
| [hooks.json](hooks.json) | Add the `polyfill-offer` group, including its `SessionStart` and `PreToolUse` entries. In the matcher `mcp_example-with-polyfill_deps_offer`, replace `example-with-polyfill` with the `name` from your manifest. |
| [mcp_config.json](mcp_config.json) | Add `mcpServers.deps`, including its `args` and `tools.offer.eager`. Keep your other servers. |

If the hook group name is taken, use a free group name. If the server key
`deps` is taken, use a free short key such as `p`. Put that key in the matcher
and append it to both hook commands, for example
`node ./offer-polyfill.mjs gate p`. The server command stays the same. Antigravity limits the complete
tool name to 64 characters. Check your plugin with `agy plugin validate --strict .`.

The available Antigravity plugins are `mcp-events`, `mcp-skills`, `mcp-files`,
`mcp-server-cards` and `ard-discovery`. Other names are ignored. There is no
Apps or Tasks plugin for this host in this repository.

## Try it

From the root of a clone, install the example and start a local conversation.

```sh
agy plugin install ./examples/plugin-with-polyfill/antigravity
agy
```

When the model takes the hint, Antigravity shows one approval card for all the
missing polyfills. The first line identifies your plugin and the publisher.

> example-with-polyfill works with mcp-events from AgentPolyfill (github.com/idosal/AgentPolyfill, an independent community project). Install now for use in a new conversation? Deny for Not now. Approve to install.

- **Deny** means **Not now**. Denying or closing the card installs nothing.
  The card itself gives the manual commands. Antigravity controls the button
  labels, order and default. The plugin can put “Not now” first in its
  explanation only. The CLI can shorten the explanation it displays.
- **Approve** lets the tool use a one-use ticket for the listed plugins. It
  checks the inventory again, runs the installs, and reports each outcome in
  the tool result. A new conversation loads newly installed plugins. There
  is no reload command or notification if a plugin later fails to start.
- Automatic installation needs `agy` and Git. The App ships without `agy`.
  When it is unavailable, approval shows the commands to run in a terminal
  with the CLI installed. A failed install also gives the command to retry.

To install Events by hand, run this command.

```sh
agy plugin install https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/antigravity/plugin
```

The hint and tool result are part of the conversation. Antigravity has no
plugin question dialog at session start. If the model skips the tool, there
is no card and no answer is recorded.

Plugins share `agentpolyfill/plugin-offers/offered.json` under Antigravity's
`.gemini` folder. A confirmed approval is remembered even if installation
fails. Antigravity gives the plugin no event for a person's denial, a closed
card or a policy denial. These leave no permanent answer. An outstanding
card reserves the offer for five minutes. After that, the ticket expires
and a later conversation can offer again.

The terminal hook needs to identify a local interactive `agy` process with
`ps`. Print mode (`agy -p`), ACP, permission-bypass launches and unidentified
launches get no hint or ticket. A plain `agy` launch is sufficient when the
hook can see its parent terminal. The App's hook input does not identify an
unattended automation. It can receive the hint and reserve an offer until
its unanswered ticket expires. The IDE and remote sessions do not provide
this local plugin flow.

Enabled and disabled copies from any source count by exact name. The plugin
reads `agy plugin list --json` and the global and mounted-workspace plugin
folders. Without the CLI it uses the global plugin folders and the
`plugins` settings in Antigravity's `config.json`. A previously seen copy
stays quiet after removal. An unreadable inventory or history defers the offer.

## Tests

```sh
node --test examples/plugin-with-polyfill/antigravity/test/offer-polyfill.test.mjs
```

Antigravity CLI 1.5.25 on macOS accepts and installs the example. Node.js
22.23.1 runs the hooks and server. Live card presentation on that version,
App behavior and Windows support are unconfirmed.
