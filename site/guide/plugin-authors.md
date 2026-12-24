---
description: How a plugin whose server uses an agentic protocol brings the polyfill for it along, host by host. One command bundles the polyfill where it can be bundled and offers the install elsewhere. What the plugin author adds, and what the person who installs the plugin sees.
---

# For plugin authors

Your plugin's server uses an agentic protocol, such as MCP Events, MCP Apps
or ARD, in a host that has not shipped it. Your plugin can bring the polyfill with it,
so the people who install your plugin don't have to find the polyfill first.

Extensions are optional, so the polyfill stays optional too. Your plugin
installs, loads and does the rest of its work without it.

## Set your plugin up

In your plugin's folder, run the following command with Node.js 18 or later.

```sh
npx agentpolyfill add --auto
```

The CLI reads your servers' code and adds the bundles they use for each host.
It detects Apps, Events, Skills, Tasks and Files (experimental).
Choose Server Cards and ARD [explicitly](#choose-polyfills-and-hosts) to
configure their origins.

**It reads files only.** No MCP server is started, and none is contacted unless
you say yes when the command asks. To ask them all, use
[`--probe`](#ask-the-servers).

The CLI prints each change and flags any steps you need to finish by hand.
Ship the generated files with your plugin so your users get the bundled
copies when they install it.

[Try it and fix it](/guide/try-and-fix) covers what comes next: loading the
plugin in your own hosts, finding out why a copy does nothing, and releasing.

In the [compatibility matrix](/compatibility), choose **Can bundle** to see
the supported hosts for each feature. Choose a host name for packaging
instructions.

### Detect protocols from code

The command reads JavaScript, TypeScript and Python in the repository that
holds your plugin. It starts from the command each server is declared with, and
recognizes MCP Apps from tool UI resources and Events from declared server
extensions, for example. For each server it prints what it found and the file
it read:

```text
Read your files only. No server was started or contacted.
  clock uses events (clock.mjs)
  acme uses skills (../worker/src/index.ts, which ../worker/wrangler.jsonc runs at mcp.acme.example)
```

If your plugin lists only a server's address, the command looks for a Wrangler
file, `fly.toml` or `server.json` in the repository that names that address,
and reads the code it deploys. It uses no code that nothing ties to the
address, but it names files that look like a match.

If it finds no code for an address, it asks you at a terminal:

```text
Contact huggingface.co once to see what it supports? (y/N)
```

After a yes, it asks that server and adds the polyfills it uses. It sends no
sign-in. If the server is down, wants a sign-in or gives no answer within ten
seconds, the run says so and prints what to do next. With `--check` it asks too,
and writes nothing. In CI, with piped input and in an agent's shell it never
asks, and contacts nothing.

It cannot read other languages, compiled programs, JSX and TSX, installed
packages, or code in another repository. The run then names the server, says
what is missing and prints the command to run next. If you know what the
server uses, name it, as in `npx agentpolyfill add skills`.

### Ask the servers

```sh
npx agentpolyfill add --auto --probe
```

This starts your local servers and contacts the others to ask what they
support, also with `--check`. Use it on a plugin you trust. The run first
prints which servers it starts and contacts. It never calls a tool and sends no
sign-in, so it cannot ask a server that needs one.

A run that finds less than the last one keeps the copies you have. To take one
out, use `npx agentpolyfill remove`, or add `--prune` to `--auto --probe` to
drop the automatic copies that no server needs. `--prune` needs a complete
answer from every server.

### Guided setup

Run `npx agentpolyfill add` at a terminal to see what each host can carry.
The CLI asks which polyfills your server uses, with the ones it finds in your
code already selected, and prints a repeatable command before making changes.
It starts no server. In CI or with `--no-input`, name the polyfills directly.

An agent can do the setup for you. The `add-polyfill` skill reads your
server, runs the command with the polyfills named, and finishes the steps the
command leaves. In Claude Code it comes with the `polyfill-author` plugin:

```text
/plugin install polyfill-author --marketplace idosal/AgentPolyfill
```

Other agents that read `SKILL.md` files can use the
[skill's file](https://github.com/idosal/AgentPolyfill/tree/main/plugins/polyfill-author/skills/add-polyfill).

### Server configuration

Pi and OpenCode plugins register their servers in code. If your plugin also
declares its servers for another agent, for example in the `.mcp.json` that
Codex reads, `npx agentpolyfill add --auto` uses that list for them too, from
version 0.2.5.

If the servers appear only in code, list them in a file inside your plugin,
such as `dev.json`, under the names you register. Replace the example command
with your own server command.

```json
{ "mcpServers": { "jobs": { "command": "node", "args": ["jobs.mjs"] } } }
```

Then pass the file. It replaces the servers the CLI would otherwise inspect.

```sh
npx agentpolyfill add --auto --probe-config dev.json
```

For Copilot CLI or Antigravity, choose the host with `--host copilot` or
`--host antigravity`. For Cursor, follow the [repository CLI instructions](#cursor-grok-build-and-grok-bot).

### Without npm

The command is one file with no dependencies, and it runs straight from the
repository:

```sh
curl -fsSL https://raw.githubusercontent.com/idosal/AgentPolyfill/main/examples/plugin-with-polyfill/add-polyfill.cjs | node - add events
```

You can also save it in your plugin's folder with `curl -fsSLO` and the same
address, and run `node add-polyfill.cjs add events`. It takes the same words
and options as the npm command, and it reads its files from `main`. The
commands it prints for you are written for the file, with the polyfills
straight after its name and `--list`, `--check` and `--remove` as flags, as in
`node add-polyfill.cjs --remove tasks@codex`. Piped in, it never asks
questions.

To run offline, add `--from /path/to/AgentPolyfill` to either form, using
your local checkout.

### Choose polyfills and hosts

A polyfill named alone is added on every host your folder is a plugin for. To
choose, pair it with hosts, or give the hosts once with `--host`:

```sh
# Events and Server Cards for Claude Code only
npx agentpolyfill add events server-cards --host claude-code --origin https://docs.example.com

# Events everywhere, Tasks on Codex and Pi only
npx agentpolyfill add events tasks@codex,pi
```

Each run adds to the last, so a later run can add one more pair without
naming the others again. A pair the host cannot have stops the run with the
reason, such as a polyfill the host has built in. A polyfill named without a
host is skipped on the hosts that have none for it.

The command finds the hosts from the manifests in the folder: Claude Code
(`.claude-plugin/plugin.json`), Codex (`.codex-plugin/plugin.json`),
Cursor / Grok Bot (`.cursor-plugin/plugin.json`), Pi (a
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
| `npx agentpolyfill try` | Prints the commands that load this plugin from its folder in each host. Runs none of them. [Try it in your hosts](/guide/try-and-fix#try-it-in-your-hosts). |
| `npx agentpolyfill doctor` | Says whether each copy is ready or will not run, with the reason and the fix. Works offline, changes nothing, and exits 1 if a copy will not run. [What it finds](/guide/try-and-fix#find-out-why-a-copy-does-nothing). |
| `npx agentpolyfill list` | Shows what the plugin has on each host, what it could have, and what the host has built in. Changes nothing. |
| `npx agentpolyfill update` | Refreshes each copy and each offer in the form it already has. When an offer can now be bundled, the run prints `npx agentpolyfill add <polyfill>@<host>`. Run that to bundle it. |
| `npx agentpolyfill check` | Changes nothing, and exits 1 if a run would change a file. For a release checklist or CI. |
| `npx agentpolyfill remove tasks@codex` | Takes that polyfill out of that host again. `remove events` takes it out of every host, `remove all@codex` takes everything out of one host, and `remove all` takes out everything the command added. A file you changed since is left in place, and the run names it. |

Run `update` before a release to bring in a newer copy. The serving
copy is chosen by version when several plugins bundle one, so a refreshed copy
is also how your users get fixes.

In CI, run the check. `--yes` lets npm fetch the command without asking
first:

```sh
npx --yes agentpolyfill check
```

For a plugin that has been set up, a passing check starts with "Everything matches" and still lists any step
left for you. It fails when your plugin's files differ from what a run would
write. That happens when a file of the setup was edited by hand, and also when
the run reads a newer copy than the one in your plugin. `update` and a commit
clear both.

After `add --auto`, `check` and `update` print a note when your servers have
changed since, and neither fails because of it. `npx agentpolyfill update
--auto` looks at the servers again. With `--probe`, the copies also hold hints
about which of your servers lack a protocol. The hints stop counting after
seven days, or once your servers change, and the copies then ask each server at
startup. `npx agentpolyfill update --auto --probe` renews them. Adding a polyfill by name, without `--auto`, makes it
your own choice, and the note no longer covers it.

One run at a time works on a plugin. A second one waits up to 15 seconds for
the first and then stops without changing anything. If a run is stopped
halfway, run the same command again: it puts the files back as they were and
starts over. A file you edited in between is left as it is, and the command
names the file that holds the earlier version.

Each published version of the command reads the files of its own release. To
keep the check quiet between your own updates, name a version in CI, as in
`npx --yes agentpolyfill@<version> check`, and run `update` with the same one.
`npx agentpolyfill version` prints the version you have. The check then
changes only when you move both to a newer version. In a repository that has
a `package.json`, the command as a dev dependency does the same through your
lock file.

You can also set the plugin up with `--ref` and a tag or commit of
AgentPolyfill. The plugin then reads those files with any version of the
command, until you give another `--ref` or clear it with `--no-ref`.

### Options

| Option | What it does |
| --- | --- |
| `--auto` | [Reads your servers' code](#detect-protocols-from-code) and adds the bundles they use. It starts and contacts no server. |
| `--probe` | With `--auto`, also [asks the servers](#ask-the-servers). This starts the local ones and contacts the others. |
| `--prune` | With `--auto --probe`, takes out automatic copies that no server needs. |
| `--probe-config <file>` | With `--auto`, looks at the servers in this file of the plugin folder in place of the declared ones. |
| `--plugin <folder>` | The plugin's folder, when you run the command from elsewhere. |
| `--host <hosts>` | The hosts for polyfills named without `@`, separated by commas. |
| `--ask` | Asks once before the copy starts. `--no-ask` starts it without the question where the copy allows it. |
| `--no-combine` | Your plugin's servers stay with your own copy when other plugins bundle one too. `--combine` turns that off again. |
| `--offer` | Offers to install the full polyfills you name, where the host can offer them, in place of a copy. |
| `--no-offer` | Bundles where it can and skips the hosts where the polyfill can only be offered. |
| `--ref <tag or commit>` | Reads the files from that tag, branch or commit of AgentPolyfill. The plugin keeps the choice for later runs. Without it, a published version reads the files of its own release, and the file run without npm reads `main`. |
| `--no-ref` | Clears the choice `--ref` left in the plugin. |
| `--no-input` | Never asks a question, also at a terminal. |
| `--origin <https origin>` | Adds a site Server Cards or ARD can look up. Repeat for each origin, up to 64. |
| `--registry <url>` | Adds a registry ARD can search. Repeat for up to three endpoints. Muse Code accepts origins only. |
| `--remove-origin <https origin>` | Takes that origin out of the copy's list. |
| `--remove-registry <url>` | Takes that registry out of the copy's list. |
| `--relay <https origin>` | Events: a relay you run, for your servers' event types that are delivered only by webhook. One per copy. See [How your server delivers events](#how-your-server-delivers-events). |
| `--remove-relay <https origin>` | Takes that relay out of the copy. |
| `--assets <folder>` | Reads the helper programs for Claude Code Apps from this folder by their release filenames. |
| `--from <folder>` | Reads setup files from a local AgentPolyfill checkout. |
| `--owner <id>` | OpenCode: the id your server plugin exports, when the command cannot read it from the module. |

Options apply to the polyfills and hosts named in the same run. To choose
which copies ask or combine, name them in the option, as in `--ask=skills`.
Each list enables its own tool. If a discovery copy has no entries, it serves
nothing and the command prints the flag to add one.

### What the command adds to your repository

A bundled copy is a folder of built files, with its licence, the notices of
the code it includes, and a `README.md` for the person who finds it in a plugin
they installed. The copies available now take about 48 KiB to 1.4 MiB each, except for
Apps: about 6 MiB on Pi and about 45 MiB on Claude Code, where it carries a
helper program for each platform. The command prints the size of a copy over
5 MiB before it writes it. Each file is checked against its published hash
before anything is written.

The tables below give the folders inside your plugin. After a change the
command prints the host's own validator for Claude Code, Antigravity, Muse
Code and Hermes.

The command also keeps two records, and both belong in your repository:

- One file per host that says what the command set up (`.add-polyfill.json`
  beside the Claude Code or Codex manifest, `.add-polyfill-<host>.json` in the
  plugin's folder for the others). Later runs read it to refresh and remove
  exactly what was added.
- `.add-polyfill-files.json` in each copy, which lists the copied files and
  their hashes. A file you changed yourself is left in place on removal, and
  the command says so.

Commit the copies with your plugin. If a rule in `.gitignore`, such as `dist/`
or `lib/`, would leave some of their files out, the command prints the lines
that keep them.

Your choices for a copy are in a `bundle.json` inside its folder, such as
`{ "ask": true }` or `{ "combine": false }`. The same file holds any origins,
registries and relay you name.

When one folder is a plugin for several hosts, a path that two hosts would
share carries the host's name instead, and the command prints the path it
used:

- A second copy gets a folder such as `vendor/events-pi/`.
- With a Codex manifest in the folder, Claude Code's modules are named in
  `hooks/claude-polyfills.json`, and `"hooks"` in the Claude Code manifest
  points to it, because Codex reads `hooks/hooks.json` as well. If `"hooks"`
  is a list of files, the command adds that file to the list.
- With a Claude Code or Copilot manifest beside it, Codex gets a server list
  of its own, `.codex-plugin/mcp-servers.json`, and beside Copilot its session
  hooks go in `.codex-plugin/hooks.json`.
- Claude Code and Copilot read the same `.mcp.json`. The command writes
  Copilot's entries there in a form both accept, and in Claude Code those
  servers start and list no tools.
- An offer's files can carry the host's name too, such as
  `offer-polyfill.codex.mjs` and `polyfills.codex.json`.

## A bundled copy

A bundled copy is part of your plugin. Events, Skills, Tasks, Files and Apps
serve the MCP servers your plugin declares. A plugin that declares no server
gives them nothing to serve. Server Cards and ARD use the sites you list.
Server Cards describes the servers it finds and shows the host's add command
as text. It never adds a server.

- **The setup question.** Most copies start with your plugin. With `--ask`,
  the host asks once whether to turn the extension on for your plugin. The
  choices are "Not now" and "Turn on", in that order where the host lets a
  plugin order them. An unattended run leaves an unanswered copy off. Muse
  Code shows a notice with a line the person can type.
- **The person can turn it off.** Every copy has a control for your plugin
  and a switch for the whole family. The guides for [Events](./bundled-events)
  and [the other copies](./bundled-copies) give both for each host.
- **Several plugins combine.** When more than one installed plugin bundles
  the same polyfill, the newest copy serves the participating plugins.
  Plugin name breaks a version tie. A plugin that is turned off stays out.
- **The full polyfill takes over.** If the person has that polyfill installed
  and enabled, its bundled copies do nothing.
- **The host keeps its own checks.** Turning on a copy keeps approvals for
  loading a skill, starting a task or watch, transferring a file, using an
  app or sending a search. ARD copies that can search always ask before
  starting, and the command refuses `--no-ask` for them. Each search goes
  through the host's approval for its query and destinations.

### Combining, and when to turn it off

The copy that serves is code another plugin shipped. It uses the servers or origins
your plugin declares. For a copy that connects to a server, that includes
the headers and environment its declaration names. The setup command checks
each file's hash when a copy is made, and nothing checks an installed copy
again when it runs.

For most plugins that is the same trust the person already gave both plugins
by installing them. Where your servers carry credentials that only your own
release should handle, bundle with `--no-combine`: your servers are then
served only by your copy. The person then sees your plugin's tools
beside the set that the combined copies share.

### How your server delivers events

An Events copy takes events the way your server offers them. With push or
poll, the copy connects from the person's machine to your server and nothing
else is involved. The person sets nothing up, and nobody but them and your
server sees an event. Watches pick up from where they stopped when the host
is opened again.

A server that delivers only by webhook needs a public HTTPS address to post
to, and the person's machine has none. So offer push or poll on every event
type you can, beside webhook if you want it.

Where you cannot, run a relay for your plugin and name it:

```bash
npx agentpolyfill add events --relay https://events-relay.example.com
```

The copy then uses that relay for your plugin's servers, and only for their
event types that are delivered by webhook alone. Push and poll stay direct.
A webhook subscription needs a connection that carries the person's
credentials, such as an `Authorization` header in your server's entry. Muse
Code plugins cannot declare headers, so there your webhook-only event types
cannot be watched.
A relay or forwarder the person set up themselves comes first, and so does
the public relay when they turn it on. `MCP_EVENTS_RELAY=off` turns yours
off. Whoever runs the relay can read the payloads it carries until the
person's host collects them, so each watch through it tells the person that
your plugin set it up.
[The relay's guide](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/claude-code/mod/relay#a-relay-for-your-plugin)
says how to deploy one. You cannot name the public relay: only the person
can turn it on.

Without a relay of yours, a watch on a webhook-only event type fails until
the person sets up
[a relay or a forwarder of their own](./events#webhook-delivery-the-relay),
and it tells them how.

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

Use `--offer` when you want the host to offer the full install. Pi can offer
Events, Apps, Skills, Tasks and Server Cards, which make up the Pi package. Files is
experimental and left out of that package, so on Pi it can only be bundled. OpenCode can offer Events,
Files, Skills, Server Cards and ARD. On the other hosts, you can offer any family
with a plugin for that host, including Apps on Claude Code.

The offer asks once for each missing polyfill. Claude Code can also
install an optional dependency from a marketplace the person already added.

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
sign-in Codex holds. The Files polyfill serves plugin-shipped
servers too, from 0.1.1 in Codex (HTTP: 0.1.2), Copilot CLI, Antigravity and
Muse Code and from 0.2.0 in Hermes. Server Cards and ARD do not depend on
where a server is declared.

## Claude Code

### Bundled copies

| Polyfill | Folder in your plugin | Asks before starting | What you pass |
| --- | --- | --- | --- |
| Events | `vendor/events/` | No by default | — |
| Server Cards | `vendor/server-cards/` | No by default | `--origin` |
| ARD | `vendor/ard/` | Always | `--origin`, `--registry`, or both |
| Apps | `vendor/apps/` | No by default | — |

Claude Code loads one hooks module. When you bundle several families or also
set up an offer, the command writes `hooks/register-polyfills.ts` and names it
in `hooks/hooks.json`. If you have your own module, it prints the imports and
registration lines to add there. Hooks written inside `plugin.json` cannot
name a module, so the command moves them to `hooks/claude-polyfills.json`, and
removal puts them back. Run `claude plugin validate .` to check the manifest
and hooks.

Run `npx agentpolyfill add apps@claude-code` to include the five platform
helpers from the matching `mcp-apps-cli` release. The command verifies each
download against the bundle manifest. Use `--assets <folder>` to read the
release files from a local folder, or `--offer` to offer a separate install.

To try your plugin before you publish it, run
`npx agentpolyfill try --host claude-code` and use the commands it prints.
Events, Server Cards and ARD run in a plugin opened with
`claude --plugin-dir`. Apps finds your servers in Claude Code's list of
installed plugins, which leaves that plugin out, so no views open. For a
plugin that carries Apps, `try` makes a copy you can install.

Events serves the stdio and Streamable HTTP servers your plugin declares in
`.mcp.json` or `plugin.json`, once Claude Code reports them connected. If your
manifest declares `network.hosts`, add `127.0.0.1` for its helper, and
`github.com` and `release-assets.githubusercontent.com` for its optional Bun
download. [Events settings and relay hosts](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/claude-code#bundle-events-in-another-plugin).

### Offering the full install

The polyfill is an entry in your `optionalDependencies`, and a hooks module
asks where it is missing.
[Example and files](https://github.com/idosal/AgentPolyfill/tree/main/examples/plugin-with-polyfill/claude-code).

| File | Change |
| --- | --- |
| `.claude-plugin/plugin.json` | Adds the offered polyfill, such as `"mcp-events@agent-polyfill"`, to `optionalDependencies`. The polyfills are named here and nowhere else. |
| `hooks/offer-polyfill.ts` | The hooks module. |
| `hooks/hooks.json` | Names the module under `modules`, beside any command hooks. |
| The `marketplace.json` that lists your plugin | Adds `"allowCrossMarketplaceDependenciesOn": ["agent-polyfill"]`. |

If the command cannot read the marketplace that lists your plugin, it prints
the line for you to add there. If your plugin has a hooks module already,
call `offerPolyfills(on)` from its own `register`.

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

The offer on Windows has not been confirmed in a live Claude Code session.

## Copilot CLI

### Bundled copies

| Polyfill | Folder in your plugin | Asks before starting | What you pass |
| --- | --- | --- | --- |
| Events | `lib/events/` | No by default | — |
| Tasks | `lib/tasks/` | No by default | — |
| Files | `lib/files/` | No by default | — |
| Server Cards | `lib/server-cards/` | No by default | `--origin` |
| ARD | `lib/ard/` | Always | `--origin`, `--registry`, or both |

For Events, Tasks and Files the command adds two extensions under
`extensions/` and names that folder in `plugin.json`. One extension lists
the plugins in a session and one serves their servers. Copilot loads these
in experimental mode and can ask the person whether to launch each one.

The extension that lists the plugins exits when it is done, and Copilot shows
it as **failed** from then on. The copy is working while the serving
extension is running. When several plugins carry the same family, the
extension of a copy that isn't serving exits and is shown the same way. Its
servers are available through the serving copy.
Experimental mode already runs server tasks itself: Copilot calls the
server's tool, shows any question the task asks and returns its result. The
Tasks copy offers no tools unless the person starts Copilot with
`MCP_TASKS_FALLBACK=1`.

Server Cards and ARD each register an MCP server in the list Copilot reads and
add a `sessionStart` hook. Copilot shows the model a plugin's tool names without
their descriptions and leaves out a plugin server's instructions, so the hook
tells the model which sites and registries the copy's tools cover. It adds
nothing while the copy is off: turned off for this plugin or for every
plugin, or replaced by the enabled full plugin.

Copilot reads hooks from one place: the file or map named by `hooks` in
`plugin.json`, else `hooks.json`, else `hooks/hooks.json`. The command adds
the hook there, after your own. A plugin with no hooks for Copilot gets a
`hooks.json`, named in `plugin.json`. Codex also reads `hooks/hooks.json`, so
in a plugin with a Codex manifest the command stops without changes when you
have hooks of your own in that file and Copilot would read it. Name a separate
hooks file for Copilot in `plugin.json`, move any hooks Copilot should keep
into it, and run the command again.

### Publish it in a marketplace

Copilot installs a plugin by name from a marketplace. Installing one by its
path or repository still works, and Copilot warns that a later release will
accept only installs from a marketplace. A marketplace is a repository or a
folder with `.github/plugin/marketplace.json`:

```json
{
  "name": "acme",
  "owner": { "name": "Acme" },
  "plugins": [
    {
      "name": "acme-deploys",
      "description": "Deploys",
      "version": "1.0.0",
      "source": "./plugins/acme-deploys"
    }
  ]
}
```

The person adds the marketplace once and installs from it:

```bash
copilot plugin marketplace add acme/plugins
```

```bash
copilot plugin install acme-deploys@acme
```

A marketplace added from a folder on the machine loads the plugin from that
folder. One added from a repository or a URL keeps its own copy of the
plugin in Copilot's folder, and the bundled copies run from there. They work
the same way from either.

To try your plugin before you publish it, run
`npx agentpolyfill try --host copilot`, which writes such a folder for you and
prints the commands to install from it. ARD and Server Cards check Copilot's list of installed plugins before they start.
That list leaves out a plugin opened with `copilot --plugin-dir`, so there
they add no tools.

### Offering the full install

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

## Pi

### Bundled copies

| Polyfill | Folder in your plugin | Asks before starting | What you pass |
| --- | --- | --- | --- |
| Events | `vendor/events/` | No by default | — |
| Apps | `vendor/apps/` | No by default | — |
| Skills | `vendor/skills/` | No by default | — |
| Tasks | `vendor/tasks/` | No by default | — |
| Files | `vendor/files/` | No by default | — |
| Server Cards | `vendor/server-cards/` | No by default | `--origin` |
| ARD | `vendor/ard/` | Always | `--origin`, `--registry`, or both |

Your package keeps the extension that registers its MCP servers. The command
adds an entry in `pi.extensions` in your `package.json` for each copy. Pi's
built-in MCP extension must be enabled for copies that serve those servers.
Apps uses their existing connections. The package carries its renderer and
uses the person's own Chrome or Chromium.

### Offering the full install

An extension asks at startup. In Pi, one install adds Apps, Events, Skills,
Server Cards and Tasks together, and the question says so.
[Example and files](https://github.com/idosal/AgentPolyfill/tree/main/examples/plugin-with-polyfill/pi).

- You add `offer-polyfill.ts` to `pi.extensions` and name the forms you use in
  a top-level `"agentPolyfill": ["events"]` in `package.json`.
- On Install it runs `pi install git:github.com/idosal/AgentPolyfill` and
  reloads the session when it is idle. Otherwise a notice says to run
  `/reload`.
- If any of these forms is already installed, it offers nothing. ARD is
  installed from a clone and cannot be offered.
- An RPC client can be unattended while Pi reports a dialog; the client has to
  put the question to a person.

## OpenCode

### Bundled copies

| Polyfill | Folder in your plugin | Asks before starting | What you pass |
| --- | --- | --- | --- |
| Events | `vendor/events/` | No by default | — |
| Skills | `vendor/skills/` | No by default | — |
| Tasks | `vendor/tasks/` | No by default | — |
| Files | `vendor/files/` | No by default | — |
| Server Cards | `vendor/server-cards/` | No by default | `--origin` |
| ARD | `vendor/ard/` | Always | `--origin`, `--registry`, or both |

Bundling needs OpenCode 2.4 or later. The command wraps the server module
that `exports["."]` or `main` names in `package.json`, or `index.js` where
neither is set, and stops when there is none. It preserves the id your server
plugin exports. Give `--owner <id>` where it cannot read it. For copies that
serve your MCP servers, declare them with `ctx.mcp.transform(...)`.

The wrappers load your own server and terminal entries. A setup question
needs a local terminal.

### Offering the full install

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

## Codex

### Bundled copies

| Polyfill | Folder in your plugin | Asks before starting | What you pass |
| --- | --- | --- | --- |
| Events | `lib/events/` | No by default | — |
| Skills | `lib/skills/` | No by default | — |
| Tasks | `lib/tasks/` | No by default | — |
| Files | `lib/files/` | No by default | — |
| Server Cards | `lib/server-cards/` | No by default | `--origin` |
| ARD | `lib/ard/` | Always | `--origin`, `--registry`, or both |

The command adds one MCP server for each copy to your plugin's MCP config.
The key starts with your plugin's name, as in `<your-plugin>-events` or
`<your-plugin>-cards`.

- Events serves the local stdio servers your plugin declares with a `cwd`
  inside the plugin, and its Streamable HTTP servers that need no sign-in
  held by Codex. The command names a local server that has no `cwd`.
- If your `.mcp.json` lists servers without an `mcpServers` object, the command
  moves them into one. Codex ignores servers that sit beside that object.
  `update` corrects a list that an earlier version of the command left that way.
- Servers written inside the Codex manifest move to a file, and removal puts
  them back.
- A server whose header value comes from an environment variable needs that
  variable's name in `env_vars` of the copy's launcher too.
  Without it the server is not served, and the Events tools name the missing
  variable. Names you add there stay through later runs.
- If Claude Code or Copilot reads the same `.mcp.json`, the command gives Codex
  its own server list, `.codex-plugin/mcp-servers.json`, so that the other host
  does not start the Codex helper. Codex does not fill in
  `${CLAUDE_PLUGIN_ROOT}`, so its list names those files from the plugin's
  folder, as `./server.mjs` with `"cwd": "."`. A server you add later goes in both files, and a later run
  names the servers that differ. A `cwd` that only Codex's list carries is
  not counted as a difference. If you changed that list, removal leaves it in
  place and says how to go back to one file.

To try your plugin before you publish it, run
`npx agentpolyfill try --host codex` and use the commands it prints. Codex
installs plugins from a marketplace, which can be a folder with
`.agents/plugins/marketplace.json`, and `try` writes one that links to your
plugin. Codex keeps its own copy of the plugin, so run the printed
`codex plugin add` line again after an edit and open a new session.
- When several plugins carry Events, Codex can list a second copy's tools
  until the first call settles which copy serves. An optional hook entry
  settles this before the first call.

### Offering the full install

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

## Hermes

### Bundled copies

| Polyfill | Folder in your plugin | Asks before starting | What you pass |
| --- | --- | --- | --- |
| Events | `mcp/lib/events/` | No by default | — |
| Skills | `mcp/lib/skills/` | No by default | — |
| Tasks | `mcp/lib/tasks/` | No by default | — |
| Files | `mcp/lib/files/` | No by default | — |
| Server Cards | `mcp/lib/server-cards/` | No by default | `--origin` |
| ARD | `mcp/lib/ard/` | Always | `--origin`, `--registry`, or both |

- Hermes loads a package that carries MCP declarations as a collection:
  `mcp/` holds the declarations and `runtime/` holds the Hermes plugin. If you already
  have a `register(ctx)` in `runtime/__init__.py`, add each copy's printed lines
  there before any return. The command creates
  `runtime/plugin.yaml` and `runtime/__init__.py` when they are missing and
  fills in the runtime manifest's version and description from `mcp/plugin.json`,
  using `1.0.0` and `<plugin name> plugin` for missing values.
- A plugin with `plugin.yaml` and `__init__.py` at its root is left with three
  steps, which the command prints. Move your Python code into `runtime/`,
  where the command has written an `__init__.py` whose `register(ctx)` loads
  the copy: your imports and other top-level code go above `register(ctx)`,
  and your own registration goes below those lines. Copy the fields of your
  manifest, except `name`, into `runtime/plugin.yaml`, and delete the root
  `plugin.yaml` and `__init__.py` once their contents have been moved. The `requires_hermes` line the command wrote there is the oldest
  Hermes that loads a copy. List your servers in `mcp/mcp.json`, with their
  files inside `mcp/`. Hermes reads that file only in the shape the command prints: a
  `$schema` line and `mcpServers` at the top, and a `type` on each server.
  Then run the command again, which checks the move and records the files as
  you left them. The command repeats the server-list step for Events, Skills,
  Tasks and Files while the list is empty.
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
- Events needs `allow_gateway_injection` granted to your plugin in
  Hermes's settings, and offers no Events tools without it.
  `/<your-plugin>-events` gives the person the `hermes config set` command
  for it. Hermes can also show that command once on a local turn. That
  reminder has not been confirmed in a live session.
  Tasks can start and follow a task without that grant. To wake the session
  when a task finishes, the serving plugin needs the grant.

### Offering the full install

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

## Antigravity

### Bundled copies

| Polyfill | Folder in your plugin | Asks before starting | What you pass |
| --- | --- | --- | --- |
| Events | `lib/events/` | No by default | — |
| Skills | `lib/skills/` | No by default | — |
| Files | `lib/files/` | No by default | — |
| Server Cards | `lib/server-cards/` | No by default | `--origin` |
| ARD | `lib/ard/` | Always | `--origin`, `--registry`, or both |

The command adds each copy's server to `mcp_config.json` and its hooks to
`hooks.json`. Antigravity builds tool names from the plugin, server and tool,
within 64 characters. The command stops if the name leaves no room.

Events also adds a sidecar under `sidecars/events-wake/`. In the CLI an event
arrives on the next turn. To wake an idle conversation in the App, the
person turns the sidecar on in Antigravity's settings.

### Offering the full install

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

## Muse Code

### Bundled copies

| Polyfill | Folder in your plugin | Asks before starting | What you pass |
| --- | --- | --- | --- |
| Events | `lib/events/` | No by default | — |
| Skills | `lib/skills/` | No by default | — |
| Tasks | `lib/tasks/` | No by default | — |
| Files | `lib/files/` | No by default | — |
| Server Cards | `lib/server-cards/` | No by default | `--origin` |
| ARD | `lib/ard/` | No by default | `--origin` |

The command adds each copy's server and hooks to `.muse-plugin/plugin.json`.
Muse asks the person to approve the capabilities your plugin adds and asks
again when an update changes their commands. Where you choose `--ask`, the
copy stays off until the person types the line in its terminal notice.

ARD on Muse Code looks up listed origins only. It searches no registry. Use
`--ask=ard` to require a startup choice for this copy.

### Offering the full install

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

## Cursor, Grok Build and Grok Bot

The checkout supports one plugin format for these hosts. Use `--host cursor`
or its alias `--host grok-bot`. Selecting both creates one set of MCP entries.
The host handles tool approval. These bundles run on Node.js 22.13 or newer
and do not add startup prompts or install offers.

For a plugin with a server named `orchard` and a job called `harvest`, run
these commands from the AgentPolyfill checkout.

```sh
node examples/plugin-with-polyfill/add-polyfill.cjs add --plugin /path/to/plugin --host cursor --auto --task-tool orchard:harvest
node examples/plugin-with-polyfill/add-polyfill.cjs add --plugin /path/to/plugin --host cursor ard server-cards --origin https://example.org
node examples/plugin-with-polyfill/add-polyfill.cjs check --plugin /path/to/plugin
```

Use a named plugin in `.cursor-plugin/plugin.json`. Declare its servers in
`.mcp.json` or `mcp.json`, or set `mcpServers` in the manifest to a server map
or the path to one file containing a `mcpServers` map. Give Cursor a separate
file if another host also reads `.mcp.json`. The helpers accept anonymous
HTTPS endpoints and `node` with one script such as
`${CLAUDE_PLUGIN_ROOT}/publisher.mjs`. They do not reuse account credentials.
Use `--probe` only on publishers you trust, because it starts them.

- `--auto` detects Skills, Events, Tasks and Files. Skills reads verify the
  selected guide. Files transfers require an approval response from the host.
- Repeat `--task-tool server:tool` for every job the Tasks helper may start.
  The supplied list replaces the previous one. A new copy starts with no
  allowed jobs. Changing a server declaration drops its previous permissions
  on update. The original server's own tools remain available independently.
- Events reads one polling page or waits up to 15 seconds for a push.
  It does not register webhook receivers. For a one-time Grok routine with
  a remote publisher, an operator can run
  `node lib/agentpolyfill/events/server.mjs --arm-once orchard harvest.ready`
  in the plugin folder. Set `GROK_ROUTINE_FILE` to an absolute path to a private
  JSON file with `url` and `key` (mode 600) and `GROK_RECEIPT_DIR` to a private
  directory (mode 700). Keep both outside the plugin.
- Server Cards and ARD require explicit origins. They perform discovery only.

Ship the generated files with the plugin. Local marketplace installation
and tool calls were verified in Cursor / Grok Build. Grok Bot showed the
local plugin as connected but its cloud computer could not find the tools.
Treat Grok Bot bundling as experimental until you can call the tools from
a Bot with access to the distributed plugin.

## T3 Code

T3 Code threads load the underlying agent's plugins. The Claude Code and
Codex instructions apply within what T3 Code shows of each agent's questions.

## What the person agrees to

The offer can add another publisher's plugin, and often a marketplace.
The choice to install it belongs to the person. A bundled copy comes with
the plugin they chose. Its startup question and the host's approvals for
what it does are separate choices.

## One copy

Bundle with the setup command, and don't list the polyfill in your own
marketplace or copy its whole plugin into yours. A bundled copy is built to
live beside others: it serves participating plugins, combines with other
copies of its family, and does nothing when the full polyfill is enabled. A second
copy of the full plugin does none of that, and a host can load both for someone who
also installs the polyfill from here.

## Removing it

```sh
npx agentpolyfill remove events
```

- `remove` takes out what the command added, for the polyfills and hosts
  you name: the copy's folder, its registration, an offer's module and the
  record of the run. `remove all` takes out everything, and a plugin that
  had nothing but the command's changes is left as it was before.
- A file of yours that loads the copy is not edited. The command names the
  lines to take out of it, such as the two in your own hooks module or the
  import in an OpenCode plugin, and removes the copy on the next run. The
  module of an offer is handled the same way.
- A file in the copy that you changed is left in place, and the command says
  which.
- The person can turn off a bundled copy, or uninstall a full polyfill.
  Your plugin keeps loading.
- In Claude Code, a polyfill that came in as a dependency is removed by
  `claude plugin prune` once your plugin is uninstalled. One installed through
  the question stays until the person uninstalls it.

## When the host ships the extension

A polyfill can leave this project once a host supports its extension, as the
[Skills polyfill](./skills#migrate-from-the-retired-plugin) did in Claude
Code. An install from the question would then fail, so take the polyfill out
of that host in your next release, with `remove` and the pair, such as
`npx agentpolyfill remove skills@claude-code`. A bundled copy leaves the same
way.
