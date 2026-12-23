---
description: Set up polyfills in your plugin, load the plugin in your own hosts, find out why a copy does nothing, and release it. The commands for plugin authors, in the order you need them.
---

# Try it and fix it

This page takes your plugin from its first polyfill to a release. The
[guide for plugin authors](/guide/plugin-authors) has the options and the
details of each host.

## Set it up

In your plugin's folder, run:

```sh
npx agentpolyfill add --auto
```

It reads your servers' code, adds the polyfills they use and prints each file
it changed. It starts no server. When the plugin has only a server's address, it
asks at a terminal before it contacts that server. When it cannot tell what a
server uses, it says so and prints what to run instead. When a step needs your
decision, the run ends with "Left for you" and what to do. To choose the
polyfills yourself, run `npx agentpolyfill add` at a terminal.

## Try it in your hosts

```sh
npx agentpolyfill try
```

This prints the commands that load your plugin from its folder, for each host
the plugin is set up for. It runs none of them and changes nothing in your
plugin. Add `--host` with a host's name to see one host.

Codex and Copilot CLI install plugins from a marketplace, so for those `try`
writes a small one in a temporary folder, with a link to your plugin. Claude
Code opens your folder for one session with `--plugin-dir`. Apps needs an
installed plugin there, so for a plugin that carries Apps `try` puts a copy in
the marketplace instead. The other hosts take the folder itself.

| Host | After you edit your plugin |
| --- | --- |
| Claude Code | Run the printed `claude --plugin-dir` line again. With Apps, run `npx agentpolyfill try` again, then open a new session. |
| Copilot CLI | Open a new session. |
| Codex | Run the printed `codex plugin add` line again, then open a new session. |
| Pi | Run the printed `pi -e` line again. |
| OpenCode | Open the project again. |
| Muse Code | Run `muse plugins update` with your plugin's name, approve it again, then open a new session. |
| Antigravity | Run the printed `agy plugin install` line again, then open a new conversation. |
| Hermes, Cursor | Copy the folder again with the printed line, then open a new session or restart Cursor. |

In the new session, ask the agent for something only your server offers, such
as the events it publishes or the skills it serves. The copy's tools answer
for your plugin's servers.

When you are done, run the lines printed under "To take it out again".

## Find out why a copy does nothing

```sh
npx agentpolyfill doctor
```

It checks every copy in your plugin without starting a server or using the
network. Each copy is `ready` or `will not run`, with the reason and, where
one command fixes it, that command:

```text
Claude Code
  events · ready · files ok · automatic
Codex
  events · will not run · files ok · automatic
    clock: no "cwd" in .mcp.json, so Codex starts it in the session's folder and the copy does not serve it. If the server can start in the plugin's folder, add "cwd": "." to its entry.
```

`doctor` exits 1 when a copy will not run, so it can also guard a release. Add
`--json` to read the result from a script.

It finds these problems:

- A file of the copy is missing.
- Server Cards or ARD has no site to look up.
- The entry that loads the copy is gone from a hooks file, manifest or server
  list, or your own hooks module does not load it.
- Codex starts your server where the copy cannot reach it.
- The copy's settings leave out every server you have.
- Hermes has no server list it can read.

### When the copy is ready and still does nothing

`doctor` reads your plugin. It cannot see what happens inside a session, so
check these next:

- **The session is older than your change.** Open a new one.
- **The copy asks before it starts.** ARD always asks when it can search, and
  the others ask if you chose `--ask`. The tools appear after the person agrees.
- **The host needs an option.** Copilot CLI loads Events, Tasks and Files only
  with `copilot --experimental`. Hermes lets Events start a turn only after the
  person allows it, and `/<your-plugin>-events` shows the command.
- **You opened the plugin with `--plugin-dir`.** Apps in Claude Code, and ARD
  and Server Cards in Copilot CLI, work only in an installed plugin. Use the
  commands from `try`.
- **The host supports the feature itself.** The copy then leaves the work to
  the host. `npx agentpolyfill list` shows what each host has built in.
- **The server does not announce the feature.** Run
  `npx agentpolyfill add --auto --probe --check` to see what each server
  reports when it is asked. This starts your local servers and contacts the
  others.

## Release it

```sh
npx agentpolyfill update
npx agentpolyfill doctor
```

`update` brings each copy to the newest version and shows the change, as in
`version 0.11.0 → 0.11.2`. Commit everything the command wrote, including its
records, and raise your plugin's version so that hosts with a stored copy pick
up the release.

In CI, run the check and `doctor`:

```sh
npx --yes agentpolyfill check
npx --yes agentpolyfill doctor
```

`check` exits 1 when your files differ from what `update` would write. To keep
it from failing when a newer copy comes out, [name a version](/guide/plugin-authors#see-check-update-and-remove).

To take a polyfill out again, run `npx agentpolyfill remove` with its name.
