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

In your plugin's folder, name the polyfill your plugin uses:

```sh
curl -fsSL https://raw.githubusercontent.com/idosal/AgentPolyfill/main/examples/plugin-with-polyfill/add-polyfill.cjs | node - events
```

The polyfills are `events`, `apps`, `skills`, `tasks`, `server-cards` and
`ard`. For each host your folder is a plugin for, the command does one of two
things:

- **It bundles the polyfill**, where the polyfill can be bundled. Your plugin
  carries a copy that serves your plugin's own MCP servers and nothing else.
  The people who install your plugin install nothing more and, unless you
  choose otherwise, are asked nothing.
- **It sets up an offer**, everywhere else. The person is asked once, in the
  host's own way, whether to install the polyfill.

| Host | Bundled | Offered | Built into the host |
| --- | --- | --- | --- |
| [Claude Code](#claude-code) | Events | Apps, Server Cards, ARD | Skills (2.1.332 and later), Tasks |
| [Codex](#codex) | Events | Skills, Tasks, Server Cards, ARD | |
| [Copilot CLI](#copilot-cli) | Events | Tasks, Server Cards, ARD | Skills |
| [Pi](#pi) | Events | Apps, Skills, Tasks, Server Cards | |
| [OpenCode](#opencode) | Events | Skills, Server Cards, ARD | |
| [Hermes](#hermes) | Events | Skills, Tasks, Server Cards, ARD | |
| [Antigravity](#antigravity) | Events | Skills, Server Cards, ARD | Apps, in the App |
| [Muse Code](#muse-code) | Events | Skills, Tasks, Server Cards, ARD | |

The command needs Node.js 18 or later. It prints what it did for each host,
file by file, and where it cannot make an edit safely it prints the lines for
you to add.

The examples below write `node add-polyfill.cjs` for short. Pipe the script as
above with the same arguments, or save it in your plugin's folder with
`curl -fsSLO` and the same address.

### Choose polyfills and hosts

A polyfill named alone is added on every host your folder is a plugin for. To
choose, pair it with hosts, or give the hosts once with `--host`:

```sh
# Events and Apps for Claude Code only
node add-polyfill.cjs events apps --host claude-code

# Events everywhere, Tasks on Codex and Pi only
node add-polyfill.cjs events tasks@codex,pi
```

Each run adds to the last, so a later run can add one more pair without
naming the others again. A pair the host cannot have stops the run with the
reason, such as a polyfill the host has built in. A polyfill named without a
host is skipped on the hosts that have none for it.

The command finds the hosts from the manifests in the folder: Claude Code
(`.claude-plugin/plugin.json`), Codex (`.codex-plugin/plugin.json`), Pi (a
`package.json` with a `pi` key), Muse Code (`.muse-plugin/plugin.json`) and
Hermes (`plugin.yaml` beside `__init__.py`, or the `mcp/` and `runtime/`
layout). Copilot
CLI, OpenCode and Antigravity plugins are not certain from their files alone,
so name them the first time: `--host copilot`, or `events@opencode`. A host
that has been set up is remembered, and later runs include it without the
name.

`--host` names all the hosts of that run: `events --host copilot` sets up
Copilot CLI and leaves the hosts the command would have found for another
run. To add a host to the ones it finds in the same run, pair it instead:
`events events@copilot`.

### See, check, update and remove

| Run | What it does |
| --- | --- |
| `node add-polyfill.cjs --list` | Shows what the plugin has on each host, what it could have, and what the host has built in. Changes nothing. |
| `node add-polyfill.cjs` | Refreshes what is there: a bundled copy to the published version, an offer to the current module. A run with nothing new changes nothing. |
| `node add-polyfill.cjs --check` | Changes nothing, and exits 1 if a run would change a file. For a release checklist or CI. |
| `node add-polyfill.cjs --remove tasks@codex` | Takes that polyfill out of that host again. `--remove events` takes it out of every host, `--remove all@codex` takes everything out of one host, and `--remove all` takes out everything the command added. A file you changed since is left in place, and the run names it. |

Run the command again before a release to bring in a newer copy. The serving
copy is chosen by version when several plugins bundle one, so a refreshed copy
is also how your users get fixes.

In CI, run the check from the published script:

```sh
curl -fsSL https://raw.githubusercontent.com/idosal/AgentPolyfill/main/examples/plugin-with-polyfill/add-polyfill.cjs | node - --check
```

A passing check starts with "Everything matches" and still lists any step
left for you. It fails when your plugin's files differ from what a run would
write. That happens when a file of the setup was edited by hand, and also when
AgentPolyfill publishes a newer copy. A plain run and a commit clear both. To
keep the check quiet between your own updates, set the plugin up with
`--ref` and a tag or commit. The plugin then stays on those files until you
give another `--ref`.

### Options

| Option | What it does |
| --- | --- |
| `--plugin <folder>` | The plugin's folder, when you run the command from elsewhere. |
| `--host <hosts>` | The hosts for polyfills named without `@`, separated by commas. |
| `--ask` | The people who install your plugin are asked once before a bundled copy does anything. `--no-ask` turns that off again. |
| `--no-combine` | Your plugin's servers stay with your own copy when other plugins bundle one too. `--combine` turns that off again. |
| `--offer` | Sets up the offer instead of bundling, for an author who wants people on the full polyfill. |
| `--no-offer` | Bundles where it can and skips the hosts where the polyfill can only be offered. |
| `--ref <tag or commit>` | Reads the files from that tag or commit of AgentPolyfill instead of `main`. The plugin keeps the choice for later runs, and `--ref main` undoes it. |
| `--owner <id>` | OpenCode: the id your server plugin exports, when the command cannot read it from the module. |

Options apply to the polyfills and hosts named in the same run.

### What the command adds to your repository

A bundled copy is a folder of built files, between 0.6 and 1.2 MB, with its
licence, the notices of the code it includes, and a `README.md` for the
person who finds the folder in a plugin they installed. Each file is checked
against the hash the project publishes for it before anything is written.

| Host | The copy | What registers it |
| --- | --- | --- |
| Claude Code | `vendor/events/` | Its module is named in `hooks/hooks.json` |
| Codex | `lib/events/` | One server, `<your-plugin>-events`, in your MCP config |
| Copilot CLI | `lib/events/` | Two small extensions under `extensions/`, and `"extensions": "extensions/"` in `plugin.json` |
| Pi | `vendor/events/` | One entry in `pi.extensions` in `package.json` |
| OpenCode | `vendor/events/` | Two wrapper modules that load your own server and terminal entries, named in `exports` in `package.json` |
| Hermes | `mcp/lib/events/` | An entry in `mcp/plugin.json`, and a `runtime/` plugin that loads it |
| Antigravity | `lib/events/` | One server in `mcp_config.json`, four hooks in `hooks.json`, and a sidecar under `sidecars/events-wake/` |
| Muse Code | `lib/events/` | One server and three hooks in `.muse-plugin/plugin.json` |

These are the paths for a folder that is a plugin for one host. A folder for
several hosts can get a path with the host's name in it, such as
`vendor/events-pi/`, as described below. After a change the command prints
the host's own validator to run, for the hosts that have one: Claude Code,
Antigravity, Muse Code and Hermes.

The command also keeps two records, and both belong in your repository:

- One file per host that says what the command set up (`.add-polyfill.json`
  beside the Claude Code or Codex manifest, `.add-polyfill-<host>.json` in the
  plugin's folder for the others). Later runs read it to refresh and remove
  exactly what was added.
- `.add-polyfill-files.json` in each copy, which lists the copied files and
  their hashes. A file you changed yourself is left in place on removal, and
  the command says so.

Your choices for a copy are in a `bundle.json` beside it, such as
`{ "ask": true }` or `{ "combine": false }`. The file is there only when you
chose one.

When one folder is a plugin for several hosts, a path that two hosts would
share carries the host's name instead, and the command prints the path it
used:

- A second copy goes to `lib/events-<host>/` or `vendor/events-<host>/`.
- With a Codex manifest in the folder, Claude Code's modules are named in
  `hooks/claude-polyfills.json`, and `"hooks"` in the Claude Code manifest
  points to it, because Codex reads `hooks/hooks.json` as well.
- An offer's files can carry the host's name too, such as
  `offer-polyfill.codex.mjs` and `polyfills.codex.json`.

## A bundled copy

A bundled copy is part of your plugin. It reads the MCP servers your plugin
declares and serves those. It does not read the person's own configuration or
another plugin's servers. A plugin that declares no server gives the copy
nothing to serve, and the command checks for that only where it says so
below.

- **Nobody is asked, unless you choose.** The person chose your plugin, and the
  copy does only your plugin's work. With `--ask`, the host's own question asks
  once whether to turn the extension on for your plugin: "Turn on Events for
  acme-deploys? acme-deploys's servers can then notify Claude Code (for example
  when a job finishes), and Claude Code starts a turn in this session when
  they do." The choices are "Not now" and "Turn on", in that order where the
  host lets a plugin order them. An unattended run is not asked and the copy
  stays off for it. Muse Code gives a plugin no question: there the copy stays
  off, shows one notice, and turns on when the person types the line the
  notice gives.
- **The person can turn it off.** Whether or not the copy asks, the person can
  turn it off for your plugin alone, and `MCP_EVENTS_OFF=1` turns every copy
  off. [Events that came with a plugin](./bundled-events) has the steps for
  each host, and every copy's own `README.md` links to it.
- **Several plugins combine.** When more than one installed plugin bundles a
  copy, one copy serves them all, so the model sees one set of tools. The copy
  with the newest polyfill version serves. No server is served twice, and
  each plugin's watches and answer stay with that plugin whichever copy
  serves.
- **The full polyfill takes over.** If the person has the polyfill itself
  installed and enabled, every bundled copy does nothing, and the polyfill
  serves your plugin's servers along with their own.
- **It keeps the host's own checks.** Starting a watch still goes through the
  host's approval, and an event wakes the session the way the full polyfill
  wakes it on that host.

### Combining, and when to turn it off

The copy that serves is code another plugin shipped. It reads your plugin's
server declarations and opens the connections to your servers, with the
headers and environment those declarations name. The setup command checks
each file's hash when a copy is made, and nothing checks an installed copy
again when it runs.

For most plugins that is the same trust the person already gave both plugins
by installing them. Where your servers carry credentials that only your own
release should handle, bundle with `--no-combine`: your servers are then
served only by your copy. The person then sees your plugin's Events tools
beside the set that the combined copies share.

### Tell the people who install your plugin

A line in your own README saves the question of what the folder is. For
example:

> This plugin includes Events from
> [AgentPolyfill](https://agentpolyfill.com/guide/bundled-events), so its
> server can notify your agent when a deploy finishes. It serves only this
> plugin's server. To turn it off, see that page.

And for a polyfill your plugin offers:

> This plugin can use MCP Tasks. Where your agent does not support it yet,
> the plugin asks once whether to install the `mcp-tasks` plugin from
> [AgentPolyfill](https://agentpolyfill.com), an independent open-source
> project. The plugin works without it.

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
names its module in `hooks/hooks.json`.
[Files, settings and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/claude-code#bundled-mode).

- A plugin has one hooks module. If yours has one already, the command leaves
  it alone and prints the lines to add to it: an import and a call for each
  module. If your plugin also offers another polyfill, the command writes
  `hooks/register-polyfills.ts`, one module that registers both.
- The copy serves the stdio and Streamable HTTP servers your plugin declares
  in `.mcp.json` or `plugin.json`, once Claude Code reports them connected.
  The tools are named `mcp__<your-plugin>__...`, and a wake message names the
  plugin whose server sent the event.
- With `--ask`, Claude Code's question dialog asks once, in the first session
  with a person at the prompt. The session does not wait for the answer.
- `/<your-plugin>-events` shows the setting, and `/<your-plugin>-events off`
  and `on` change it.
- The helper needs Node 20 or later, or Bun. Where neither is on the PATH,
  the copy looks in the person's login shell, and
  `/<your-plugin>-events setup` offers to download Bun for your plugin.
- `claude plugin validate .` passes with the copy and lists its hooks. If your
  manifest declares `network.hosts`, add `127.0.0.1` for the local helper, and
  `github.com` and `release-assets.githubusercontent.com` for the Bun
  download.
  [The adapter's notes](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/claude-code#bundle-events-in-another-plugin)
  name the relay host for webhook delivery.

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
adds two small extensions that load it.
[Files, settings and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/copilot#bundle-events-in-another-plugin).

- `extensions/<your-plugin>-events/` serves Events, and
  `extensions/<your-plugin>-events-inventory/` reads which plugins are
  installed. Copilot gives an extension its tools only when it joins a
  session, so the list is read by a second one.
- Copilot loads extensions only in experimental mode, as for the full plugin,
  and asks the person whether to launch each one.
- With `--ask`, Copilot's dialog asks once before the copy starts.
- `node choice.mjs off`, `on` or `reset` in the copy's folder sets the answer.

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

The command copies the Events client into `vendor/events/` in your package
and names `vendor/events/bundled.js` in `pi.extensions` in your
`package.json`.
[Files, settings and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/pi#bundle-events-in-a-pi-package).

- The copy serves the servers Pi's built-in MCP extension runs for your
  package, so that extension has to be enabled.
- With `--ask`, Pi's dialog asks once, naming your package.
- Typing `events preference <your-package>` opens the choice, whether or not
  the copy asks.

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
entries with it. `exports` in your `package.json` then names the wrappers,
and the wrappers load your entries.
[Files, settings and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/opencode#bundle-events-in-another-plugin).

- Bundling needs OpenCode 2.4 or later and a server plugin that declares its
  servers with `ctx.mcp.transform(...)`. The command wraps the server module
  that `exports["."]` or `main` names in `package.json`, or `index.js` where
  neither is set, and stops when there is none. It does not check that the
  module declares a server.
- The wrapper passes the id your server plugin exports. The command reads it
  from your module, and `--owner <id>` gives it where it cannot.
- With `--ask`, the terminal's dialog asks once, naming your plugin. The
  question needs a local terminal.
- The command palette's "Change Events for" entry changes the answer, whether
  or not the copy asks.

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
adds one server, `<your-plugin>-events`, to your plugin's MCP config.
[Files, settings and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/codex#bundle-events-in-another-plugin).

- The copy serves the local stdio servers your plugin declares with a `cwd`
  inside the plugin, and its Streamable HTTP servers that need no sign-in
  held by Codex. The command names a local server that has no `cwd`.
- A server whose header value comes from an environment variable needs that
  variable's name in `env_vars` of the `<your-plugin>-events` entry too.
  Without it the server is not served, and the Events tools name the missing
  variable. Names you add there stay through later runs.
- If the folder is also a Claude Code plugin and both hosts read the same
  `.mcp.json`, the command gives Codex its own server list,
  `.codex-plugin/mcp-servers.json`, so that Claude Code does not start the
  Codex helper. A server you add later goes in both files, and a later run
  names the servers that differ. A `cwd` that only Codex's list carries is
  not counted as a difference. If you changed that list, removal leaves it in
  place and says how to go back to one file.
- With `--ask`, Codex's form asks on the first Events tool call that a person
  triggers, naming your plugin. After "Not now" the copy offers no tools in
  later sessions, and the reply gives the command that changes the answer.
- `node ./helper.js --choice off`, `on` or `reset` in the copy's folder sets
  the answer for your plugin, whether or not the copy asks.
- When several plugins bundle a copy, Codex can list a second copy's tools
  before the session has settled which copy serves. Only one answers; the
  other names it. An optional hook entry settles this before the first call.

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
package and loads it from the `register(ctx)` of the plugin in `runtime/`.
[Files, settings and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/hermes#bundle-events-in-another-plugin).

- Hermes loads a package that carries MCP declarations as a collection:
  `mcp/` holds the declarations and `runtime/` holds the Hermes plugin. A
  package laid out that way is set up in one run. The command creates
  `runtime/plugin.yaml` and `runtime/__init__.py` when they are missing and
  prints the two fields to add to the manifest, the version and description.
- A plugin with `plugin.yaml` and `__init__.py` at its root is left with three
  steps, which the command prints. Move your Python code into `runtime/`,
  where the command has written an `__init__.py` whose `register(ctx)` loads
  the copy: your imports and other top-level code go above `register(ctx)`,
  and your own registration goes below those lines. Copy the fields of your
  manifest, except `name`, into `runtime/plugin.yaml`, and delete the root
  manifest. The `requires_hermes` line the command wrote there is the oldest
  Hermes that loads a copy. List your servers in `mcp/mcp.json`, with their files inside
  `mcp/`. Hermes reads that file only in the shape the command prints: a
  `$schema` line and `mcpServers` at the top, and a `type` on each server.
  Then run the command again, which checks the move and records the files as
  you left them. The copy starts working once that is done, and each run
  repeats the last step until Hermes can read a server from the list.
- `hermes plugins validate` checks one folder at a time, so a plugin laid out
  this way is checked twice: `hermes plugins validate runtime` and
  `hermes plugins validate mcp`. The top folder holds no manifest, so
  validating it reports that none is there. Hermes reads a folder without a
  manifest one level down, and loads the two folders as
  `<your-plugin>/runtime` and `<your-plugin>/mcp`.
- Removal leaves a plugin that was moved this way in `runtime/`. The command
  asks you to take the copy's lines out of your `register(ctx)`, then removes
  the copy and says what stays. Moving the plugin back to the top folder makes
  Hermes read that folder alone, so servers listed in `mcp/mcp.json` are no
  longer loaded.
- The copy needs `allow_gateway_injection` granted to your plugin in
  Hermes's settings, and offers no Events tools without it.
  `/<your-plugin>-events` gives the person the `hermes config set` command
  for it. Hermes can also show that command once on a local turn. That
  reminder has not been confirmed in a live session.
- With `--ask`, Hermes's picker asks once, naming your plugin, in
  `hermes --tui` and other local sessions that ask before approving actions.
- `/<your-plugin>-events` opens the choice in those sessions, whether or not
  the copy asks. In the classic CLI, chat apps and unattended runs it says to
  use `hermes --tui`.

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
- `hermes plugins validate` passes and warns that `_offer_polyfill.py` imports
  Hermes's internal modules (catalog rule 9). The module reads them to tell
  whether a person can answer and to load the polyfill without a restart. It
  also notes that the module runs in-process only, because it posts the offer
  with `ctx.post_message()`. A bundled copy sits outside `runtime/` and raises
  neither.

Checked in Hermes Agent 0.23.6 on macOS.

## Antigravity

### Events, bundled

The command copies the Events client into `lib/events/` in your plugin and
adds one server to `mcp_config.json`, four hooks to `hooks.json` and a
sidecar under `sidecars/events-wake/`.
[Files, settings and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/antigravity#bundle-events-in-another-plugin).

- The server is named `ev`. Antigravity builds a tool's name from the plugin,
  the server and the tool, within 64 characters, and the command stops with
  the reason when your plugin's name leaves no room.
- In the CLI an event is delivered at the next turn. The App wakes an idle
  conversation through the sidecar, which the person turns on in
  Antigravity's settings.
- With `--ask`, the copy raises one approval card in the CLI, naming your
  plugin. Antigravity sets the card's buttons, and the agent can skip the
  offer. In the App the question is a notice with the command to run.
- `server.mjs --choice on`, `off` or `reset` in the copy's folder sets the
  answer.

Checked with the Antigravity CLI 1.5.25 on macOS. A signed-in turn, the
approval card and what the App shows have not been confirmed in a live
session.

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
adds one server and three hooks to `.muse-plugin/plugin.json`.
[Files, settings and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/muse#bundle-events-in-another-plugin).

- Muse asks the person to approve what a plugin adds. The copy's entries are
  approved with your plugin, and again after you refresh the copy to a new
  version.
- Muse gives a plugin no question. With `--ask`, the copy stays off and shows
  one notice naming your plugin. Typing `turn on events for <your-plugin>`
  turns it on, and `turn off events for <your-plugin>` reverses it. Both
  lines work for a copy that does not ask as well.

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

```sh
node add-polyfill.cjs --remove events
```

- `--remove` takes out what the command added, for the polyfills and hosts
  you name: the copy's folder, its registration, an offer's module and the
  record of the run. `--remove all` takes out everything, and a plugin that
  had nothing but the command's changes is left as it was before.
- A file of yours that loads the copy is not edited. The command names the
  lines to take out of it, such as the two in your own hooks module, and
  removes the copy on the next run.
- A file in the copy that you changed is left in place, and the command says
  which.
- The person can turn the polyfill off or uninstall it. Your plugin keeps
  loading, and it is not asked about again.
- In Claude Code, a polyfill that came in as a dependency is removed by
  `claude plugin prune` once your plugin is uninstalled. One installed through
  the question stays until the person uninstalls it.

## When the host ships the extension

A polyfill can leave this project once a host supports its extension, as the
[Skills polyfill](./skills#migrate-from-the-retired-plugin) did in Claude
Code. An install from the question would then fail, so take the polyfill out
of that host in your next release, with `--remove` and the pair, such as
`--remove skills@claude-code`. A bundled copy leaves the same way.
