# mcp-events for GitHub Copilot CLI

Copilot can watch events on your MCP servers ("tell me when a deploy fails")
and act when one fires, even while the session sits idle with nobody typing.

<a href="https://agentpolyfill.com/media/events.mp4">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="../../../site/public/media/events.jpg">
    <img src="https://raw.githubusercontent.com/idosal/AgentPolyfill/media/docs/media/demos/events.gif" alt="An idle Claude Code session wakes when a Cloudflare Worker throws a JSON parsing error.">
  </picture>
</a>

[Watch a Worker error wake Claude Code (15 s)](https://agentpolyfill.com/media/events.mp4)

Also available for [Claude Code](../claude-code/README.md),
[Codex](../codex/README.md) and [Pi](../pi/README.md).

This plugin implements the client side of the MCP Events extension,
[SEP-3415](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/seps/3415-events-extension.md)
(the Final text, as of 24 November 2026), which Copilot doesn't support yet.
Details are in [Spec and conformance](#spec-and-conformance).

## Install

From a clone of this repository (checked in Copilot CLI 1.0.115):

```bash
git clone https://github.com/idosal/AgentPolyfill.git
copilot plugin marketplace add ./AgentPolyfill
copilot plugin install mcp-events@agent-polyfill
```

Copilot loads a plugin from a local marketplace where it is, without copying
it, so keep the clone; `git pull` in it brings the next version.
From GitHub, `copilot plugin marketplace add idosal/AgentPolyfill` adds the
same marketplace (Copilot reads its `.github/plugin/marketplace.json`), and
Copilot keeps its own copy. Checked in Copilot CLI 1.0.105. Not checked in
1.0.115, in the interactive TUI, or in VS Code. The install is one folder,
[`plugin/`](plugin/), of about 0.6 MB: a manifest and one JavaScript file.

You need:

- **GitHub Copilot CLI 1.0.115 or newer**, with **experimental mode on**. The
  plugin is a Copilot *extension*, and Copilot loads extensions only in
  experimental mode: start it with `copilot --experimental`, or, per Copilot's help, run `/settings experimental on` once (only `--experimental` was checked). Everything the plugin uses (joining the
  session, its tools, `session.send` to wake it, the session's events and
  `session.rpc.mcp.listConfigured`) is part of Copilot's extension API, which
  Copilot marks experimental: it may change in any release. Checked in
  Copilot CLI 1.0.115 and in VS Code 1.147.0's Copilot harness.
- Copilot runs the extension with its own Node. To change a bundled copy’s
  Events setting from a shell, you need Node 22.13 or newer with SQLite.
  A local server may also need its own Node.

The first session asks once whether the extension may have elevated
permissions ("skip tool permission prompts, register hooks"). It uses them for
two things: its four tools that only read (`list_event_types`, `list_watches`,
`get_event`, `recent_events`) run without Copilot's prompt, and its
instructions reach the model at the session's start. `watch_event` and
`unwatch_event` always go through Copilot's prompt, and then the plugin asks
you about each watch itself, in a Copilot dialog: Copilot's prompt can approve
a call without you, in assisted mode or with everything allowed, and a watch
lets a server start turns. `MCP_EVENTS_ASK_BY_DEFAULT=0` turns that question
off.

For one run without installing:
`copilot --experimental --plugin-dir ./AgentPolyfill/polyfills/events/copilot/plugin`.

### Uninstall

Stop the watches you want ended on their servers first (ask Copilot to
unwatch them, or `unwatch_event`): a webhook watch has a subscription on its
server, which otherwise lasts until the server expires it. Then:

```bash
copilot plugin uninstall mcp-events@agent-polyfill
```

What stays behind (seen with Copilot 1.0.115):

- **The plugin's data,** in `~/.copilot/mcp-events/` (or under
  `COPILOT_HOME`): the log, each session's watches (`threads/`) and its stored
  events and wake count (`sessions/`). Delete the folder to remove it.
- **The relay's settings,** `~/.mcp-events/relay.json`, if you set up the
  relay. The other forms of mcp-events share it.
- **Copilot's own records:** `enabledPlugins` in `~/.copilot/settings.json`
  keeps `"mcp-events@agent-polyfill": false`, Copilot leaves an empty
  `~/.copilot/plugin-data/agent-polyfill/mcp-events/`, and the marketplace
  stays until `copilot plugin marketplace remove agent-polyfill`.
- **The clone,** if you installed from one.

## Try it

A demo server with events is hosted for anyone to try, with no sign-in. Add it
to Copilot:

```bash
copilot mcp add --transport=http feeds https://event-feeds.idosalomon.workers.dev/mcp
```

Start `copilot --experimental` in a folder and ask:

> Give me a demo button and tell me what I type when I press it.

Copilot makes a private button page with the server's `new_demo_button` tool,
gives you its link, and watches it. Open the link, type a message and press
the button. A few seconds later the idle session starts a turn by itself,
reads the event, and tells you what you typed.

To stop: "Stop watching the demo button."

## How it works

### From install to the first event

1. **Install** (above). Neither command asks anything.
2. **Experimental mode.** Without it Copilot doesn't load extensions, and the
   plugin does nothing.
3. **The first session after the install,** Copilot asks once whether the
   extension may have elevated permissions: "skip tool permission prompts,
   register hooks". The plugin needs both: the four tools that only read run
   without a prompt (below), and a hook gives the session its instructions
   when it starts. Choose **Yes**, or **Yes, and always allow** for that
   folder. **No** keeps the extension from loading, and nothing else happens.
4. **An MCP server with events in your Copilot configuration.** That is a
   server in your personal configuration, a trusted project, or an enabled plugin. A server you sign in to through Copilot (`/mcp auth`, OAuth) doesn't
   work ([Servers that need sign-in](#servers-that-need-sign-in)).
5. **Ask for a watch**, in plain words. Copilot asks before `watch_event` and
   `unwatch_event` run, as for any tool that changes something ("Run
   extension tool watch_event", with **Yes**, **Yes, and approve for the rest
   of the session**, **No**). If you say no, nothing is watched.
6. **Waking.** When an event arrives, the plugin hands the session a message
   with `session.send`, Copilot's own API for an extension. An idle session
   starts a turn with it at once; a busy one when its turn ends.
7. **A server that delivers only by webhook** also needs a relay: a public
   https address that holds deliveries ([Webhook delivery](#webhook-delivery-the-relay)).
   Without one, a watch on such a server is refused, with a message that lists
   the choices. Push and poll need no relay.

### What Copilot can do with it

The plugin gives Copilot six tools. You don't call them yourself: you ask in
plain words.

| You say | Copilot uses |
|---|---|
| "What can you watch on my servers?" | `list_event_types` |
| "Tell me when a high-priority ticket comes in." | `watch_event` |
| "What are you watching?" | `list_watches` |
| "Show me that last event in full." | `get_event`, `recent_events` |
| "Stop watching tickets." | `unwatch_event` |

A watch belongs to the Copilot session that set it, and is kept on disk with
its cursor. When you resume that session (`copilot --resume`), its watches
start again by themselves, and events that came while it was closed arrive, if
the server kept them.

### How the parts fit together

```
your MCP server (SEP-3415) ──events/stream · events/poll──────────────►  extension (plugin/extensions/mcp-events/extension.mjs):
        │                                                                 │  Copilot starts it for the session in the
        └─signed webhooks──►  relay (your Cloudflare Worker) ──WebSocket─►│  foreground. The Events client, one connection
                              holds deliveries, no signing secret         │  per server, one subscription per watch;
                                                                          │  every event on disk before it is acknowledged
Copilot ── tool calls (joinSession tools) ──────────────────────────────► │
  ▲                                                                       │
  └── session.send({ source: "automation-mcp-events", mode: "enqueue" }) ─┘  wakes the session when it is idle
```

- **Which session.** Copilot starts one extension process for the session in
  the foreground and tells it the session's id. A watch belongs to that
  session.
- **Finding servers.** Copilot tells the extension which MCP servers the
  session uses, whether each is on (after folder trust, your settings and
  your organisation's policy) and where each comes from, but not how to reach
  them. So the first time a tool is called, the extension reads how from the
  source Copilot names for that server (personal, workspace or installed plugin), connects to each of those servers once, and keeps the ones
  that offer events. After a minute, the next listing can check a server without
  Events again. Repeated misses increase the delay to five minutes. If Copilot can't say which servers the session uses, the extension
  connects to none, rather than guess at trust and policy.
- **When Copilot stops using a server** during the session (`/mcp disable`,
  or it's gone after `/mcp reload`), the extension lets it go too: its watches
  stop and wait, saved, their webhook subscriptions are ended on the server,
  nothing more from it is stored, and its connection closes. A server Copilot
  takes back up is used again from the next session.
- **Watching.** A watch is one subscription. The delivery mode follows the
  SEP's guidance: webhook where a relay is set up, then push
  (`events/stream`), then poll (`events/poll`).
- **Waking Copilot.** Each event is written to disk first. Then the session is
  handed a message with `session.send`, as an *automation* turn: Copilot's SDK
  says such a turn "carries no human authority". Its first line says it's from
  the plugin, not typed by you. The rest names the server and event type,
  gives the new events' ids, and repeats the note Copilot saved with the
  watch. It carries nothing the server wrote: Copilot reads what happened with
  `get_event`.
- **Lifetime.** Copilot stops the extension (SIGTERM) when the session ends,
  is cleared (`/clear`) or is replaced, and the watches stop with it. They
  start again when the session is resumed.

### Which servers it works with

- **Servers that implement the Events extension** (SEP-3415), over stdio or
  Streamable HTTP, with push, poll or webhook delivery.
- **Servers that speak the form from before the standard**, which is what
  ChatGPT reads: they advertise events as a top-level `events` capability
  instead of the extension. The plugin uses these by default, as the other
  forms do. Strictly, the SEP says a client must not send `events/*` to a
  server that hasn't advertised the extension, so this is a step outside it.
  `MCP_EVENTS_PRE_STANDARD=off` keeps to the SEP exactly.
- **Servers that need credentials**, when the credential is in the server's
  configuration: a `headers` entry, which may name an environment variable as
  `${VAR}`, as Copilot allows ([below](#servers-that-need-credentials)).

### Servers from installed plugins

Plugin server discovery requires Copilot CLI 1.0.121 or later. The extension uses
the server name and source reported by the session, including when a plugin
overrides a personal server of the same name. The usual filters and watch
approval apply. An explicit `MCP_EVENTS_CONFIG` replaces all host sources.

Copilot supplies the enabled installation and its directory through
`session.rpc.plugins.list`. For a local marketplace, Copilot records the directory
in `extraKnownMarketplaces` and the plugin's enabled state in `enabledPlugins`
in its `settings.json`. These plugins load in place. Copied installations use
the root reported by the same session inventory. For legacy plugins the reader uses the first of `.mcp.json`,
`.github/mcp.json` and the manifest's `mcpServers` object or relative JSON file.
For Agent Plugins 1.0.0 and 1.1.0 it reads the matching root `mcp.json`.
A local server starts in the plugin directory by default. Its root variables
refer to the supplying plugin.

The reader skips disabled or missing installations, ambiguous names, version
mismatches, the extension's own plugin, and declarations outside the installation,
including symlinks that lead outside. It skips relative working directories,
private plugin settings, data-variable references, unavailable variables,
unsupported transport options, SSE and host-managed sign-in. Portable remote
declarations with variable references are skipped. Declaration files must be
strict JSON. As with personal servers, names must start with an ASCII letter
or digit, use only letters, digits or `_.:@-`, and fit in 64 characters.
A session without plugin inventory can still use personal and trusted workspace
servers. [Copilot CLI plugin reference](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-plugin-reference)

## Bundle Events in another plugin

A plugin can ship Events for its own servers. It adds two Copilot extensions:
`<plugin>-events` serves notifications and `<plugin>-events-inventory` checks
which plugins the session uses. In experimental mode Copilot can ask permission
to launch each extension unless already allowed, including after a reload.
Neither requests elevated permissions. Copilot's ordinary tool prompts still
apply. Without experimental mode neither extension loads, the person sees no
Events notice, and the plugin's own server still works. By default there is
no Events setup question. The extensions need private startup and lock directories. Locks use Node's built-in SQLite module.
On Windows, the copy uses Windows PowerShell to check directory permissions.
Checked in Copilot CLI 1.0.121 on macOS. Not checked in Copilot on Windows.

Start with [bundle-manifest.json](bundle-manifest.json). Use the owner's
`plugin.json` name for `{owner}`. Use an ASCII letter or digit first, followed by letters, digits, hyphens,
underscores or dots. Reserve
`mcp-events` for the full plugin. Choose a relative directory within the
owner for `{folder}`. The default is `lib/events`. Copy every `files[].from`
from this adapter to `{folder}/<to>`, including both licence files. Keep the
two JavaScript modules and release metadata together.

Apply `entry` relative to the owner plugin root. Substitute `{owner}` and
`{folder}` in paths and string values. Each key in `entry.json` names a JSON
file. Merge its top-level keys into that file, creating it if absent. Each
key in `entry.lines` names a UTF-8 file. Write its lines in order, with a
newline after each line. Create parent directories as needed. The entry uses
the owner's `extensions/` directory. If the owner points Copilot at another
extension directory, move its existing entries into `extensions/` before
changing that setting. Reserve the two entry names for Events. The inventory
entry reads the folder pointer beside the service entry. Neither scans the
plugin tree. Copilot includes tools on the extension's initial session join.

An optional `bundle.json` beside `bundle.mjs` controls the copy:

| Setting | Default | Effect |
| --- | --- | --- |
| `ask` | `false` | Require the person's permission for this owner's Events. |
| `combine` | `true` | Let an elected copy serve this owner's servers. |

An absent file or field uses its default. Use JSON booleans. A malformed,
unreadable, linked or oversized file, a value other than a JSON object, or a
nonboolean flag requires consent and separate service. The limit is 16,384
bytes.

With `ask` on, the terminal asks “Turn on Events for weather? weather's servers
can then notify Copilot (for example when a job finishes), and Copilot starts
a turn in this session when they do.” **Not now** comes first. Closing the
dialog also saves off. **Turn on** saves on and reloads plugins. Each answer
shows the full shell command to reverse it. If the terminal cannot show the
dialog, it saves off. An unattended session leaves the first interactive
question pending. Copilot reports an unavailable question once per plugin
installation and gives the command to turn Events on. In an unattended
session the notice appears after the first user message.

The six files in the copy include a [README for the person who installed it](bundle/README.md).
With the default bundle folder, these are its locations under your home directory:

- Copied marketplace install: `$HOME/.copilot/installed-plugins/<marketplace>/<plugin>/lib/events/`.
- Direct install: `$HOME/.copilot/installed-plugins/_direct/<plugin>-<source hash prefix>/lib/events/`
  (for example, `weather-ceb6aa8d` is a direct-install directory).
- A local directory marketplace loads in place: `<absolute plugin root>/lib/events/`.
  Copilot prints the root when installing it. A plugin author can choose another
  bundle folder. The command in the terminal notice uses the actual folder.

`COPILOT_HOME` replaces `$HOME/.copilot` if set. From the copy's folder run
`node choice.mjs off`, `node choice.mjs on`, or `node choice.mjs reset` to
restore its default. These commands work with either value of `ask`, even
before the first question. A saved off excludes this plugin from both separate
and combined service. Restart each open Copilot session. For example, from
any folder, for a plugin `weather` installed from a copied marketplace named
`acme`:

```sh
node "$HOME/.copilot/installed-plugins/acme/weather/lib/events/choice.mjs" off
```

The command needs Copilot CLI on PATH and [Node 22.13 or newer with SQLite](https://nodejs.org/download/release/v22.13.0/docs/api/sqlite.html).
It asks Copilot which plugins are installed. Any copy's command can also take
a plugin name before the answer. For same-named installs it prefers the copy
containing the command. If the name is still ambiguous it lists commands with
the source filled in (`marketplace:<name>`, `direct:<id>` or `path:<dir>`).
Selection among same-named installations is unconfirmed in a live session.
For a session-only directory mount, run the command while Copilot has it open.

The serving copy registers six tools in total, such as `weather_events_watch_event`
and `weather_events_get_event`. Long names and names with uppercase letters,
dots or underscores use a digest in the tool prefix to fit Copilot's name
limit. Tool descriptions and the catalog name the declaring plugins.
`list_event_types`, `list_watches` and `recent_events` can span owners.
`watch_event` uses the server's declaring plugin. When several owners share
a copy, pass `plugin` with an event or watch ID. For example,
`{"plugin":"weather","id":"e1"}` reads the event from weather's store.
All tools go through Copilot's ordinary tool
permission rules. A watch also goes through the full plugin's watch dialog
and delivery checks. Wakes start a turn in the same session. The wake and
tool result name the declaring owner. An enabled full `mcp-events` plugin or
`MCP_EVENTS_OFF=1` leaves the bundled entries inactive.

Copilot uses `events-start` to pass the installed plugin list to the copy. On macOS and Linux,
the copy sets this directory to `0700` if you own it and other users can only read or
traverse it. On macOS it must also have no access control list. If it cannot verify the
directory, the copy stays off and gives the reason in the session and on stderr. Running
`node choice.mjs on` in the installed copy also shows the directory problem.

Among participating owners the highest Events version serves, with ascending
owner name breaking ties. A copy excluded from combining serves only itself.
Copies do not combine on native Windows or when the shared claims directory
is unavailable or lacks private permissions. Each copy serves only its own
plugin's servers. An incomplete inventory or late startup can also split service.
Each owner has an exclusive lock for that session. A reload repeats the election.
Watches, cursors and event IDs stay with the declaring owner when the serving
copy changes. Personal, workspace and nonbundling plugin servers are outside
the bundle's scope. The server restrictions above also apply to bundles.
The full plugin uses its own state when it takes over.

Direct webhook receivers need a distinct forwarded port for each declaring
owner that uses one. For `weather-kit`, set `WEATHER_KIT_EVENTS_PUBLIC_URL`
and `WEATHER_KIT_EVENTS_RECEIVER_PORT`. These take precedence over the
ordinary receiver settings for that owner. Relay delivery uses a separate
mailbox per server and requires no local forwarded port.

A plugin can name a relay its publisher runs. Only that plugin's servers use it,
and only for event types they deliver by webhook alone. Your own relay or
forwarder, or the public relay you select with `MCP_EVENTS_RELAY=public`, takes
precedence. `MCP_EVENTS_RELAY=off` turns off the plugin's relay. Whoever runs
it can read the event payloads it carries.

### Servers that need credentials

The extension expands variables in a server's URL, headers, command,
arguments, environment and folder the way Copilot 1.0.115 does:
`$VAR`, `${VAR}`, and `${VAR:-default}`; an unset `$VAR` stays as written.
Whatever a variable or a default put in is taken out of the log and of every
tool result, wherever it landed (values shorter than eight characters
excepted, which would scrub ordinary words too). A default that holds another
variable (`${A:-${B}}`) isn't supported: that server is left out, with the
reason. But Copilot strips sensitive variables
(`GITHUB_TOKEN`, for one) from every extension it starts, so a server whose
header names one of those is left out, with the reason. Put such a token in
the header itself, or in a variable Copilot doesn't strip.

### Servers that need sign-in

It doesn't work with a server you sign in to through Copilot (`/mcp auth`,
OAuth). Copilot keeps that sign-in to itself, and gives an extension no way to
send `events/*` over its own connection. The plugin never reads Copilot's
stored credentials (the keychain, `~/.copilot/mcp-oauth-config/`).
`list_event_types` lists such a server under `unavailable`, with the reason.

### Webhook delivery: the relay

Push and poll need no setup. A server that delivers only by webhook needs a
public https address, which Copilot on your machine doesn't have. A relay is
that address. It keeps each delivery until the plugin collects it: at once
while the session is open, and when it is next resumed otherwise.

The relay is the same small Cloudflare Worker the Claude Code and Codex forms
use, and one relay serves all three. See the Codex form's
[Webhook delivery](../codex/README.md#webhook-delivery-the-relay) for your own
relay (recommended), the opt-in public relay (`MCP_EVENTS_RELAY=public`), and
a forwarder of your own (`MCP_EVENTS_PUBLIC_URL`). The plugin reads
`~/.mcp-events/relay.json`, which the relay's setup writes.

### Where it runs

| | Tools | An event wakes the session |
|---|---|---|
| The Copilot CLI TUI (`copilot --experimental`) | Yes | Yes (checked in Copilot CLI 1.0.115) |
| `copilot -p` | Yes (your own and plugin extensions load in prompt mode) | No: the session, and the extension with it, end with the prompt |
| `copilot --acp` (an editor driving Copilot over ACP) | No: Copilot 1.0.115 doesn't load extensions in ACP sessions | No |
| VS Code's Copilot harness | Yes (checked in VS Code 1.147.0) | Yes: the plugin's message shows in the chat, then the turn ([below](#vs-code)) |
| The GitHub Copilot app, other SDK hosts | Only where the host turns extensions on | Not tested |

Checked in Copilot CLI 1.0.115 and in VS Code 1.147.0's Copilot harness, on
macOS. The tests also run on Linux in CI. Not checked on Windows.

### VS Code

VS Code's Copilot harness runs the same runtime as Copilot CLI, and this
plugin works there. Checked in VS Code 1.147.0:

- **It loads the plugin from `~/.copilot`,** as Copilot CLI installed it, when
  `chat.canvases.enabled` is on (the default). The setting is named after
  canvases, but it turns on the runtime's whole extension system.
- **It asks once per chat** whether the extension may load with "skip tool
  permission prompts, register hooks", when you send the chat's first
  message. **Allow Once** is enough.
- **A wake shows.** When an event arrives, the plugin's message appears in
  the chat ("Sent by the mcp-events plugin, not typed by the user", which
  watch, how many events, their ids), and then the turn it starts: the model
  reads the event with `get_event` and answers. VS Code shows a turn an
  extension starts only when it carries a `clientTurnId`, so every wake
  carries one. Without it, VS Code runs the turn and shows none of it.
- **A chat you open and close without a message** starts the extension, which
  then stops. VS Code prepares a session for each new chat ahead of time, and
  the extension's join waits for the first message. If the chat is closed
  first, the join is refused, and the log says "Copilot did not let this
  extension join the session".
- **The plugin's own question before a watch wasn't checked there.** VS
  Code's harness shows an extension's dialog during a turn (from its source),
  which is when a watch is asked about.
- **It needs a GitHub Copilot sign-in.** VS Code's harness has no offline
  mode (from its source).
- **A form from an extension** is shown during a turn and declined while the
  session is idle (from VS Code's source). This plugin asks nothing through
  forms.

### If something doesn't work

- Check experimental mode is on (start Copilot with `--experimental`; Copilot's help also names `/settings experimental on`), and that
  `/extensions manage` lists `mcp-events` as running.
- Ask Copilot "what can you watch?" If a server you expected is missing, it's
  listed under `unavailable`, with the reason.
- `list_watches` says when waking the session last failed, and why.
- The log is `~/.copilot/mcp-events/mcp-events.log`. Tokens are removed from it.

For bugs and questions, [open an issue](https://github.com/idosal/AgentPolyfill/issues)
that names `mcp-events` for Copilot, with your Copilot version, your operating
system and the relevant lines of the log. For a security problem, see
[`SECURITY.md`](SECURITY.md) instead.

### What differs between the forms

All three share the same Events client ([`../core`](../core)). This form also
shares the Codex form's session code (`../codex/src/threads.ts`): the watches,
the hand-over and the wake limits are the same code.

| | Claude Code | Codex | Copilot |
|---|---|---|---|
| What runs | A mod inside Claude Code, and a helper process | A helper Codex starts as an MCP server for each session | An extension Copilot starts for the session in the foreground |
| Needs | Claude Code 2.1.326+; Node 20+ or Bun | Codex 0.170+; Node 20+ | Copilot CLI 1.0.115+ in experimental mode; Node 22.13+ for the bundled settings command |
| Who a watch belongs to | The project folder | The Codex session (`_meta.threadId`) | The Copilot session the extension joined |
| Asking before a tool runs | The first time Claude uses each tool | `watch_event`, `unwatch_event` go through Codex's approval | The same two through Copilot's tool prompt, and a watch then asks in the plugin's own dialog; once, the elevated-permissions question |
| How a wake arrives | `$.prompt.submit` | `codex queue --thread <id> … --resume`, an input message | `session.send`, an automation turn |
| After 30 wakes in an hour | Not woken again until you send a message | Not again for an hour, or until your own turn calls a plugin tool | Not again until you send a message (Copilot marks the plugin's own messages, so yours are told apart) |
| Servers it reads | Claude Code's scopes, and only servers it uses | `config.toml` | The servers Copilot says it uses, read from personal configuration, trusted workspace files and enabled plugins |
| Servers it can't reach | `/mcp` OAuth, claude.ai connectors | `codex mcp login`, OAuth; tokens in variables it isn't given | `/mcp auth`, OAuth; servers from `--additional-mcp-config`; tokens in variables Copilot strips |
| A session you come back to | Picks up when Claude Code starts in the project | Starts at the first call of a plugin tool | Starts when the session is resumed |
| One prompt, then exit | `claude -p`: tools, no wake | `codex exec`: tools, no wake | `copilot -p`: tools, no wake |
| Where state is kept | The plugin's data folder | `$CODEX_HOME/mcp-events` | `$COPILOT_HOME/mcp-events` |

## Settings

Settings are environment variables, in the environment Copilot starts in. You
don't need any of them to start.

| Variable | What it does |
|---|---|
| `MCP_EVENTS_OFF=1` | Installed, and doing nothing (no tools, no hooks). |
| `MCP_EVENTS_ASK_BY_DEFAULT=0` | No question of the plugin's own before a watch; Copilot's permission rules alone decide. On by default. |
| `MCP_EVENTS_PRE_STANDARD` | `off` refuses servers that advertise events only in the form from before the standard. A comma-separated list of server names allows that form for those servers only. |
| `MCP_EVENTS_SERVERS` / `MCP_EVENTS_SKIP` | Only these server names, or never these. |
| `MCP_EVENTS_CONFIG` | A servers file of your own (`{"mcpServers": …}`) instead of Copilot's. |
| `MCP_EVENTS_BATCH_MS` | How long the plugin waits after an event before waking, so a burst is one message. Default 1000. |
| `MCP_EVENTS_WAKE_GAP_S` | The least time between two wakes one watch starts, in seconds. Default 60; 0 for none. |
| `MCP_EVENTS_WAKES_PER_HOUR` | How many times events may wake a session in an hour. Default 30; 0 for no limit. |
| `MCP_EVENTS_WAKE_VALUES=1` | Put a few short payload fields into the wake message. Off by default, because it puts text a server wrote into the conversation. |
| `MCP_EVENTS_MIN_POLL_MS` | The least time between two polls of one watch. Default 1000. |
| `MCP_EVENTS_RELAY=public`, `MCP_EVENTS_RELAY_URL`, `MCP_EVENTS_RELAY_ACCESS_KEY`, `MCP_EVENTS_RELAY_FILE` | The relay ([Webhook delivery](#webhook-delivery-the-relay)). |
| `MCP_EVENTS_PUBLIC_URL`, `MCP_EVENTS_RECEIVER_PORT` | A forwarder of your own to the local receiver. |
| `MCP_EVENTS_STATE` | Where watches and events are kept. Default `$COPILOT_HOME/mcp-events`. |

### When Copilot supports Events itself

This plugin is a stopgap. Once Copilot handles Events itself, uninstall it
(`copilot plugin uninstall mcp-events@agent-polyfill`), turn it off in
`/extensions manage`, or set `MCP_EVENTS_OFF=1`. Running both would show each
event twice. The plugin can't stand down by itself: Copilot gives an extension
no way to see what its own MCP client declares to a server. Copilot 1.0.115
declares `io.modelcontextprotocol/skills` and `io.modelcontextprotocol/tasks`,
and nothing for Events.

## Limits

The changes a host would need are in
[What hosts would need to change](../../../docs/host-changes.md).

- **Experimental mode only.** Copilot loads extensions only in experimental
  mode, and marks the extension API experimental: it may change in any
  release. The change in Copilot: extensions out of experimental, or an MCP
  method an MCP server could use to start a turn (below).
- **No interactive OAuth** ([Servers that need sign-in](#servers-that-need-sign-in)).
  Copilot's extension API can call a server's *tools* and read its
  *resources* over Copilot's own, signed-in connection
  (`session.rpc.mcp.callTool`, `resources.read`), but not send any other
  method. The change in Copilot: a `session.rpc.mcp.request({ serverName,
  method, params })` that passes any MCP request through, with the admission
  and permission checks `callTool` already has.
- **A second connection.** Because of that, the extension opens its own
  connection to each server that offers events, so a local (stdio) server
  runs twice. The same change removes it.
- **It can't see what a server advertised.** `session.rpc.mcp.list` gives a
  server's status and instructions, not its capabilities, so the extension
  connects once to find out. The change in Copilot: the server's
  `capabilities` (with `extensions`) and `serverInfo` in `session.mcp.list`.
- **No push over Copilot's connection.** Copilot passes an extension only the
  `list_changed` notifications. The change in Copilot: a
  `session.on("mcp.notification")` for a server's other notifications.
- **A server switched back on mid-session** is used again only from the next
  session: the extension lets a server go when Copilot stops using it, but
  doesn't connect anew while a session runs.
- **Some servers aren't read:** ones given for one run
  (`--additional-mcp-config`), the built-in GitHub server, and ones whose
  token is in a variable Copilot strips from extensions. Each is listed under
  `unavailable` with the reason. The connection change above would remove all
  of these.
- **It needs an open session.** Nothing starts Copilot when an event arrives
  and no session is open. When you resume it, its watches pick up from their
  cursors.
- **One session at a time per process.** Copilot starts one extension process
  for the session in the foreground. A session you leave by `/clear` or by
  switching sessions stops its watches until it is resumed.
- **In VS Code, a wake looks like a message in the chat** ([VS Code](#vs-code)):
  only its first line says the plugin sent it. The change in VS Code: mark an
  extension's automation turns as such.
- **Events wake a session only so often.** A watch can start a wake at most
  once a minute. A session is woken at most 30 times in an hour. Then it's
  told once that events are waiting, and isn't woken again until you send a
  message. Nothing is dropped: `recent_events` lists what waited.
- **An event type whose name isn't a plain name** (letters, digits and
  `._:/-`, as `ticket.created`) is named in the wake only as "an event type
  whose name is not a plain name": the name is the server's text, and the wake
  starts a turn. `list_watches` gives it, as a tool result.
- **After a crash, or a `session.send` that Copilot never answers, an event
  can be announced twice, or not at all.** Stored events are handed over at
  most once: if the plugin stops while `session.send` runs, or Copilot doesn't
  answer within a minute, they count as announced, and may not have been. With
  the same session open in two terminals, the second takes over if the first
  ends while handing over, and may hand those events over again. Either way
  they're stored, and `recent_events` lists them.
- **Sizes.** One event is at most 256 KiB, one answer from a remote server
  4 MiB, and one session's stored events 64 MiB.

### Skills and Apps in Copilot

Copilot
has both, and a polyfill would be a second client beside Copilot's own.

- **Skills over MCP (SEP-2640).**
  - *Copilot CLI 1.0.115* declares `io.modelcontextprotocol/skills` to every
    server it connects, in its `initialize`. Not checked: a served skill
    listed or loaded in Copilot. Its settings
    (`copilot help config`) have no switch for that as a whole; a skill can
    be turned off by name with `copilot skill disable <name>` (`disabledSkills`).
  - *VS Code 1.147.0's Copilot harness* follows
    `chat.agentHost.mcpSkills.enabled`, on by default (from VS Code's
    source). With it off, the harness lists no skills from MCP servers, and
    nothing from this repository takes its place: the Skills polyfill has no
    Copilot form.
- **MCP Apps.**
  - *VS Code 1.147.0's Copilot harness* turns MCP Apps on for every session
    (`enableMcpApps: true` when it creates one), with no setting to turn it
    off (from VS Code's source). VS Code's own chat, outside the harness, has
    `chat.mcp.apps.enabled`.
  - *Copilot CLI's terminal* draws no app and doesn't declare
    `io.modelcontextprotocol/ui` (seen in 1.0.115). There, an MCP App's tools are
    tools like any other, and nothing is drawn. The Claude Code Apps polyfill
    draws apps in a terminal with Claude Code's own UI hooks, which Copilot's
    extensions don't have.
- Copilot also loads Claude Code plugins, but a Claude Code *mod* (this
  repository's Claude Code forms) runs nothing there: its hooks are Claude
  Code modules.

## Security

An event is data from a server you configured. What the server sent reaches
Copilot only as a tool result, when Copilot reads it with `get_event` or
`recent_events`. The message that wakes the session carries nothing the server
wrote: only which watch has new events, how many, and their ids. It goes in as
an automation turn, which Copilot gives no human authority.

Receiving an event gives Copilot no permission it didn't already have. Keep in
mind that an event arrives without anyone asking. So in a session that allows
tools without asking (`--allow-all-tools`, `--yolo`), a server you watch can
set work in motion, as often as the [wake limit](#limits) allows.

A watch belongs to the Copilot session that set it, and another session sees
none of its watches or events. Starting and stopping a watch go through
Copilot's tool prompt, and a watch also asks you in the plugin's own dialog,
even where Copilot would allow the call by itself. The plugin never reads Copilot's stored credentials,
and it leaves alone servers that sign in through Copilot. Details, what is
stored, and how to report a vulnerability are in [`SECURITY.md`](SECURITY.md).

## Spec and conformance

mcp-events implements
[SEP-3415](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/seps/3415-events-extension.md),
the Final text as of 24 November 2026. One step outside it is on by default:
servers that advertise events in the form from before the standard
([Which servers it works with](#which-servers-it-works-with)).
`MCP_EVENTS_PRE_STANDARD=off` makes it follow the SEP exactly.

### Proof

- [`docs/conformance.md`](docs/conformance.md): which of the SEP's client rules
  this form's tests check end to end. The clause-by-clause table is the Claude
  Code form's [`docs/conformance.md`](../claude-code/docs/conformance.md), since
  all forms run the same client. The upstream conformance suite's Events
  client scenarios (its open pull request #541) pass 17 of 17, end to end
  through the bundled extension (`npm run conformance`).
- Interop, against servers others wrote: hookbench's reference server, 7 of
  7; this repository's event-feeds, 3 of 3 (`test/interop/run.ts`).
- **The wake model.** The hand-over and the wake limits are the Codex form's
  code, which is model-checked with TLC
  ([`../claude-code/model/README.md`](../claude-code/model/README.md#wakecodexqnt-how-often-events-wake-a-codex-session)).
  Two things differ here, and the model doesn't cover them: what counts as you
  writing (a `user.message` with no automation source, which is simpler and
  sooner than Codex's turn metadata), and the wake (`session.send`, whose
  "no answer" counts as handed over, as a `codex queue` timeout does).

## Development

From this folder (`polyfills/events/copilot` in the repository):

```bash
(cd ../core && npm ci)    # the shared Events client
npm ci
npm test                  # Node 22.18 or newer runs the TypeScript tests
npm run typecheck
node test/real-bundles.mjs --terminal  # installed 1.0.121 runtime, Node and Python 3
npm run build             # rebuild the standalone and portable entries
node ../../../tools/bundle-notices.mjs . --plugin plugin --entry src/extension.ts --bundle extensions/mcp-events/extension.mjs
```

- [`plugin/`](plugin/) is what gets installed, all of it: the manifest
  (`plugin.json`, which names `extensions/`), the bundled extension and the
  licences of what it bundles.
- `src/` is what is specific to Copilot: joining the session and the tools
  (`main.ts`, `extension.ts`), which servers to read (`copilot-config.ts`),
  waking and who counts as you (`waker.ts`) and what it says (`words.ts`). The
  rest is [`../core`](../core) and the Codex form's `threads.ts`.
- `test/` runs the extension as Copilot does, with a stand-in for
  `@github/copilot-sdk/extension` (`test/fake-sdk/`) that the tests drive,
  against the Claude Code form's fixture events server (written from the SEP,
  sharing no code with the client). `test/interop/run.ts` runs the interop, and
  `test/conformance-driver.ts` the upstream suite. CI:
  [`copilot-events-test.yml`](../../../.github/workflows/copilot-events-test.yml).
- To release, change the version in `plugin/plugin.json`, `package.json`,
  `src/version.ts` and `.github/plugin/marketplace.json`, rebuild, and merge to
  `main`.

## Licence

Part of [AgentPolyfill](../../../README.md): MCP extensions for hosts that
haven't shipped them yet.

Apache-2.0. See [`LICENSE`](../../../LICENSE). The bundled extension includes
npm packages under their own licences:
[`plugin/THIRD_PARTY_LICENSES.txt`](plugin/THIRD_PARTY_LICENSES.txt).
