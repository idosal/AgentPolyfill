# <img src="site/public/mark.svg" alt="" width="32" height="32"> AgentPolyfill

Use the latest agentic protocols wherever your users are. Bundle AgentPolyfill
into your plugin, and it brings the protocols your server relies on to Claude Code,
Codex, Copilot CLI, OpenCode, Pi, Hermes, Muse Code and Antigravity, so the people
who install your plugin have nothing else to set up. Or install it in your own agent
to open an interactive app inside a tool call, wake an idle session when a deployment
fails, or load a skill straight from an MCP server. It covers MCP extensions such as
Events, Apps, Skills, Tasks and Files, and Agentic Resource Discovery (ARD) for
looking up what a site or registry offers agents.

<a href="https://agentpolyfill.com/media/launch.mp4">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="site/public/media/launch-poster.jpg">
    <img src="https://raw.githubusercontent.com/idosal/AgentPolyfill/media/docs/media/demos/launch.gif" alt="Five MCP workflows in Claude Code and Codex, including DOOM in the terminal and a Cloudflare error waking an idle agent.">
  </picture>
</a>

[Watch the full demo (48 s)](https://agentpolyfill.com/media/launch.mp4) · [Bundle it into your plugin](#bundle-it-into-your-plugin) · [Install it in your agent](#install-it-in-your-agent) · [Supported hosts](#polyfills) · [Documentation](https://agentpolyfill.com)

> AgentPolyfill is an independent community project with no affiliation to the maintainers of supported protocols or the vendors of supported hosts.
> The plugins are experimental and may have unintended effects in your agent sessions or host configuration. Use them at your own risk.

## Bundle it into your plugin

If your plugin's server uses one of these protocols, your plugin can bring the polyfill with it.
One command sets your plugin up, for the polyfills and hosts you choose:

```sh
npx agentpolyfill add events
```

Run `npx agentpolyfill add` on its own at a terminal to be asked which ones instead. An agent can do the setup with the `add-polyfill` skill in the [`polyfill-author` plugin](plugins/polyfill-author).

Your plugin carries a copy of each polyfill, which serves the plugin's own servers, and the person who installs it is asked nothing unless you choose a question. Where ARD can search a registry, it always asks before it starts and before each search. The Apps copy for Claude Code takes its helper programs from the `mcp-apps-cli` release of the same version, and the command says when that release is not published yet. With `--offer` the plugin carries no copy, and the person is asked once, in the host's own way, whether to install the polyfill. The same command lists, refreshes and removes what it added.
The [guide for plugin authors](https://agentpolyfill.com/guide/plugin-authors) lists what each host can carry, and there is an
[example plugin for each host](examples/plugin-with-polyfill).

## Install it in your agent

**Claude Code** · In Claude Code 2.1.329+, install the bundle and start a new session.
It includes Apps, Events and Server Cards.

```text
/plugin install agent-polyfill --marketplace idosal/AgentPolyfill
```

**Codex** · With Codex 0.170+ and Node.js 20+, add the marketplace once, then install Events and Skills for the examples below.
The two `--sparse` paths fetch the plugins alone; without them Codex downloads the whole repository and its history.

```sh
codex plugin marketplace add idosal/AgentPolyfill --sparse .agents/plugins --sparse polyfills
codex plugin add mcp-events@agent-polyfill
codex plugin add mcp-skills@agent-polyfill
```

**Cursor** · Server Cards runs in the Cursor IDE with Node.js 20+. [Install the local plugin](polyfills/server-cards/codex/README.md#cursor-ide).

**Pi** · With Pi 1.6.0 and Node.js 22+, one command installs Apps, Events, Skills, Server Cards and Tasks.

```sh
pi install git:github.com/idosal/AgentPolyfill
```

**Muse Code** · From the root of a clone, with Node.js 22.18+, add the local catalog, then install and approve the plugins you want. [All five install names](https://agentpolyfill.com/guide/getting-started#muse-code).

```sh
muse plugins marketplace add agent-polyfill "$PWD/muse-marketplace.json"
muse plugins install mcp-skill-reference@agent-polyfill
muse plugins approve mcp-skill-reference
```

The [installation guide](https://agentpolyfill.com/guide/getting-started) covers prerequisites, setup and removal for each host, including OpenCode, Antigravity, Copilot CLI, Hermes, T3 Code and Grok Bot.

## Try it

### Play DOOM with MCP Apps

Add the arcade server from your shell, then start Claude Code.

```sh
claude mcp add --transport http arcade https://mcp-apps-arcade.idosalomon.workers.dev/mcp
```

> Load shareware DOOM from the arcade.

Play the game inside the Claude Code terminal, right below the tool call.

### Wake an idle session with MCP Events

Add the demo feed for your host, then start a new session.

```sh
# Claude Code
claude mcp add --transport http feeds https://event-feeds.idosalomon.workers.dev/mcp
# Codex
codex mcp add feeds --url https://event-feeds.idosalomon.workers.dev/mcp
```

> Give me a demo button and tell me what I type when I press it.

Open the link the agent gives you, type a message, and press the button.
The idle session wakes up and tells you what you sent. To finish, ask it to stop watching the demo button.

### Pick a local model quantization with Skills over MCP

Add Hugging Face's MCP server from your shell, then start Codex.

```sh
codex mcp add huggingface --url https://huggingface.co/mcp
```

> Which GGUF quantization should I use to run a 7B model on a 16 GB Mac?

Approve the `huggingface-local-models` skill when prompted. Codex loads it
from Hugging Face and uses its reference files to answer.

[Muse Code and Grok Bot](docs/muse-grok.md) have adapters for Skills, Tasks, Events, Server Cards and ARD. The guide describes what each host can do and includes recordings. Muse Personal Agent and Grok Build were not tested.

On Grok Bot, the [AgentPolyfill plugin](plugins/grok-bot) adds Skills, Tasks, Server Cards and ARD in one install and offers MCP Events when you ask for them.

## Polyfills

Select a host adapter for its install commands, examples and limits.

| Polyfill | What you can do | Host adapters |
| --- | --- | --- |
| [**Apps**](https://agentpolyfill.com/guide/apps) | Play DOOM or explore a chart inside a tool call. | [Claude Code](polyfills/apps/claude-code) · [Pi](polyfills/apps/pi) · [OpenCode terminal (experimental)](polyfills/apps/opencode) |
| [**Events**](https://agentpolyfill.com/guide/events) | Wake an idle agent when a deployment fails. | [Claude Code](polyfills/events/claude-code) · [Codex](polyfills/events/codex) · [Pi](polyfills/events/pi) · [OpenCode](polyfills/events/opencode) · [Antigravity](polyfills/events/antigravity) · [Copilot CLI](polyfills/events/copilot) · [Hermes](polyfills/events/hermes) · [T3 Code](polyfills/events/t3) · [Muse Code](docs/muse-grok.md#install-in-muse) · [Grok Bot (local watcher)](docs/muse-grok.md#set-up-grok-bot) |
| [**Skills**](https://agentpolyfill.com/guide/skills) | Load a skill from Hugging Face to choose a model quantization. | [Codex](polyfills/skills/codex) · [Pi](polyfills/skills/pi) · [OpenCode](polyfills/skills/opencode) · [Antigravity](polyfills/skills/antigravity) · [Hermes](polyfills/skills/hermes) · [Muse Code](docs/muse-grok.md#install-in-muse) · [Grok Bot (experimental discovery)](docs/muse-grok.md#set-up-grok-bot) |
| [**Server Cards**](https://agentpolyfill.com/guide/server-cards) | Find the MCP servers published by `neon.com` and add Neon Docs. | [Claude Code](polyfills/server-cards/claude-code) · [Codex](polyfills/server-cards/codex) · [Cursor IDE](polyfills/server-cards/codex/README.md#cursor-ide) · [Pi](polyfills/server-cards/pi) · [OpenCode](polyfills/server-cards/opencode) · [Antigravity](polyfills/server-cards/antigravity) · [Copilot CLI](polyfills/server-cards/copilot) · [Hermes](polyfills/server-cards/hermes) · [Muse Code](docs/muse-grok.md#install-in-muse) · [Grok Bot (reviewed setup)](docs/muse-grok.md#set-up-grok-bot) |
| [**Tasks**](https://agentpolyfill.com/guide/tasks) | Start a long-running MCP tool and return to the session when it finishes or needs input. | [Codex](polyfills/tasks/codex) · [Pi](polyfills/tasks/pi) · [T3 Code with Pi](polyfills/tasks/t3) · [Copilot CLI (opt-in fallback)](polyfills/tasks/copilot) · [OpenCode terminal and Desktop](polyfills/tasks/opencode) · [Hermes](polyfills/tasks/hermes) · [Native support](polyfills/tasks/host-coverage.md) · [Muse Code](docs/muse-grok.md#install-in-muse) · [Grok Bot (job choices and demos)](polyfills/tasks/grok-bot) |
| [**ARD**](https://agentpolyfill.com/guide/ard) | Find Buildkite’s MCP server by domain or search an ARD registry. | [Claude Code](polyfills/ard/claude-code) · [Codex](polyfills/ard/codex) · [Pi](polyfills/ard/pi) · [OpenCode](polyfills/ard/opencode) · [Antigravity](polyfills/ard/antigravity) · [Copilot CLI](polyfills/ard/copilot) · [Hermes](polyfills/ard/hermes) · [Muse Code](docs/muse-grok.md#install-in-muse) · [Grok Bot (directory lookup)](docs/muse-grok.md#set-up-grok-bot) |

[**Files**](https://agentpolyfill.com/guide/files) is experimental. In [Codex](polyfills/files/codex), [Pi](polyfills/files/pi), [OpenCode](polyfills/files/opencode), [Copilot CLI](polyfills/files/copilot), [Antigravity](polyfills/files/antigravity), [Hermes](polyfills/files/hermes) and [Muse Code](polyfills/files/muse), it saves a file an MCP tool returns on your computer, outside the conversation. It implements the download side of a [draft MCP extension](https://github.com/modelcontextprotocol/experimental-ext-file-uploads) that can change without notice, and is installed on its own.

Agentic Resource Discovery (ARD) is a separate draft protocol. Its plugin asks before sending your query to a registry.

Claude Code handles [Tasks](site/guide/tasks.md#claude-code) in eligible sessions. When its built-in `McpEvents` tool is available, the [Events plugin](site/guide/events.md#native-events-in-claude-code) stays idle unless you configure webhooks.

Claude Code 2.1.332+ includes native Skills in beta. [Migrating from the older plugin](site/guide/skills.md#migrate-from-the-retired-plugin).
The Antigravity App renders MCP Apps natively, and so does OpenCode Desktop 2.5 with its experimental MCP Apps flag. Copilot CLI advertises Skills and its VS Code integration enables Apps. [Copilot compatibility notes](polyfills/events/copilot/README.md#skills-and-apps-in-copilot).

[MCP Apps in iMessage](polyfills/apps/imessage) opens an agent's app reply in Messages. Hermes, Claude Code Channels, Codex, T3 Code, Pi, OpenCode, Copilot CLI, Cursor, Antigravity and Grok Bot can send these replies.

[T3 Code](docs/t3-code.md) uses the underlying agent’s plugins and has a dedicated Events adapter for Codex threads.

## Compatibility and security

- Events, Skills and Apps adapters that open a separate connection to a server cannot reuse the host’s OAuth session. [Host API limitations](docs/host-changes.md)
- Pi Apps uses the originating Pi connection, including its OAuth refresh. [Pi Apps coverage and limits](polyfills/apps/pi/COMPLIANCE.md)
- Codex cannot prompt before a loaded skill reads resources from another server. [Skills in Codex](polyfills/skills/codex)
- When an app omits `ui.csp`, the Claude Code adapter uses a more permissive default content security policy. [Apps conformance](polyfills/apps/claude-code/docs/COMPLIANCE.md)

[Security and vulnerability reporting](SECURITY.md) · [Interoperability results](https://agentpolyfill.com/guide/spec-authors)

## Contributing

To add a host adapter or implement an extension, see the [contributing guide](CONTRIBUTING.md)
and [polyfill contract](docs/polyfill-contract.md). Independently maintained plugins can be listed in the [community directory](community/).

## License

[Apache-2.0](LICENSE).
