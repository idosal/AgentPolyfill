---
description: How a plugin whose MCP server uses an extension brings the polyfill for it along. In Claude Code, one command sets the plugin up, and the person who installs it answers one question.
---

# For plugin authors

Your plugin's MCP server uses an extension, such as MCP Events or MCP Apps,
in a host that has not shipped it. Your plugin can bring the polyfill with it,
so the people who install your plugin don't have to find the polyfill first.

Extensions are optional, so the polyfill stays optional too. Your plugin
installs, loads and does the rest of its work without it.

## Claude Code

### Set your plugin up

In your plugin's folder, name the polyfill your plugin uses:

```sh
curl -fsSL https://raw.githubusercontent.com/idosal/AgentPolyfill/main/examples/plugin-with-polyfill/claude-code/add-polyfill.cjs | node - mcp-events
```

| Extension | Polyfill |
| --- | --- |
| [Events](./events) | `mcp-events` |
| [Apps](./apps) | `mcp-apps-cli` |
| [Server Cards](./server-cards) | `mcp-server-cards` |
| [ARD discovery](./ard) | `ard-discovery` |

The command makes four changes. A second run changes nothing.

| File | Change |
| --- | --- |
| `.claude-plugin/plugin.json` | Adds `"mcp-events@agent-polyfill"` to `optionalDependencies`. |
| `hooks/offer-polyfill.ts` | Writes the [hooks module](https://github.com/idosal/AgentPolyfill/blob/main/examples/plugin-with-polyfill/claude-code/hooks/offer-polyfill.ts). |
| `hooks/hooks.json` | Names the module under `modules`, beside any command hooks. |
| The `marketplace.json` that lists your plugin | Adds `"allowCrossMarketplaceDependenciesOn": ["agent-polyfill"]`. |

- A plugin has one hooks module. If yours has one already, the command leaves
  it alone and prints the two lines that call `offerPolyfills(on)` from it.
- If your marketplace file is in another repository, the command prints the
  line to add there.
- Check the result with `claude plugin validate .`.

The command needs Node.js 18 or later and was checked with Node.js 22. To make
the changes by hand, copy them from the
[example plugin](https://github.com/idosal/AgentPolyfill/tree/main/examples/plugin-with-polyfill/claude-code).
The module takes the polyfills from your `optionalDependencies`, so they are
named in one place.

### What the person who installs your plugin sees

**They have added the AgentPolyfill marketplace.** Claude Code installs and
enables the polyfill with your plugin. There is nothing to answer. This needs
Claude Code 2.1.331 or 2.1.332; 2.1.329 ignores `optionalDependencies`, and
the question below covers it.

**They have not.** In their next session at the prompt, Claude Code's own
question dialog asks once:

> acme-deploys works with the mcp-events plugin from AgentPolyfill
> (github.com/idosal/AgentPolyfill, an independent community project), which
> is not installed. Install it?

- **Install.** The module adds the AgentPolyfill marketplace, installs the
  polyfill and reloads plugins. The polyfill works in that same session.
  Adding the marketplace downloads this repository, about 270 MB, which is
  most of the wait.
- **Not now**, or a dismissed dialog. Nothing is installed. A notice gives the
  line to type later.

The question is not part of the conversation, and nothing is sent to the
model. It is asked once for each polyfill.

- A polyfill that is installed, or turned off, is not asked about. A copy from
  another marketplace counts as installed.
- An unattended run (`claude -p`, the SDK) is not asked. The question waits
  for a session with a person.
- Where the module cannot tell what is installed, it asks nothing and looks
  again in the next session.

Checked in Claude Code 2.1.329 and 2.1.332, in the terminal. It has not been
checked on Windows.

### What the module runs

The module installs nothing without the Install answer. It does the following:

- It reads your plugin's own `plugin.json`.
- It runs `claude plugin list --json` to see what is installed. Where the
  `claude` command cannot be run, it reads `installed_plugins.json` in Claude
  Code's config folder.
- After Install, it runs `claude plugin marketplace list --json`,
  `claude plugin marketplace add idosal/AgentPolyfill` if the marketplace is
  missing, `claude plugin install mcp-events@agent-polyfill`, and then
  `/reload-plugins`.
- It remembers that it asked in your plugin's store.

Where the `claude` command cannot be run, or an install fails, a notice says
so and gives the line to type.

### Why it asks

The module could install the polyfill without a question. It asks because the
install adds a marketplace and another publisher's plugin, and that choice is
the person's. Claude Code installs dependencies only from marketplaces the
person has added, for the same reason.

### One copy

Don't list the polyfill in your own marketplace or copy its files into your
plugin. That makes a second plugin, `mcp-events@acme` beside
`mcp-events@agent-polyfill`, and Claude Code enables both for someone who also
installs the polyfill from this project. The dependency names this project's
copy, the one that receives updates.

### Removing it

- The person can turn the polyfill off or uninstall it. Your plugin keeps
  loading. Claude Code does not install the polyfill again when your plugin
  updates, and the module does not ask again.
- A polyfill that came in as a dependency is removed by `claude plugin prune`
  once your plugin is uninstalled. One installed through the question stays
  until the person uninstalls it.

### When Claude Code ships the extension

A polyfill can leave the marketplace once Claude Code supports its extension,
as the [Skills polyfill](./skills#migrate-from-the-retired-plugin) did. Claude
Code skips an optional dependency on a plugin the marketplace no longer lists,
and your plugin still loads. An install from the question would fail, so
remove the entry from `optionalDependencies` in your next release. With no
entries left, the module asks nothing.

## Other hosts

Codex, Copilot CLI, Pi and OpenCode document no way for a plugin to install
another plugin. Put the polyfill's install line beside your own in your
instructions. [Getting started](./getting-started#install) has it for each
host.

A Codex or Copilot CLI marketplace can list a plugin from another repository,
and a Pi package can bundle another package's extensions. Each is a separate
copy of the polyfill, apart from the one this project's install line gives, so
prefer the two install lines.
