---
description: How a plugin whose MCP server uses an extension brings the polyfill for it along, host by host. What the plugin author adds, and what the person who installs the plugin sees.
---

# For plugin authors

Your plugin's MCP server uses an extension, such as MCP Events or MCP Apps,
in a host that has not shipped it. Your plugin can bring the polyfill with it,
so the people who install your plugin don't have to find the polyfill first.

Extensions are optional, so the polyfill stays optional too. Your plugin
installs, loads and does the rest of its work without it.

## Set your plugin up

In your plugin's folder, name the extension your plugin uses:

```sh
curl -fsSL https://raw.githubusercontent.com/idosal/AgentPolyfill/main/examples/plugin-with-polyfill/add-polyfill.cjs | node - events
```

The extensions are `events`, `apps`, `skills`, `server-cards`, `tasks` and
`ard`. The command uses each host's own plugin name for the polyfill, and
skips a host that has no polyfill for that extension.

- It sets up every host the folder is certainly a plugin for: Claude Code
  (`.claude-plugin/plugin.json`), Codex (`.codex-plugin/plugin.json`), Pi (a
  `package.json` with a `pi` key), Muse Code (`.muse-plugin/plugin.json`) and
  Hermes (`plugin.yaml` beside `__init__.py`).
- Copilot CLI, OpenCode and Antigravity plugins are not certain from their
  files alone. Name them: `node - --host copilot events`.
- It keeps the rest of your files as they were, and a second run changes
  nothing. Where it cannot make an edit safely, it prints the lines to add.

The command needs Node.js 18 or later. To make the changes by hand, each
host's example below lists them.

## What each host allows

Each host gives a plugin a different way to ask the person, so the experience
differs. The rule is the same in all of them: nothing is installed without the
person's own answer, and each polyfill is asked about once.

| Host | The question | When | The polyfill works |
| --- | --- | --- | --- |
| [Claude Code](#claude-code) | Claude Code's question dialog | At session start | In that session |
| [Copilot CLI](#copilot-cli) | Copilot's dialog | Before the first message | In that session |
| [Pi](#pi) | Pi's dialog | At startup | In that session |
| [OpenCode](#opencode) | A terminal dialog | When the terminal opens the project | In that session |
| [Codex](#codex) | Codex's form | On your server's first tool call from a person | In the next session |
| [Hermes](#hermes) | Hermes's picker, opened by a tool the agent calls or by a slash command | On the first turn | In the next session |
| [Antigravity](#antigravity) | Antigravity's approval card, on a tool the agent calls | In a new conversation | In the next conversation |
| [Muse Code](#muse-code) | None. One notice with the lines to run | At session start | After the person approves it, in a new session |

Everywhere:

- "Not now" comes first where the host lets a plugin order the choices, and a
  dismissal installs nothing.
- A polyfill that is installed, or turned off, is not asked about. A copy from
  another marketplace or source counts as installed, so a second copy is never
  offered.
- An unattended run is not asked. Where a piece cannot tell what is installed,
  it asks nothing and looks again next time.
- On "Not now" or a failed install, the person is given the lines to type.

### A server that ships inside your plugin

The Events, Skills, Tasks, Apps and Files polyfills act on MCP servers the
person uses. In Pi and OpenCode that includes a server a plugin ships. In
Claude Code, Codex, Copilot CLI, Antigravity, Hermes and Muse Code they read
the person's own configuration, and do not serve a server that a plugin ships.

So if your plugin ships its server, installing the polyfill is not enough on
those six hosts: the person also has to add your server to their own
configuration. Server Cards and ARD discovery find servers by domain and are
not affected.

## Claude Code

The polyfill is an entry in your `optionalDependencies`, and a hooks module
asks where it is missing.
[Example and files](https://github.com/idosal/AgentPolyfill/tree/main/examples/plugin-with-polyfill/claude-code).

| File | Change |
| --- | --- |
| `.claude-plugin/plugin.json` | Adds `"mcp-events@agent-polyfill"` to `optionalDependencies`. The polyfills are named here and nowhere else. |
| `hooks/offer-polyfill.ts` | The hooks module. |
| `hooks/hooks.json` | Names the module under `modules`, beside any command hooks. |
| The `marketplace.json` that lists your plugin | Adds `"allowCrossMarketplaceDependenciesOn": ["agent-polyfill"]`. |

A plugin has one hooks module. If yours has one already, it calls
`offerPolyfills(on)` from its own `register`.

**They have added the AgentPolyfill marketplace.** Claude Code installs and
enables the polyfill with your plugin, with nothing to answer. This needs
Claude Code 2.1.331 or 2.1.332; 2.1.329 ignores `optionalDependencies`, and the
question covers it.

**They have not.** In their next session at the prompt, Claude Code's own
question dialog asks once:

> acme-deploys works with the mcp-events plugin from AgentPolyfill
> (github.com/idosal/AgentPolyfill, an independent community project), which
> is not installed. Install it?

On Install, the module adds the AgentPolyfill marketplace, installs the
polyfill and reloads plugins, so it works in that same session. Adding the
marketplace downloads this repository, which is most of the wait. The question
is not part of the conversation, and nothing is sent to the model.

The module runs `claude plugin list --json` to see what is installed, and
after Install `claude plugin marketplace add idosal/AgentPolyfill`,
`claude plugin install mcp-events@agent-polyfill` and `/reload-plugins`. Where
the `claude` command cannot be run, a notice gives the line to type.

Checked in Claude Code 2.1.329 and 2.1.332, in the terminal. Not checked on
Windows.

## Copilot CLI

An extension asks in Copilot's own dialog, installs, and reloads plugins.
[Example and files](https://github.com/idosal/AgentPolyfill/tree/main/examples/plugin-with-polyfill/copilot).

- You add `extensions/offer-polyfill/extension.mjs`, a `polyfills.json` beside
  it that names the polyfills, and `"extensions": "extensions/"` in
  `plugin.json`.
- Extensions need Copilot's experimental mode. Copilot first asks the person
  whether to launch the extension, and after an install asks again for the
  polyfill's own extension. Those prompts are Copilot's.
- If a marketplace named `agent-polyfill` is already registered, it must be
  this project's repository or a clone whose origin is. Otherwise nothing is
  installed and the line to type is given.

Checked in Copilot CLI 1.0.121 on macOS.

## Pi

An extension asks at startup. In Pi, one install adds every AgentPolyfill form
at once (Apps, Events, Skills, Server Cards and Tasks), and the question says
so.
[Example and files](https://github.com/idosal/AgentPolyfill/tree/main/examples/plugin-with-polyfill/pi).

- You add `offer-polyfill.ts` to `pi.extensions` and name the forms you use in
  a top-level `"agentPolyfill": ["events"]` in `package.json`.
- On Install it runs `pi install git:github.com/idosal/AgentPolyfill` and
  reloads the session when it is idle. Otherwise a notice says to run
  `/reload`.
- If any of the five forms is already installed, it offers nothing. ARD is
  installed from a clone and cannot be offered.
- An RPC client can be unattended while Pi reports a dialog; the client has to
  put the question to a person.

Checked in Pi 1.6.0 on macOS.

## OpenCode

A terminal part asks in OpenCode's dialog and installs for all projects.
[Example and files](https://github.com/idosal/AgentPolyfill/tree/main/examples/plugin-with-polyfill/opencode).

- You add `offer-polyfill.mjs`, export it as `./tui` in `package.json`, and
  name the polyfills in a top-level `"agentPolyfill": ["mcp-events"]`. A
  plugin with a terminal part of its own calls `offerPolyfills(context)` from
  it.
- On Install it runs one `opencode plugin add` for each polyfill and checks
  that it loaded. If it has not, a notice says to reopen the project.
- The desktop app, unattended runs, remote workspaces and a terminal started
  with `--server` are not asked. Tasks is installed from a clone and cannot be
  offered.

Checked in OpenCode 2.4.1 on macOS.

## Codex

A Codex plugin can ask only from its MCP server, so one file starts your
server and relays it unchanged.
[Example and files](https://github.com/idosal/AgentPolyfill/tree/main/examples/plugin-with-polyfill/codex).

- You add `offer-polyfill.mjs` and a `polyfills.json` that names the
  polyfills, and change one local server's entry in your MCP config so that
  the file starts it: `"args": ["./offer-polyfill.mjs", "--", "node",
  "./server.mjs"]`, with `CODEX_HOME` and `CODEX_CLI_PATH` in `env_vars`.
- The file is found from the plugin's folder, so the server's entry needs a
  `cwd` there. Codex starts a server that has no `cwd` in the session's
  folder; the setup command leaves such a server where it is and prints the
  entry to use if your server does not need the session's folder.
- The question is Codex's form, shown on your server's first tool call from a
  person. Your tool's result is not changed; if an install fails, one text
  block with the lines to type is added to that one result.
- The polyfill loads in the next Codex session. Codex has no reload a plugin
  can call.
- A plugin whose only server is remote runs no local code and cannot ask.
  `codex exec` is not asked. Codex returns the same answer for a person's bare
  decline and for a policy that hides the form, so that case can be asked
  again.
- If a marketplace named `agent-polyfill` is already registered, it must be
  this project's repository, or a clone whose origin is.

Checked in Codex CLI 0.172.0 on macOS.

## Hermes

Hermes hooks cannot ask, so the question is opened by a tool or a slash
command.
[Example and files](https://github.com/idosal/AgentPolyfill/tree/main/examples/plugin-with-polyfill/hermes).

- You add `_offer_polyfill.py`, call `offer_polyfills(ctx)` from your
  `register(ctx)`, and name the polyfills in `requires_plugins` in
  `plugin.yaml`, with the tool and two hooks it provides.
- On the first turn of a local session, the agent is given one line saying it
  may open the question. It calls the plugin's `offer_polyfill` tool, which
  opens Hermes's own picker. The person can open the same picker without the
  agent, with `/<your-plugin>-polyfills`.
- Where Hermes approves without asking (`--yolo`, `-z`, approvals turned off),
  nothing is installed and the line to type is given.
- A new plugin's hooks are live at once; its tools wait for the next session.
  Events also needs `allow_gateway_injection` granted in Hermes's settings to
  wake a session.

Checked in Hermes Agent 0.23.6 on macOS.

## Antigravity

Antigravity gives a plugin no question at session start. The one question it
can show is its approval card on a tool call.
[Example and files](https://github.com/idosal/AgentPolyfill/tree/main/examples/plugin-with-polyfill/antigravity).

- You add `offer-polyfill.mjs`, a `polyfills.json`, two entries in
  `hooks.json` and one server in `mcp_config.json`.
- A session-start hook gives the agent one short hint. The agent calls the
  plugin's tool, and a hook raises Antigravity's approval card with the
  question. The tool installs only with the one-use ticket that hook issues,
  so an approval cached or given elsewhere installs nothing. Denying the card
  is "Not now".
- Antigravity does not tell a plugin that a card was denied or dismissed, so
  an unanswered card can be offered again in a later conversation.
- The polyfill loads in a new conversation. Installing needs Git and the
  `agy` command; the App ships none, and then the lines to run are given.
- The approval card itself has not been checked in a live session.

Checked with the Antigravity CLI 1.5.25 on macOS.

## Muse Code

Muse gives a plugin no way to ask, and approving a plugin is Muse's own
consent step. So this piece is a notice.
[Example and files](https://github.com/idosal/AgentPolyfill/tree/main/examples/plugin-with-polyfill/muse).

- You add `hooks/offer-polyfill.mjs`, a `polyfills.json` beside it, and a
  `SessionStart` hook entry in `.muse-plugin/plugin.json`. The Muse names
  differ: Events is `mcp-event-monitor`.
- In a terminal session, the person sees one status notice naming your plugin
  and the polyfill, with the lines to run. It never runs
  `muse plugins install` or `muse plugins approve` itself.
- AgentPolyfill's Muse plugins are installed from a clone of this repository.
  Approvals take effect in a new session.

Checked in Muse Code 1.4.25 on macOS.

## T3 Code, Cursor and Grok Bot

- T3 Code has no plugin layer of its own. Its threads load the underlying
  agent's plugins, so the Claude Code and Codex pieces apply there, within
  what T3 Code shows of each agent's questions.
- Cursor plugins cannot ask a question or install another plugin, and Grok Bot
  has no plugin code that runs at session start. For both, put the polyfill's
  install line beside your own. [Getting started](./getting-started#install)
  has it for each host.

## Why it asks

Each piece could install the polyfill without a question. It asks because the
install adds another publisher's plugin, and often a marketplace, and that
choice is the person's.

## One copy

Don't list the polyfill in your own marketplace or copy its files into your
plugin. That makes a second plugin beside this project's, and a host can load
both for someone who also installs the polyfill from here. The pieces above
install this project's copy, the one that receives updates.

## Removing it

- The person can turn the polyfill off or uninstall it. Your plugin keeps
  loading, and it is not asked about again.
- In Claude Code, a polyfill that came in as a dependency is removed by
  `claude plugin prune` once your plugin is uninstalled. One installed through
  the question stays until the person uninstalls it.

## When the host ships the extension

A polyfill can leave this project once a host supports its extension, as the
[Skills polyfill](./skills#migrate-from-the-retired-plugin) did in Claude
Code. An install from the question would then fail, so remove the polyfill
from the one place your plugin names it in your next release. With none named,
the piece asks nothing.
