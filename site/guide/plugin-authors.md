---
description: How a plugin whose MCP server uses an extension brings the polyfill for it along, host by host. One command bundles the polyfill where it can be bundled and offers the install elsewhere. What the plugin author adds, and what the person who installs the plugin sees.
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
`ard`. For each host your folder is a plugin for, the command does one of two
things:

- **It bundles the polyfill**, where the polyfill can be bundled. Your plugin
  carries a copy that serves your plugin's own MCP servers and nothing else.
  The people who install your plugin install nothing more and, unless you
  choose otherwise, are asked nothing.
- **It sets up an offer**, everywhere else. The person is asked once, in the
  host's own way, whether to install the polyfill.

| Host | Bundled | Offered |
| --- | --- | --- |
| [Claude Code](#claude-code) | Events | Apps, Server Cards, ARD |
| [Codex](#codex) | Events | Skills, Tasks, Server Cards, ARD |
| [Copilot CLI](#copilot-cli) | Events | Tasks, Server Cards, ARD |
| [Pi](#pi) | Events | Apps, Skills, Tasks, Server Cards |
| [OpenCode](#opencode) | Events | Skills, Server Cards, ARD |
| [Hermes](#hermes) | Events | Skills, Tasks, Server Cards, ARD |
| [Antigravity](#antigravity) | Events | Skills, Server Cards, ARD |
| [Muse Code](#muse-code) | Events | Skills, Tasks, Server Cards, ARD |

- It sets up every host the folder is certainly a plugin for: Claude Code
  (`.claude-plugin/plugin.json`), Codex (`.codex-plugin/plugin.json`), Pi (a
  `package.json` with a `pi` key), Muse Code (`.muse-plugin/plugin.json`) and
  Hermes (`plugin.yaml` beside `__init__.py`).
- Copilot CLI, OpenCode and Antigravity plugins are not certain from their
  files alone. Name them: `node - --host copilot events`.
- It skips a host that has no polyfill for the extension, keeps the rest of
  your files as they were, and prints what it did for each host. Where it
  cannot make an edit safely, it prints the lines to add.
- Run it again before a release to refresh a bundled copy. A second run with
  nothing new changes nothing.

| Option | What it does |
| --- | --- |
| `--ask` | The people who install your plugin are asked once before a bundled copy does anything. `--no-ask` turns that off again. |
| `--no-combine` | Your plugin's servers stay with your own copy when other plugins bundle one too. |
| `--offer` | Sets up the offer instead of bundling, for an author who wants people on the full polyfill. |
| `--no-offer` | Bundles where it can and skips the hosts where the polyfill can only be offered. |

The command needs Node.js 18 or later. To make the changes by hand, each
host's section below lists them.

## A bundled copy

A bundled copy is part of your plugin. It reads the MCP servers your plugin
declares and serves those. It does not read the person's own configuration or
another plugin's servers.

- **Nobody is asked, unless you choose.** The person chose your plugin, and the
  copy does only your plugin's work. With `--ask`, the host's own question asks
  once whether to turn the extension on for your plugin. "Not now" comes
  first where the host lets a plugin order the choices, is remembered, and can
  be reversed. An unattended run is not asked and the copy stays off for it.
  Muse Code gives a plugin no question: there the copy stays off, shows one
  notice, and turns on when the person types the line the notice gives.
- **Several plugins combine.** When more than one installed plugin bundles a
  copy, one copy serves them all, so the model sees one set of tools. The copy
  with the newest polyfill version serves. No server is served twice, and
  each plugin's watches stay with that plugin whichever copy serves. With
  `--no-combine`, your plugin's servers are served only by your own copy.
- **The full polyfill takes over.** If the person has the polyfill itself
  installed and enabled, every bundled copy does nothing, and the polyfill
  serves your plugin's servers along with their own.
- **It updates with your plugin.** The copy is the version you bundled. Run
  the setup command again to bring in a newer one.

- **It keeps the host's own checks.** Starting a watch still goes through the
  host's approval, and an event wakes the session the way the full polyfill
  wakes it on that host.

`--ask` and `--no-combine` are kept in a `bundle.json` beside the copy:
`{ "ask": true }` and `{ "combine": false }`. Each host's section below says
what the command adds, what the person sees and how they reverse an answer.

## The offer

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

Once installed, the polyfill serves a server that your plugin ships, the same
way it serves a server in the person's own configuration. These are the
versions that do:

| Host | Events | Skills | Tasks | Apps |
| --- | --- | --- | --- | --- |
| Claude Code | 0.8.0 | | | 0.1.7 |
| Codex | 0.2.0 (HTTP: 0.4.1) | 0.1.8 (HTTP: 0.1.9) | 0.1.2 (HTTP: 0.1.3) | |
| Copilot CLI | 0.1.1 | | 0.1.1 | |
| Hermes | 0.3.0 | 0.2.0 | 0.2.0 | |
| Antigravity | 0.1.1 | 0.1.2 | | |
| Muse Code | 0.2.1 | 0.4.1 | 0.1.4 | |
| Pi, OpenCode | every version | every version | every version | every version (Pi) |

The plugin has to be installed and enabled in the host, and a server from a
disabled plugin is not served. Each polyfill's README lists the declarations
it skips. The common ones: a declaration that needs a value only the host can
fill in, a path outside the plugin's folder, and a name that two plugins
share. In Codex, the polyfills serve a plugin's local stdio servers that
declare a `cwd` and its Streamable HTTP servers, except one that needs a
sign-in Codex holds. The experimental Files polyfill serves plugin-shipped
servers too, from 0.1.1 in Codex (HTTP: 0.1.2), Copilot CLI, Antigravity and
Muse Code and from 0.2.0 in Hermes. Server Cards and ARD do not depend on
where a server is declared.

## Claude Code

### Events, bundled

The command copies the Events client into `vendor/events/` in your plugin and
names its module in `hooks/hooks.json`. If your plugin has a hooks module
already, the command leaves it alone and prints the two lines to add.
[Files, settings and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/claude-code#bundled-mode).

- The copy serves the stdio and Streamable HTTP servers your plugin declares
  in `.mcp.json` or `plugin.json`, once Claude Code reports them connected.
  The tools are named `mcp__<your-plugin>__...`, and a wake message names the
  plugin whose server sent the event.
- With `--ask`, Claude Code's question dialog asks once, in the first session
  with a person at the prompt, naming your plugin: "Turn on Events for
  acme-deploys so Claude can watch events on that plugin's own MCP servers and
  wake when one arrives?"
  The session does not wait for the answer. `/<your-plugin>-events preference`
  opens the question again.
- The helper needs Node 20 or later, or Bun. `MCP_EVENTS_OFF=1` turns every
  copy off.

Checked in Claude Code 2.1.332 on macOS.

### The other polyfills, offered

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

### Events, bundled

The command copies the Events client into `lib/events/` in your plugin and
adds one small extension, `extensions/<your-plugin>-events/`, that loads it.
[Files, settings and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/copilot#bundle-events-in-another-plugin).

- Copilot loads extensions only in experimental mode, as for the full plugin.
- With `--ask`, Copilot's dialog asks once before the copy starts. The
  copy's `choice.mjs` resets or sets the answer.

Checked in Copilot CLI 1.0.121 on macOS.

### The other polyfills, offered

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

### Events, bundled

The command copies one file into `vendor/events/` in your package and names
it in `pi.extensions` in your `package.json`.
[Files, settings and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/pi#bundle-events-in-a-pi-package).

- With `--ask`, Pi's dialog asks once, naming your package. Typing
  `events preference <your-package>` opens the question again.

Checked in Pi 1.6.0 on macOS.

### The other polyfills, offered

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

### Events, bundled

The command copies the Events client into `vendor/events/` in your plugin and
adds two small modules that wrap your plugin's own server and terminal
entries with it.
[Files, settings and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/opencode#bundle-events-in-another-plugin).

- With `--ask`, the terminal's dialog asks once, naming your plugin. The
  command palette's "Change Events for" entry reverses the answer. The
  question needs a local terminal.

Checked in OpenCode 2.4.1 on macOS.

### The other polyfills, offered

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

### Events, bundled

The command copies the Events client into `lib/events/` in your plugin and
adds one server, `<your-plugin>-events`, to your plugin's `.mcp.json`.
[Files, settings and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/codex#bundle-events-in-another-plugin).

- The copy serves the local stdio servers your plugin declares and, from
  0.4.1, its Streamable HTTP servers that need no sign-in held by Codex.
- With `--ask`, Codex's form asks on the first Events tool call that a person
  triggers, naming your plugin: "Turn on Events for acme-deploys? Codex can
  watch events on this plugin's own servers and wake this session when one
  arrives." After "Not
  now" the copy offers no tools in later sessions. The adapter's README has
  the command that resets the answer.
- When several plugins bundle a copy, Codex can list a second copy's tools
  before the session has settled which copy serves. Only one answers; the
  other names it. An optional hook entry settles this before the first call.
- `MCP_EVENTS_OFF=1` turns every copy off.

Checked in Codex CLI 0.172.0 on macOS.

### The other polyfills, offered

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

### Events, bundled

The command copies the Events client into `mcp/lib/events/` in your plugin
package and registers it from your plugin's `register(ctx)`.
[Files, settings and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/hermes#bundle-events-in-another-plugin).

- Waking a session needs `allow_gateway_injection` granted in Hermes's
  settings, as for the full plugin.
- With `--ask`, Hermes's picker asks once, naming your plugin.
  `/<your-plugin>-events` opens it again.

Checked in Hermes Agent 0.23.6 on macOS.

### The other polyfills, offered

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

### Events, bundled

The command copies the Events client into `lib/events/` in your plugin and
adds one server to `mcp_config.json` and two entries to `hooks.json`.
[Files, settings and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/antigravity#bundle-events-in-another-plugin).

- In the CLI an event is delivered at the next turn. The App wakes an idle
  conversation through the sidecar the copy brings.
- With `--ask`, the copy raises one approval card naming your plugin.
  Antigravity sets the card's buttons, and the agent can skip the offer.
  `server.mjs --choice on`, `off` or `reset` in the copy's folder sets the
  answer.

Checked with the Antigravity CLI 1.5.25 on macOS. A signed-in turn and the
approval card have not been checked in a live session.

### The other polyfills, offered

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

### Events, bundled

The command copies the Events client into `lib/events/` in your plugin and
adds its entries to `.muse-plugin/plugin.json`. Approving your plugin in Muse
is all the person does.
[Files, settings and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/muse#bundle-events-in-another-plugin).

- Muse gives a plugin no question. With `--ask`, the copy stays off and shows
  one notice naming your plugin. Typing `turn on events for <your-plugin>`
  turns it on, and `turn off events for <your-plugin>` reverses it.

Checked in Muse Code 1.4.25 on macOS.

### The other polyfills, offered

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

## Why the offer asks, and a bundled copy does not

The offer could install the polyfill without a question. It asks because the
install adds another publisher's plugin, and often a marketplace, and that
choice is the person's.

A bundled copy adds no plugin and no marketplace. It is part of the plugin the
person chose, and it serves only that plugin's servers. So it starts without a
question, and `--ask` is there for an author who wants one anyway.

## One copy

Bundle with the setup command, and don't list the polyfill in your own
marketplace or copy its whole plugin into yours. A bundled copy is built to
live beside others: it serves only plugins that bundle, combines with other
copies, and does nothing when the polyfill itself is installed. A second copy
of the full plugin does none of that, and a host can load both for someone who
also installs the polyfill from here.

## Removing it

- A bundled copy is removed with your plugin. To take it out of your plugin,
  delete its folder and the one entry the setup command added.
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
the piece asks nothing. Take a bundled copy out of your plugin
in the same release.
