# A plugin that brings a polyfill with it

An example Claude Code plugin whose MCP server would use MCP Events. It names
`mcp-events` as an optional dependency, and where the polyfill is missing,
Claude Code asks once whether to install it. On Install, the polyfill is
installed and loaded in the same session. The
[guide for plugin authors](https://agentpolyfill.com/guide/plugin-authors)
explains each part.

## Set your own plugin up

In Claude Code the setup command bundles Events, so your plugin carries its
own copy. With `--offer` it sets up the offer this example shows instead. In
your plugin's folder:

```sh
curl -fsSL https://raw.githubusercontent.com/idosal/AgentPolyfill/main/examples/plugin-with-polyfill/add-polyfill.cjs | node - --offer events
```

From a clone of this repository, the same script takes the plugin's folder:

```sh
node examples/plugin-with-polyfill/add-polyfill.cjs --plugin ../my-plugin --offer events
```

A polyfill that Claude Code cannot bundle, such as `apps`, is offered without
the option. Either way the command makes these four changes:

| File | What it holds |
| --- | --- |
| [`.claude-plugin/plugin.json`](.claude-plugin/plugin.json) | The `optionalDependencies` entry. The polyfills are named here and nowhere else. |
| [`hooks/offer-polyfill.ts`](hooks/offer-polyfill.ts) | The hooks module, copied as it is. It installs nothing without the person's answer. |
| [`hooks/hooks.json`](hooks/hooks.json) | The module's entry. |
| Your marketplace file | `"allowCrossMarketplaceDependenciesOn": ["agent-polyfill"]`. |

## Try it

From the root of a clone, start Claude Code with the example loaded:

```sh
claude --plugin-dir examples/plugin-with-polyfill/claude-code
```

If no plugin named `mcp-events` is installed, Claude Code asks whether to
install it. It asks once.

## Tests

```sh
claude plugin test examples/plugin-with-polyfill/claude-code
```

It runs the module's tests against Claude Code's engine, with stand-ins for
the `claude` command, the files and the question dialog. The setup script's
tests are in [`../test`](../test). Checked with Claude Code 2.1.332.
