# <img src="site/public/mark.svg" alt="" width="32" height="32"> AgentPolyfill

AgentPolyfill lets coding agents use features their MCP servers already offer.
Load a skill from Hugging Face, wake an idle session when a deployment fails,
or open an interactive app inside a tool call.

Install a polyfill in your agent or ship it with the plugin that connects your server.

[Check compatibility](#compatibility) · [Bundle with your plugin](#bundle-it-into-your-plugin) · [Install in your agent](#install-it-in-your-agent) · [Watch the demo (48s)](https://agentpolyfill.com/media/launch.mp4)

<a href="https://agentpolyfill.com/media/launch.mp4">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="site/public/media/launch-poster.jpg">
    <img src="https://raw.githubusercontent.com/idosal/AgentPolyfill/media/docs/media/demos/launch.gif" alt="Five MCP workflows in Claude Code and Codex, including DOOM in the terminal and a Cloudflare error waking an idle agent.">
  </picture>
</a>

<a id="polyfills"></a>

## Compatibility

**Bundle** adapters work on their own or inside your plugin. **Native** features
come with the host. **Both** marks partial native support with a bundle available.
**Plugin** requires a separate install. A dash indicates no documented integration.

<!-- compatibility:start -->

| Host | [Skills](https://agentpolyfill.com/guide/skills) | [Events](https://agentpolyfill.com/guide/events) | [Tasks](https://agentpolyfill.com/guide/tasks) | [Apps](https://agentpolyfill.com/guide/apps) | [Files](https://agentpolyfill.com/guide/files) | [Server Cards](https://agentpolyfill.com/guide/server-cards) | [ARD](https://agentpolyfill.com/guide/ard) |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| [Claude Code](https://agentpolyfill.com/guide/getting-started#claude-code) | Native | Both | Native | Bundle | Native | Bundle | Bundle |
| [Codex](https://agentpolyfill.com/guide/getting-started#codex) | Bundle | Bundle | Bundle | — | Bundle | Bundle | Bundle |
| [Pi](https://agentpolyfill.com/guide/getting-started#pi) | Bundle | Bundle | Bundle | Bundle | Bundle | Bundle | Bundle |
| [OpenCode](https://agentpolyfill.com/guide/getting-started#opencode) | Bundle | Both | Bundle | Native + plugin | Bundle | Bundle | Bundle |
| [Copilot CLI](https://agentpolyfill.com/guide/getting-started#github-copilot-cli) | Native | Bundle | Both | — | Bundle | Bundle | Bundle |
| [Hermes](https://agentpolyfill.com/guide/getting-started#hermes-agent) | Bundle | Both | Bundle | — | Bundle | Bundle | Bundle |
| [Antigravity](https://agentpolyfill.com/guide/getting-started#antigravity) | Bundle | Bundle | — | Native | Bundle | Bundle | Bundle |
| [Muse Code](https://agentpolyfill.com/guide/getting-started#muse-code) | Bundle | Bundle | Bundle | — | Bundle | Bundle | Bundle |
| [Cursor IDE](https://agentpolyfill.com/guide/getting-started#cursor-ide) | — | — | — | Native | — | Plugin | — |
| [T3 Code](https://agentpolyfill.com/guide/getting-started#t3-code) | — | Codex | Pi | Native | Pi | — | — |
| [Grok Bot](https://agentpolyfill.com/guide/getting-started#grok-bot) | Connector | Watcher | Connector | — | — | Helper | Helper |

<!-- compatibility:end -->

[Filter by feature or support type](https://agentpolyfill.com/compatibility) · [Versions and limitations](https://agentpolyfill.com/compatibility#host-notes)

- **OpenCode** handles compatible push events. AgentPolyfill covers polling, webhooks and other push schemas. In 2.5, Apps requires an experimental flag on Desktop and a separate plugin in the terminal.
- **Claude Code** handles push and polling when `McpEvents` is available. The plugin adds webhooks. Native Skills and directory connector Files are in beta. Tasks requires an eligible profile.
- **Copilot CLI** can start and poll tasks in experimental builds. The [Tasks fallback](https://agentpolyfill.com/guide/tasks#github-copilot-cli) is opt-in.
- **Hermes** handles webhooks for servers configured with `events: true`.

[Files](https://agentpolyfill.com/guide/files) supports uploads and downloads with approval and follows an experimental draft.
[ARD](https://agentpolyfill.com/guide/ard) (Agentic Resource Discovery) looks up domains and registries. Muse Code and Grok Bot support domain lookup only.

## Bundle it into your plugin

Run the command in the **host plugin** that registers your MCP server. For example,
if your package includes a Pi extension and an OpenCode plugin, this adds Skills
and Events to both.

```sh
npx agentpolyfill add skills events --host pi,opencode
```

Commit the generated files and ship them with the plugin. Users install your
plugin once. Adding a server URL or a stdio command alone doesn't load host plugins.

To choose features interactively, run `npx agentpolyfill add`. To detect them
from a trusted server, use `npx agentpolyfill add --auto`. This starts configured
stdio servers and contacts HTTP endpoints. For servers registered in code,
[provide a probe configuration](examples/plugin-with-polyfill#choose-bundles-from-server-capabilities).
Add Server Cards and ARD explicitly.

[Publisher guide](https://agentpolyfill.com/guide/plugin-authors) · [Example plugins](examples/plugin-with-polyfill) · [Setup skill](plugins/polyfill-author)

<a id="try-it"></a>

## Install it in your agent

Choose a host below or open the [installation guide](https://agentpolyfill.com/guide/getting-started)
for prerequisites, other hosts and removal instructions.

<details>
<summary><strong>Claude Code</strong> · Open an MCP App in the terminal</summary>

In Claude Code 2.1.329+, install Apps, Events and Server Cards together.

```text
/plugin install agent-polyfill --marketplace idosal/AgentPolyfill
```

Add the arcade server from your shell, then start a new session.

```sh
claude mcp add --transport http arcade https://mcp-apps-arcade.idosalomon.workers.dev/mcp
```

> Load shareware DOOM from the arcade.

</details>

<details>
<summary><strong>Codex</strong> · Wake an idle session with MCP Events</summary>

With Codex 0.170+ and Node.js 20+, install Events and add the demo feed.

```sh
codex plugin marketplace add idosal/AgentPolyfill --sparse .agents/plugins --sparse polyfills
codex plugin add mcp-events@agent-polyfill
codex mcp add feeds --url https://event-feeds.idosalomon.workers.dev/mcp
```

> Give me a demo button and tell me what I type when I press it.

Open the link, type a message and press the button. The session wakes and reports
your message. Ask it to stop watching when you're done.

</details>

<details>
<summary><strong>Pi</strong> · Load a skill from Hugging Face</summary>

With Pi 1.6.0 and Node.js 22+, install the Pi package and connect Hugging Face.

```sh
pi install git:github.com/idosal/AgentPolyfill
pi mcp add huggingface --url https://huggingface.co/mcp
```

Start Pi, ask the question below and [review the skill](https://agentpolyfill.com/guide/skills#in-pi) when prompted.

> Use Hugging Face’s `huggingface-local-models` skill to choose a GGUF quantization for a 7B model on a 16 GB Mac.

</details>

<details>
<summary><strong>OpenCode</strong> · Install Skills and Events</summary>

With OpenCode 2.4+, run these commands and reopen the project.

```sh
opencode plugin add 'github:idosal/AgentPolyfill#main::path:polyfills/skills/opencode/plugin'
opencode plugin add 'github:idosal/AgentPolyfill#main::path:polyfills/events/opencode/plugin'
```

Server skills appear in OpenCode’s skill catalog. Manage native push watches
with `/automation` and plugin watches with `mcp_events_list_watches`.

</details>

[Cursor IDE](https://agentpolyfill.com/guide/getting-started#cursor-ide) · [Muse Code and Grok Bot](docs/muse-grok.md) · [T3 Code](docs/t3-code.md) · [MCP Apps in iMessage](polyfills/apps/imessage)

<a id="compatibility-and-security"></a>

## Permissions and limits

- Some adapters open their own MCP connection and cannot reuse a host's OAuth session. [Connection limits](docs/host-changes.md)
- Codex cannot prompt before a loaded skill reads another server’s resources. [Skills in Codex](polyfills/skills/codex)
- The Claude Code Apps adapter uses a more permissive default content security policy when an app omits `ui.csp`. [Apps conformance](polyfills/apps/claude-code/docs/COMPLIANCE.md)

AgentPolyfill is an independent community project, unaffiliated with the protocol
maintainers and host vendors. The plugins are experimental and may change your
agent sessions or host configuration. Use them at your own risk.

[Report a vulnerability](SECURITY.md) · [Interoperability results](https://agentpolyfill.com/guide/spec-authors)

## Contributing

See the [contributing guide](CONTRIBUTING.md) and [polyfill contract](docs/polyfill-contract.md)
to add a host or protocol. List independently maintained plugins in the [community directory](community/).

[Apache-2.0 license](LICENSE)
