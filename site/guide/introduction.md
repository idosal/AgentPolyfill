---
description: The agentic protocols AgentPolyfill brings to each agent host, including built-in support and links to the plugins.
---

# Introduction

An agentic protocol, such as an MCP extension or Agentic Resource Discovery
(ARD), defines what a server or site offers and what the agent does with it.
AgentPolyfill implements the agent's side as a plugin for each host, so a server
or site that uses the protocol works in that host without changing its code.
You can bundle these polyfills into your own plugin, so the people who install
it get the protocols in whichever of these hosts they use, or install them in
your own agent.

## The polyfills

- **[Events](./events)** — Watch an MCP server for events such as failed deployments or new releases.
- **[Skills](./skills)** — List skills an MCP server publishes and load their instructions and files on demand.
- **[Server Cards](./server-cards)** — Find the MCP servers a domain publishes and add a selected server to your host.
- **[Apps](./apps)** — Use an MCP tool’s interface with the mouse and keyboard, inline in the Claude Code or Pi terminal or beside the conversation in the OpenCode terminal.
- **[Tasks](./tasks)** — Start a long-running MCP tool and check on it, or return to it when it finishes or needs input.
- **[Files](./files)** (experimental) — Send a local file to an MCP tool or save a file it returns, with your approval for each call. Files follows a draft extension that can change.
- **[ARD](./ard)** — Look up a domain’s `ard.json` or search an Agentic Resource Discovery registry.

ARD finds MCP servers: domain
lookups read a public catalog, and registry searches send the query to your
chosen registry after approval.

| Host | Events | Skills | Server Cards | Apps | Tasks | ARD | Files |
|---|---|---|---|---|---|---|---|
| [Claude Code](./getting-started#claude-code) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/claude-code) | Native (beta) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/server-cards/claude-code) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/apps/claude-code) | Native² | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/ard/claude-code) | [Native for directory connectors (beta)](./files#claude-code) |
| [Codex](./getting-started#codex) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/codex) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/skills/codex) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/server-cards/codex) | — | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/tasks/codex) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/ard/codex) | [Plugin](./files#codex) |
| [Cursor IDE](./getting-started#cursor-ide) | — | — | [Plugin](./server-cards#in-cursor-ide) | [Native](https://cursor.com/help/customization/mcp) | — | — | — |
| [Pi](./getting-started#pi) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/pi) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/skills/pi) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/server-cards/pi) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/apps/pi) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/tasks/pi) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/ard/pi) | [Plugin](./files#pi) |
| [OpenCode](./getting-started#opencode) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/opencode) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/skills/opencode) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/server-cards/opencode) | Native in Desktop (flag); [terminal plugin](./apps#opencode) | [Plugin](./tasks#opencode) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/ard/opencode) | [Plugin](./files#opencode) |
| [Google Antigravity](./getting-started#antigravity) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/antigravity) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/skills/antigravity) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/server-cards/antigravity) | Native in App | — | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/ard/antigravity) | [Plugin](./files#antigravity) |
| [GitHub Copilot CLI](./getting-started#github-copilot-cli) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/copilot) | Native¹ | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/server-cards/copilot) | VS Code only¹ | [Opt-in fallback](./tasks#github-copilot-cli) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/ard/copilot) | [Plugin](./files#copilot-cli) |
| [Hermes Agent](./getting-started#hermes-agent) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/hermes) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/skills/hermes) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/server-cards/hermes) | — | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/tasks/hermes) | [Plugin](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/ard/hermes) | [Plugin](./files#hermes) |
| [T3 Code](./getting-started#t3-code) | [Codex adapter](./events) | — | — | [Native](./apps#in-t3-code) | [Pi provider](./tasks#t3-code-with-pi) | — | [Pi provider](./files#pi) |
| [Muse Code](./getting-started#muse-code) | [Plugin](./events#in-muse-code) | [Plugin](./skills#in-muse-code) | [Plugin](./server-cards#in-muse-code) | — | [Plugin](./tasks#muse-code) | [Plugin, domain lookup only](./ard#in-muse-code) | [Plugin](./files#muse-code) |
| [Grok Bot](./getting-started#grok-bot) | [Local watcher](./events#in-grok-bot) | [Experimental](./skills#in-grok-bot) | [Local helper](./server-cards#in-grok-bot) | — | [Connector](./tasks#grok-bot) | [Local helper, domain lookup only](./ard#in-grok-bot) | — |

A dash means AgentPolyfill has no integration for that host. It says nothing about the host’s own support.

¹ Copilot CLI advertises Skills. Its VS Code integration enables Apps. See the [Copilot compatibility notes](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/copilot/README.md#skills-and-apps-in-copilot) for the tested scope.

² Claude Code supports MCP Tasks itself in eligible profiles. See [Tasks](./tasks#claude-code).

## Muse Code and Grok Bot

These integrations were tested in Muse Code 1.4.25 and in a signed-in Grok
Bot (1.3.0 for Skills and the basic Tasks run, 1.4.0 for task choices). Muse Personal Agent and
Grok Build are separate products outside the scope of these trials.

- **Muse Code** installs six local plugins from a clone. Publisher skills
  appear in Muse’s own skill list, and a Mac dialog asks before a publisher
  file is read. An approved private watch woke an idle terminal, but in that
  trial Muse did not show the ticket on its own. Server Cards and ARD return a
  `muse mcp add` command for you to review and run.
- **Grok Bot** lets the owner install the Skills and Tasks connectors through
  **Connect apps**. Events uses a separate watcher and a Grok routine. In the Bot’s ordinary chat, a Tasks connector completed a basic
  job and returned the publisher’s receipt. Public publisher skills worked on
  a retry, after approval on the owner’s Mac. A protected publisher, connected
  only through Grok’s **Connect apps** login, still fails in a fresh chat. A
  watcher on the owner’s machine delivered ticket alerts to a Grok routine
  before and after a restart. For Server Cards and ARD, a local helper
  prepares connector details or a draft message. Installing the connector is
  a separate step in Grok.
- **Tasks in both** starts, checks and cancels allowlisted jobs. Completion
  requires a status check. Grok’s optional chat buttons let you pick a
  preference while a job is running. [Watch the report export](./tasks#report-export).

The [Muse Code and Grok Bot guide](https://github.com/idosal/AgentPolyfill/blob/main/docs/muse-grok.md)
has the full setup, test record and recordings.

## T3 Code

T3 Code runs the plugins installed for its underlying agent. Codex threads use a
[dedicated Events adapter](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/t3). T3 Code
renders MCP Apps itself. Its Codex integration cancels the approval forms used
by Skills, Server Cards and ARD. See [T3 Code setup](./getting-started#t3-code).

For Tasks, choose Pi as the thread’s provider and install the Pi Tasks
extension. [Tasks in T3 Code](./tasks#t3-code-with-pi).

## Install a plugin

The [installation guide](./getting-started) lists prerequisites and commands
for each host. Each plugin documents its supported specification revision and
known limits. See [how the adapters connect to servers](./how-it-works) for
transport and authentication details, and [security](./security) for permissions
and data handling.
