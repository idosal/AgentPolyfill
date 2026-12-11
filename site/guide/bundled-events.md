---
description: A plugin you installed carries its own copy of the Events polyfill. What the copy does on your machine, how to turn it off for one plugin or for all of them, and where its files are, host by host.
---

# Events that came with a plugin

A plugin you installed includes Events from AgentPolyfill. A plugin reaches a
service, such as your build system, through programs called MCP servers.
Events lets that plugin's MCP servers notify your agent when something you
asked about happens, such as a build finishing. When the notification arrives, the agent starts a
turn in that session: it begins working on the news without you typing
anything. The plugin's author included it because the host does not support
MCP Events yet.

AgentPolyfill is an independent open-source project. The copy is part of the
plugin, in the version its author shipped, and it is removed when you remove
the plugin. For other families, see [Polyfills that came with a plugin](./bundled-copies).

## What the copy does

- It serves the MCP servers that plugin declares. Servers you set up yourself
  are not served. To find the plugin's servers, and to see which other
  plugins carry a copy, it reads the host's list of installed plugins and
  servers. In Codex that means reading Codex's `config.toml` and running
  `codex plugin list`, and `codex mcp list` where one copy serves several
  plugins.
- It connects to those servers and, by default, to nothing else. Some servers
  send their events as webhooks, which need an address on the internet to
  arrive at. A relay provides that address. You can set one up, with
  `MCP_EVENTS_RELAY_URL`, a `relay.json`, or `MCP_EVENTS_RELAY=public` for
  [the public relay](./events#webhook-delivery-the-relay). The plugin may also
  name a relay its publisher runs, which the copy uses only for that plugin's
  servers, for event types they deliver by webhook alone, and only when you
  set up none of your own. `MCP_EVENTS_RELAY=off` turns the plugin's relay
  off. A relay receives the event contents it forwards, and a watch that goes
  through the plugin's relay says so when it starts. In Claude Code,
  `/<plugin>-events setup` downloads Bun from GitHub when you choose
  **Download**.
- It runs a few commands of the host and of your system: the host's own
  commands that list plugins and servers, `ps` in Codex to see which copy is
  running, and `codex queue --resume` to deliver an event to a Codex session.
  In Claude Code the helper listens on `127.0.0.1`, and where neither Node nor
  Bun is on the PATH the copy starts your login shell to look for them, which
  runs your shell's startup files. A Claude Code server whose settings name a
  `headersHelper`, a command that prints the sign-in headers to send, has that
  command run to connect to it. In Pi, a server setting that starts with `!`
  runs a shell command to get its value.
- An event's contents become part of the conversation, so they go to the
  model with the rest of it.
- It opens its own connection to each server. For a local server, that starts
  a second process of that server.
- Starting a subscription still goes through the host's own approval, where
  the host has one. In Muse Code the copy asks you to type a line that
  approves each one.
- When several plugins you installed carry Events, one copy serves them all:
  the one with the newest version. That copy is code from one of those
  plugins. It connects to the other plugins' servers with the settings those
  plugins declare, and it reads and writes their saved subscriptions and
  received events. Each plugin's subscriptions and answer are kept under that
  plugin's name, and a plugin you turned off is left out. A plugin whose
  author chose otherwise is served only by its own copy. In Pi a second copy
  takes part: the one Pi loads first keeps the answers and handles
  `events preference` for all of them, whichever copy serves.
- If you install [the Events polyfill itself](./events), every copy does
  nothing and the polyfill serves those plugins' servers along with your own.

The `README.md` in the copy's folder lists the commands the copy runs, the
settings that change what it contacts, and the files it writes in your host.

## The question

A plugin's author decides whether the copy asks first. One that asks shows
the host's own question once:

> Turn on Events for acme-deploys? acme-deploys's servers can then notify
> Claude Code (for example when a job finishes), and Claude Code starts a turn
> in this session when they do.

The choices are **Not now** and **Turn on**. Not now is remembered, and the
copy stays off for that plugin until you change the answer. A run with nobody
at the prompt is not asked, and the copy stays off for it.

Three hosts put the question differently:

- Codex asks in its form on your first request that uses Events. A form left
  unanswered for 30 seconds closes with nothing saved, and a later session
  asks again.
- Antigravity's CLI shows its approval card, with Antigravity's own buttons.
  The App shows a notice with the command to run instead. That notice has not
  been confirmed in a live session.
- Muse Code gives a plugin no question, so the copy shows one notice with the
  lines to type: `turn on events for <plugin>`, or `not now for <plugin>`.

A copy that does not ask starts with the plugin. You can still turn it off.

An event does not start a turn everywhere. In Antigravity's CLI, and in the
App without the plugin's wake sidecar, it arrives with your next turn. In
Muse Code a recurring notification arrives with your next message.

## Turn it off for one plugin

Use the plugin's name as the host shows it. Five hosts change the answer from
inside the host:

| Host | Turn it off | Turn it back on |
| --- | --- | --- |
| Claude Code | `/<plugin>-events off` | `/<plugin>-events on` |
| Pi | Type `events preference <package>` and choose **Not now** | The same line, then **Turn on** |
| OpenCode | In the command palette, **Change Events for \<plugin\>**, then **Not now** | The same entry, then **Turn on** |
| Hermes | In `hermes --tui`, `/<plugin>-events`, then **Not now** | The same command, then **Turn on** |
| Muse Code | Type `turn off events for <plugin>` | Type `turn on events for <plugin>` |

In Pi, `<package>` is the plugin's package name, and typing
`events preference` alone lists the names it accepts. In Muse Code,
`events help` lists the plugin names and the lines. OpenCode's entry needs a
local terminal. Hermes opens the choice in `hermes --tui` and other local
sessions that ask before approving actions, and elsewhere says to use
`hermes --tui`. Claude Code has no `/<plugin>-events` while the Events
polyfill itself is installed, because the copies do nothing then.

Three hosts change it with a command in a terminal, run from any folder. Put
your plugin's name in place of `<plugin>`, and use `on` in place of `off` to
turn it back on. Each `*` stays as it is: your shell fills in the folder
names it stands for.

```sh
# Codex
node ~/.codex/plugins/cache/*/<plugin>/*/lib/events/helper.js --choice off

# Copilot CLI
node ~/.copilot/installed-plugins/*/<plugin>*/lib/events/choice.mjs off

# Antigravity
node "$HOME/.gemini/config/plugins/<plugin>/lib/events/server.mjs" --choice off
```

- Codex: the first `*` is the marketplace the plugin came from and the second
  is its installed version. The command works while the plugin is enabled in
  Codex and the Events polyfill itself is not. The copy runs on Node, so Node
  is already there.
- Copilot CLI: the `*` after the name covers a plugin installed without a
  marketplace, whose folder is `_direct/<plugin>-` followed by a few letters
  and digits. The command needs Node 22.13 or later, and it starts Copilot
  briefly, without a window, to look up the installed plugins.
- Antigravity: the copy runs on Node, so Node is already there.

Where a `*` matches more than one folder, the Codex and Copilot commands
change nothing and print a full line to run instead.

These work the same whether the copy asked first or started with the plugin.
Your answer is saved for that plugin only and survives its updates. Claude
Code and Pi apply it in the session you made it in, and other sessions that
are open keep what they had. On the other hosts, start a new session after
changing it.

Two hosts also take the setting in a file. In OpenCode, replace the plugin's
entry in the `plugins` list of `opencode.json` with
`{"package": "<package>", "options": {"off": true}}`. In Muse Code, put
`{"MCP_EVENTS_OFF": "1"}` in
`~/.local/share/muse/plugins/data/<plugin>/mcp-events/settings.json`, and
create the file if it is not there.

## Turn it off everywhere

In the terminal you start the host from, run `export MCP_EVENTS_OFF=1`
(in PowerShell, `$env:MCP_EVENTS_OFF='1'`), then start the host from that
terminal. Every copy stays off while the variable is set, and each plugin's
own answer is kept for when you unset it. Most of the controls for one plugin
are not there while it is set, and the commands for Codex and Hermes say to
unset it first, so change a plugin's answer after unsetting it. A line in
your shell's startup file makes the variable last. Claude Code also reads it
from the `env` block of `~/.claude/settings.json`.

Two hosts do not pass your environment to a plugin, so the setting is a file:

- Antigravity: `"MCP_EVENTS_OFF": "1"` in
  `~/.gemini/agentpolyfill/mcp-events/settings.json`.
- Muse Code: `"MCP_EVENTS_OFF": "1"` in
  `~/.local/share/muse/plugins/data/mcp-event-monitor/settings.json`. While
  it is set, the copy does not answer the typed lines above, and Muse passes
  them to the model as ordinary messages.

## Where it lives

The copy's folder is inside the installed plugin. Its state is in the host's
own folders, and stays there after the plugin is removed, so delete it to
remove saved subscriptions, received events and logs.

| Host | Copy, inside the plugin | State |
| --- | --- | --- |
| Claude Code | `vendor/events/` | `~/.claude/plugins/data/<plugin>-<marketplace>/mcp-events/`, `~/.claude/plugins/events-claims/`, and your answer in `~/.claude/plugins/store/` |
| Codex | `lib/events/` | `~/.codex/bundled-events/<plugin>@<marketplace>/` and `~/.codex/events-claims/` |
| Copilot CLI | `lib/events/` | `~/.copilot/bundled-events/`, and the folders beside it whose names start with `events-` |
| Pi | `vendor/events/` | `~/.pi/agent/mcp-events/bundled/` and `~/.pi/agent/mcp-events-choices/` |
| OpenCode | `vendor/events/` | `~/.local/share/opencode/mcp-events/`, in `choices/` and `owners/`. The Events polyfill itself keeps its state in the same folder |
| Hermes | `mcp/lib/events/` | `~/.hermes/bundled-events/<plugin>/`, and the folder under `~/.hermes/plugin-data/` whose name contains the plugin's name, which holds your answer |
| Antigravity | `lib/events/` | `~/.gemini/agentpolyfill/mcp-events/bundles/` |
| Muse Code | `lib/events/` | `~/.local/share/muse/plugins/data/<plugin>/mcp-events/` and `~/.local/share/muse/events-claims/` |

A host home you moved with its own variable, such as `CLAUDE_CONFIG_DIR`,
`CODEX_HOME` or `XDG_DATA_HOME`, moves these folders with it. In Pi and
OpenCode each plugin's state folder is named by a hash, so the name does not
say whose it is: of the package's name and where it is installed in Pi, and
of the plugin's ID in OpenCode. Deleting the folders in the table clears
every plugin's state there.

The host folders start with a dot, so a file browser hides them unless you
ask it to show hidden files. In a plugin made for several hosts the copy's
folder can carry the host's name, such as `lib/events-codex/`, and the
commands above then take that folder's name. The `README.md` in the folder
says which host it is for.

## What each host needs

| Host | Needs |
| --- | --- |
| Claude Code | Node 20 or later, or Bun |
| Codex | Node 20 or later on the PATH Codex runs with |
| Copilot CLI | Experimental mode, which is what lets Copilot load a plugin's extensions. Changing an answer needs Node 22.13 or later. Copilot lists `<plugin>-events-inventory` as **failed** once it has checked which plugins the session uses, and Events is working while `<plugin>-events` is running |
| Pi | Pi's built-in MCP extension, enabled |
| OpenCode | OpenCode 2.4 or later. The question and the palette entry need a local terminal. In OpenCode Desktop, in a remote workspace or with `--server`, a copy that asks first stays off |
| Hermes | `allow_gateway_injection` granted to the plugin in Hermes's settings. Without it the copy offers no Events tools. `/<plugin>-events` gives the `hermes config set` command that grants it |
| Antigravity | Node 20 or later, and Node 22 or later to use a relay. The App starts a turn for an idle conversation only with the plugin's wake sidecar turned on. In the CLI an event arrives with your next turn |
| Muse Code | Node 22.13 or later. Each capability the copy adds is approved with the plugin |

Where a requirement is not met, the plugin's own servers and tools keep
working without Events.

## Report a problem

A problem with what a plugin does with Events belongs with that plugin's
author. A problem with the copy itself can be reported at
[AgentPolyfill](https://github.com/idosal/AgentPolyfill/issues), and a
security problem [in private](https://github.com/idosal/AgentPolyfill/security).
