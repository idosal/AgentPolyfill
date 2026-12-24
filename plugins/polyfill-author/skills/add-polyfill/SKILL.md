---
name: add-polyfill
description: Adds an AgentPolyfill polyfill for an MCP extension (Events, Apps, Skills, Tasks, Server Cards, ARD or Files) to a plugin, so the people who install the plugin get the extension in hosts that have not shipped it. Use when a plugin's MCP server uses an MCP extension and the plugin should work in Claude Code, Codex, Copilot CLI, Pi, OpenCode, Hermes Agent, Antigravity or Muse Code; when asked to bundle, add, update, check or remove a polyfill in a plugin; or when a plugin's CI says its polyfill copy is out of date.
---

# Add a polyfill to a plugin

A plugin whose MCP server uses an extension can bring the polyfill for it
along. One command, `agentpolyfill`, does the work. Where the host can carry a
copy, it copies the polyfill into the plugin, and that copy serves only this
plugin's servers. Where it cannot, it sets the plugin up to offer the install
of the full polyfill. The plugin installs and works without either.

**Run the command. Do not write its files by hand.** Each file of a bundled
copy is checked against its published hash, and the command records what it
added, so a later run can refresh or remove exactly that. A copy assembled by
hand has no record, so the command cannot refresh or remove it, and it may not
load. A hand edit to a copy fails the plugin's check, and the next refresh
overwrites it.

Run it from the plugin's folder, or add `--plugin <folder>`. It needs Node.js
18 or later. The commands below start with `npx --yes` so that npm fetches the
command without stopping to ask.

## Step 1: find what the plugin needs

**The hosts.** The command reads the plugin's manifests:

| Host | What marks the folder as its plugin |
|---|---|
| Claude Code | `.claude-plugin/plugin.json` |
| Codex | `.codex-plugin/plugin.json` |
| Pi | a `package.json` with a `pi` key |
| Muse Code | `.muse-plugin/plugin.json` |
| Hermes Agent | `plugin.yaml` beside `__init__.py`, or the `mcp/` and `runtime/` layout |
| Copilot CLI, OpenCode, Antigravity | not certain from files alone: name the host the first time |

The command adds a polyfill to the hosts the plugin already supports. It does
not port the plugin to a new host.

**The extensions.** Read the MCP server the plugin declares. Preview with
`npx --yes agentpolyfill add --auto --check`. It reads JavaScript, TypeScript
and Python in this repository, and starts and contacts no server. The preview
exits 1 when it would change files, and also when it could tell nothing from
the code. Its last part names each server it could not read and why.
When a person runs it in their own terminal, it asks before it contacts a
server that has only an address. That question is for the author. In your own
runs, contact servers only with `--probe`, and only when the author agrees.

For a custom wrapper or dynamic registration, trace the declared entry point
to the real server capabilities and model-visible tools. Look at the active
configuration and follow imports. Ignore client capabilities, examples and
unused registrations. Never infer that a protocol is absent from a missing
source match. `add --auto --probe --check` asks the servers instead. It starts
the local ones and contacts the others, so run it only when the author agrees.
Otherwise name the families you verified in the code. Match what the server uses.

| Polyfill | The server |
|---|---|
| `events` | publishes event types the agent can watch (MCP Events) |
| `apps` | returns tools with a UI resource to render (MCP Apps) |
| `skills` | serves skills as resources (MCP Skills) |
| `tasks` | has tools that run as long-running tasks (MCP Tasks) |
| `server-cards` | is found through a Server Card that a site of the plugin's publishes |
| `ard` | is found through a site's `ard.json` or an ARD registry |
| `files` | returns files to save outside the conversation. Experimental: add it only when the author asks for it by name |

If the server uses none of these, the plugin needs no polyfill. Say so and
stop. If you cannot tell, ask the author which extensions the server uses.

## Step 2: look before changing anything

```sh
npx --yes agentpolyfill list
```

It changes nothing. For each host it shows what the plugin has, what it could
have, and what the host has built in. A polyfill the host has built in is not
added there, and naming that pair stops the run with the reason.

## Step 3: add the polyfills

Always name the polyfills. The command asks questions only of a person at a
terminal who named nothing, so a run with names never waits on input. A run
of `add` with no names stops with the command to use instead of guessing.

```sh
# on every host the plugin has
npx --yes agentpolyfill add events

# chosen pairs
npx --yes agentpolyfill add events tasks@codex,pi

# a host the files do not show, named the first time
npx --yes agentpolyfill add events@copilot

# Server Cards and ARD look up only the sites you list
npx --yes agentpolyfill add server-cards --origin https://docs.example.com
```

If the author would rather choose for themselves, give them
`npx agentpolyfill add` to run in their own terminal. It asks which hosts and
polyfills, and prints the command for their choices before it changes
anything. For a plugin that has only a server's address, they can run
`npx agentpolyfill add --auto` there and answer its question.

Each run adds to the last. Use only origins that belong to the plugin's
author. A discovery copy whose lists are empty serves nothing, and the command
prints the flag that adds an entry.

Leave the defaults for asking and combining unless the author decides
otherwise:

- `--ask` makes the host ask the person once before the copy starts.
  `--no-ask` removes the question where the copy allows it. ARD copies that
  can search always ask.
- `--no-combine` keeps the plugin's servers with its own copy when other
  installed plugins carry the same polyfill. It is for servers whose
  credentials only the plugin's own release should handle.

## Step 4: finish what the command leaves

The command prints what it did, file by file. Where it cannot make an edit
safely it prints a step under "Left for you", with the exact lines. Typical
ones: lines to add to a `register(ctx)` the author wrote for Hermes, moving a
root-level Hermes plugin into `runtime/` and `mcp/`, or the id an OpenCode
server plugin exports (`--owner <id>`).

Do each step, then run the same command again. The setup is finished when a
run prints no step.

## Step 5: check it in the host

The command prints the host's own validator after a change where there is
one. Run it:

| Host | Check |
|---|---|
| Claude Code | `claude plugin validate .` |
| Muse Code | `muse plugins validate .` |
| Antigravity | `agy plugin validate --strict .` |
| Hermes Agent | `hermes plugins validate runtime` and `hermes plugins validate mcp` |

Then run `npx --yes agentpolyfill doctor`. It reads the plugin offline, says
whether each copy is ready or will not run, and gives the reason and the fix.
It exits 1 while a copy will not run.

To load the plugin in a host, run `npx --yes agentpolyfill try`. It prints the
commands for each host and runs none of them. They change the author's own
host setup, so give them to the author unless they asked you to run them.
Load the plugin once and confirm the polyfill's tools are
listed for the plugin's server. The `README.md` inside each copy says what it
runs, what it contacts and what it writes on the person's machine.

## Step 6: commit and tell the author

Commit everything the command wrote, including its records:
`.add-polyfill.json` or `.add-polyfill-<host>.json`, each copy's
`.add-polyfill-files.json`, and each copy's `bundle.json`.

Tell the author:

- which polyfills are bundled and which are offered, per host;
- to add one line to the plugin's README saying what the folder is, with a
  link to `https://agentpolyfill.com/guide/bundled-copies`;
- to add `npx agentpolyfill@<version> check` to CI, with the version
  `npx agentpolyfill version` prints. It changes nothing and exits 1 when a
  run would change a file. A version reads the files of its own release, so
  the check fails when a set-up file was edited, and not because a newer copy
  came out. After an `update` with a newer version, CI names that version.
  After `--auto`, the check may print a note that its hints are out of date.
  The note is no failure, and the command it prints clears it.

## Later: update, check, remove

```sh
npx --yes agentpolyfill@latest update        # refresh every copy and offer, before a release
npx --yes agentpolyfill doctor               # say why a copy will not run, exit 1 if one will not
npx --yes agentpolyfill check                # change nothing, exit 1 if a run would change a file
npx --yes agentpolyfill remove tasks@codex   # one pair; "remove all" takes out everything
```

`@latest` makes npm fetch the newest release of the command, and with it the
newest copies. Without it npm can reuse a version it fetched before. A plugin
that was set up with `--ref` keeps reading that ref until `--no-ref` clears
it.

Removal leaves a file the author changed since in place and names it. When the
author's own file still loads the copy, it prints the lines to take out. Take
them out and run it again.

## Without npm

The same file runs straight from the repository, with the same words and
options:

```sh
curl -fsSL https://raw.githubusercontent.com/idosal/AgentPolyfill/main/examples/plugin-with-polyfill/add-polyfill.cjs | node - add events
```

The commands it prints are written for the file: the polyfills follow its
name, and `--list`, `--check` and `--remove` are flags. `--help --all`
lists every option.

## Reference

The guide for plugin authors has each host's details, limits and what the
person who installs the plugin sees:
`https://agentpolyfill.com/guide/plugin-authors`.
