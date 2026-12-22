# mcp-events for Codex

Codex can watch events on your MCP servers ("tell me when a deploy fails")
and act when one fires, even while the session sits idle with nobody typing.

<a href="https://agentpolyfill.com/media/events.mp4">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="../../../site/public/media/events.jpg">
    <img src="https://raw.githubusercontent.com/idosal/AgentPolyfill/media/docs/media/demos/events.gif" alt="An idle Claude Code session wakes when a Cloudflare Worker throws a JSON parsing error.">
  </picture>
</a>

[Watch a Worker error wake Claude Code (15 s)](https://agentpolyfill.com/media/events.mp4)

Also available for Claude Code, Pi and OpenCode: [mcp-events for Claude Code](../claude-code/README.md), [mcp-events for Pi](../pi/README.md), [mcp-events for OpenCode](../opencode/README.md).

This plugin implements the client side of the MCP Events extension,
[SEP-3415](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/seps/3415-events-extension.md)
(the Final text, as of 24 November 2026), which Codex doesn't support for your
own servers yet. Details are in [Spec and conformance](#spec-and-conformance).

## Install

```bash
codex plugin marketplace add idosal/AgentPolyfill --sparse .agents/plugins --sparse polyfills && codex plugin add mcp-events@agent-polyfill
```

The first command adds the [AgentPolyfill](../../../README.md) marketplace,
and the second installs the plugin. The install is one small folder,
[`plugin/`](plugin/), of about 0.6 MB. Nothing else is downloaded.

You need:

- **Codex 0.170 or newer**, and 0.172 or newer for an event to wake your
  session ([Where it runs](#where-it-runs)).
- **Node 20 or newer** on the PATH Codex runs with. Webhook delivery through a
  relay needs Node 22 or newer.

To remove it, run `codex plugin remove mcp-events@agent-polyfill`.

## Bundle Events in another plugin

On Codex 0.172.0, a plugin can ship Events for its local stdio and Streamable HTTP servers.
One copy can serve several publishers through one set of tools. Each publisher
has at most one serving copy per thread. Starting a watch uses Codex's normal approval. The bundle adds no skill or slash command.

Copy these five files into one directory anywhere inside the owner plugin.
Keep the destination filenames shown here. [bundle-manifest.json](bundle-manifest.json) lists the same paths relative to this adapter.

| Source in this repository | Destination in the owner plugin |
|---|---|
| `polyfills/events/codex/plugin/dist/helper.js` | `lib/events/helper.js` |
| `polyfills/events/codex/plugin/dist/package.json` | `lib/events/package.json` |
| `polyfills/events/codex/plugin/THIRD_PARTY_LICENSES.txt` | `lib/events/THIRD_PARTY_LICENSES.txt` |
| `polyfills/events/codex/LICENSE` | `lib/events/LICENSE` |
| `polyfills/events/codex/bundle/README.md` | `lib/events/README.md` |

For a plugin named `alpha-kit`, add this entry to the `mcpServers` object in
its existing MCP JSON file. Keep the other entries. Use the exact plugin name
from `.codex-plugin/plugin.json` followed by `-events`. Use lowercase
letters, digits and single hyphens in the plugin name. Reserve `mcp` and
`mcp-events` for the full integration. Owner names and MCP server keys must
be distinct across active copies. If you move the
folder, update the first argument. Codex resolves it from the plugin root.

```json
{
  "alpha-kit-events": {
    "command": "node",
    "args": ["./lib/events/helper.js", "--bundled"],
    "cwd": ".",
    "env_vars": [
      "CODEX_HOME", "MCP_EVENTS_OFF", "MCP_EVENTS_STATE",
      "MCP_EVENTS_SERVERS", "MCP_EVENTS_SKIP", "MCP_EVENTS_PRE_STANDARD",
      "MCP_EVENTS_CODEX_BIN", "MCP_EVENTS_CODEX_REMOTE", "MCP_EVENTS_BATCH_MS",
      "MCP_EVENTS_WAKE_GAP_S", "MCP_EVENTS_WAKES_PER_HOUR", "MCP_EVENTS_WAKE_VALUES",
      "MCP_EVENTS_MIN_POLL_MS", "MCP_EVENTS_CONNECT_TIMEOUT_MS", "MCP_EVENTS_RELAY",
      "MCP_EVENTS_RELAY_URL", "MCP_EVENTS_RELAY_ACCESS_KEY", "MCP_EVENTS_RELAY_FILE",
      "MCP_EVENTS_PUBLIC_URL", "MCP_EVENTS_RECEIVER_PORT",
      "ALPHA_KIT_EVENTS_PUBLIC_URL", "ALPHA_KIT_EVENTS_RECEIVER_PORT"
    ],
    "startup_timeout_sec": 30,
    "tool_timeout_sec": 600
  }
}
```

The helper uses its installed location to select bundled mode even when the
launcher omits `--bundled`. A copy with an unverified owner stays inactive.
The full helper runs from the `mcp-events` plugin or a standalone installation.

Codex identifies itself as `codex-mcp-client` in MCP initialization and supplies
the thread ID on tool calls. Other clients can connect and ping the helper.
They receive an empty tool list and the helper starts no Events runtime.

Put optional settings in `bundle.json` beside `helper.js`. With no file or
with `{}`, Events starts without asking unless you have turned it off for this plugin.
It can combine with other copies.
In a JSON object, `ask` defaults to false and `combine` defaults to true.
Both fields require booleans when present. An unreadable file, invalid JSON,
a non-object, a nonboolean field value or a file over 16 KiB requires the
question and keeps this owner separate. Use `{ "ask": true }` to ask.

A publisher can name a relay they run with the setup command's `--relay`, which
writes `"relays": ["https://relay.example.com"]` into that copy's `bundle.json`. It
carries events only from that plugin's servers, and only for event types they deliver
by webhook alone. Your own relay or forwarder, or the public relay you select with
`MCP_EVENTS_RELAY=public`, takes precedence. `MCP_EVENTS_RELAY=off` turns the plugin's
relay off. Whoever runs it can read the payloads it carries.

When a plugin asks first and you have no saved answer, Codex lists the Events tools.
The first call in a turn you start in the TUI or composer requests a Codex form.
It asks whether to turn on Events for the named plugin and gives the commands
to change your answer.
The choices are **Not now** and **Turn on**, in that order. **Turn on**
continues the original call. **Not now** or dismissing the form keeps Events
off and hides its tools in later sessions. Both answers give the command
to reverse your choice, with the full path to the installed helper. A copy that
starts without asking gives its off command on first use. How the TUI and composer
display these commands is not confirmed in a live session.
Codex still applies its usual approval to a watch.

The answer belongs to the plugin name and marketplace in your Codex home.
The default folder is `~/.codex/plugins/cache/<marketplace>/<plugin>/<version>/lib/events/`.
If `CODEX_HOME` is set, it replaces `~/.codex`. A plugin can choose another
bundle folder in place of `lib/events`.

To turn Events off for one plugin, run this command on macOS or Linux
from any directory with the same Codex home. Use `--choice on` to turn it on again.

```sh
node "${CODEX_HOME:-$HOME/.codex}/plugins/cache/<marketplace>/<plugin>/<version>/lib/events/helper.js" --choice off
```

Fill in the marketplace, plugin name and installed version from
`codex plugin list --json`. The plugin must be enabled, the full Events
plugin disabled and Events enabled globally (`MCP_EVENTS_OFF` unset or `0`).
Start a new Codex session to use the setting. To restore the author's default,
use `--choice reset`. The older `--reset-choice` command also clears the answer.

An unattended turn, including `codex exec`, cannot answer. If Codex lacks
form support, hides the form, or the 30-second wait expires, Events stays
off and saves no answer. A later interactive session can ask again.
If the helper exits with a form open, its question marker expires after
60 seconds even if another process has taken its PID.

The owner manifest can name the MCP JSON file with a relative `mcpServers`
path. The default is `.mcp.json`. The bundle checks its installed path,
owner manifest and Codex's enabled server inventory. Each stdio upstream needs an
explicit `cwd` inside the owner plugin, usually `"."`. Without it the server
is omitted from the Events list without a message. Its command,
arguments, working directory and environment must match the inventory.
A name in the person's own configuration is reserved, even when disabled.
`MCP_EVENTS_SERVERS` and `MCP_EVENTS_SKIP` can narrow the list.
`MCP_EVENTS_CONFIG` cannot redirect a bundle.

For Streamable HTTP, declare `url` in the plugin's MCP file. Optional
`http_headers`, `env_http_headers` and `bearer_token_env_var` must match
Codex's effective transport. If an HTTP server uses
`"env_http_headers": { "X-Key": "TEAM_KEY" }`, also add `"TEAM_KEY"` to
`env_vars` on the `<plugin>-events` launcher in this same MCP JSON file,
and set the variable in the environment that starts Codex. This also applies
to `bearer_token_env_var`. When a variable is missing or empty,
`list_event_types` lists the server under `unavailable` and names the variable.
A plugin server is skipped if it names `CODEX_HOME`,
an `MCP_EVENTS_` setting or an owner’s `_EVENTS_PUBLIC_URL` or
`_EVENTS_RECEIVER_PORT` setting as an HTTP credential. A combined copy can use a peer launcher's
literal variables and variables forwarded to both launchers. A personal
entry for the same URL takes precedence, even under another name.
Missing variables, ambiguous HTTP names, header commands, remote
environments and servers restricted to host-managed authentication are skipped. Plugin inventory comes from the
local CLI. Session-only configuration overrides and remote inventories are
outside its view. Neither helper uses Codex's stored credentials.

By default, enabled owners share one copy. At startup each helper reads
Codex's plugin and server lists. For each enabled launcher named
`<owner>-events`, it follows the declared helper path and reads the adjacent
`package.json`. The build supplies its fixed name, `mcp-events-codex`, and
the polyfill version. The highest semantic version has first choice. Equal
versions use the first owner name in ASCII order. Discovery does not search
directories or load another plugin's helper.

The preferred copy attempts a claim for each verified owner together. Each
other copy gives the preferred copy up to 250 ms to claim its owner. If the
owner is still free, that copy claims it and serves its own servers. A live
claim stays with its holder. A late preferred copy serves the remaining
owners. A copy without the claim makes no Events requests for that owner.
If one owner's worker exits, its unfinished calls fail. A later call can
restart that worker. The helper starts at most one worker per owner per second.

The claims live in the private `events-claims/` directory in `CODEX_HOME`.
Each key contains the Codex thread UUID and a SHA-256 digest of the declaring
`<owner>@<marketplace>`. Its record names the claiming plugin and helper PID.
All copies must use the same local Codex home and support claims (0.4.0 or
later). `MCP_EVENTS_STATE` only moves service data. Different threads can
claim the same owner concurrently. Closing a thread's stdio helper releases
its claims after shutdown. Launchers also sweep dead claims at startup. A contender checks a stale
claim again before taking it.

Codex 0.172.0 supplies the thread ID on a tool call. The first call can
therefore settle ownership even with hooks turned off. Discovery can show a
fallback namespace. Calling it after another copy holds the claim names the
serving namespace. The fallback wait runs outside MCP initialization.

The installer adds a SessionStart hook for the default Codex hook layout.
For a custom layout, merge this entry using your own server name. The hook
requires the person's normal Codex hook trust. It settles claims, then
reconnects only previously enabled watches saved in this thread. It never
answers the Events permission question.

```json
{
  "hooks": {
    "SessionStart": [{
      "hooks": [{
        "type": "mcp_tool",
        "server": "alpha-kit-events",
        "tool": "events_session_start",
        "input": {}
      }]
    }]
  }
}
```

With `features.mcp_tool_list_changed = true`, Codex can refresh the catalog
and hide a claimed fallback. Its first model request may already contain the
startup catalog. Catalog refresh is off by default in 0.172.0. Exclusivity
works with either setting.

Use `{ "combine": false }` in the owner's `bundle.json` to keep its servers
on its own copy. Both settings can appear in the same file. An owner awaiting
an answer offers its own tools. Turn on activates that copy for the rest of
the session. From the next session it can join the other owners. An owner
with a saved off answer stays outside the group. For plugins that normally start
without asking, the serving helper must be version 0.4.4 or later to honor that answer.

The serving copy connects only to verified upstreams declared by the
participating owners. Tool answers identify the declaring plugin. A wake
from `beta-kit` starts with `[beta-kit]` even if `alpha-kit` serves it. It
names the current tool namespace. In a shared namespace, pass the declaring
`plugin` with an event ID or watch ID. Two owners can both have event `e1`.

Watches, stored events, cursors and wake limits belong to the declaring
plugin and thread. They live under
`$CODEX_HOME/bundled-events/<owner>@<marketplace>/`, or the same subdirectory
of `MCP_EVENTS_STATE`. A change of serving copy reuses that state. On resuming
a thread without a trusted hook, call `list_watches` to restart its watches. The full plugin has its
own state. When it first serves a thread, it takes the bundle's saved watches for its servers, with their
cursors and any events not yet shown. A webhook watch stays with its bundle. If that watch has events waiting
too, the bundle's other watches with events waiting stay with it.

Copies can see different inventories. A missing version marker, incompatible
launcher configuration or unverifiable peer limits that copy to claiming
its own verified owner. Election inspects at most 128
enabled plugins. Manifest and server files are limited to 1 MiB each. Bundle
settings and version files must be regular files of at most 16 KiB. Give
every potential serving launcher the environment variables its members'
upstreams need. For simultaneous direct webhooks, forward each owner's
`<OWNER>_EVENTS_PUBLIC_URL` and `<OWNER>_EVENTS_RECEIVER_PORT` to each
potential serving launcher. Use uppercase and replace hyphens with
underscores. Push and poll need no receiver.

When Codex confirms an enabled full `mcp-events` plugin from any marketplace, it takes precedence.
All bundles then list zero tools and ask nothing. An unverifiable owner or
plugin list, or `MCP_EVENTS_OFF=1`, also keeps a bundle inactive. Full plugin
version 0.2.0 or newer can discover plugin servers with its own configuration
and filters. Start a new session after changing the enabled plugins.

The helper checks local installations with `codex plugin marketplace list --json`
and `codex plugin list --json --marketplace <name>`. When an account copy can
affect which plugin serves Events, the helper answers the MCP handshake while
Codex confirms that installation. If the account lists an enabled full plugin before
its files arrive, the local copy yields as soon as Codex returns that result.
A cached folder alone cannot authorize a copy.
Codex 0.172 refreshes an open thread's tool list after confirmation when
`features.mcp_tool_list_changed` is enabled.

Codex refuses `codex plugin list` when it cannot load one configured
marketplace, for example a local one whose folder was deleted. The helper
then asks Codex for the plugins of each folder in its plugin cache by name,
so bundles from the marketplaces Codex still lists keep working. A bundle
stays inactive when Codex gives no plugins for the folder that holds it, or
for a folder that holds files of `mcp-events`. The helper names those
folders on stderr and in the answer to `--choice`. A bundle also stays
inactive, with a line on stderr, when the listings by name leave out its
plugin, when one of them gives no answer, or when the cache has more than 64
folders. While the listing is refused, a bundle leaves out an HTTP server
that a plugin cached under a refused marketplace also declares. Run
`codex plugin list` to see why Codex cannot load a marketplace.

## Try it

A demo server with events is hosted for anyone to try, with no sign-in. Add it
to Codex:

```bash
codex mcp add feeds --url https://event-feeds.idosalomon.workers.dev/mcp
```

Start `codex` in a folder and ask:

> Give me a demo button and tell me what I type when I press it.

Codex makes a private button page with the server's `new_demo_button` tool,
gives you its link, and watches it. Open the link, type a message and press
the button. A few seconds later the idle session gets a message that starts
with `[mcp-events]`, reads the event, and tells you what you typed.

The same server also offers `hn.comment` (new comments in a Hacker News
thread), `hn.story`, `npm.release`, `github.release` and `usgs.earthquake`,
all delivered by poll.

To stop: "Stop watching the demo button."

## How it works

### From install to the first event

Here is every step and question between the install line and an event waking
your session, and what happens when something is missing or you say no.

1. **Install** (above). Neither command asks anything.
2. **Node 20 or newer.** Codex doesn't need Node itself, so check with
   `node --version`. Without it, Codex reports that the `mcp-events` server
   failed to start, and nothing else happens.
3. **An MCP server with events in your Codex configuration.** That is, a
   server added with `codex mcp add`, or a `[mcp_servers.<name>]` table in
   `$CODEX_HOME/config.toml`, or a local stdio or Streamable HTTP server shipped by an enabled plugin. A
   protected HTTP server can offer a separate sign-in on macOS
   ([Servers that need sign-in](#servers-that-need-sign-in)).
4. **Ask for a watch**, in plain words. Starting and stopping a watch go
   through Codex's approval, like any tool that changes something. In the
   default mode Codex asks you, or, with `approvals_reviewer = "auto_review"`,
   its reviewer decides. If you say no, nothing is watched. Reading what
   happened (`get_event`, `recent_events`, `list_watches`,
   `list_event_types`) is marked read-only, so Codex does it without asking.
   That matters for a session that wakes while you're away.
5. **Waking.** When an event arrives, the plugin runs
   `codex queue --thread <this session> --message "[mcp-events] …" --resume`.
   A session open in the Codex TUI starts a turn with it as soon as it's idle.
   This uses the Codex app-server daemon, which the TUI starts by itself
   (`daemon_auto_start`, a stable feature, on by default; `codex features list`
   shows it). If you run Codex without the daemon (`--no-daemon`, or with `-c`
   overrides or `--profile`, which make the TUI run its own server), see
   [Where it runs](#where-it-runs).
   The plugin wakes a session only once a turn you started in Codex's own app
   has called one of its tools. That is how it knows the wake will be shown
   ([Where it runs](#where-it-runs)). Asking for the watch is such a turn.
6. **A server that delivers only by webhook** also needs a relay: a public
   https address that holds deliveries
   ([Webhook delivery](#webhook-delivery-the-relay)). Without one, a watch on
   such a server is refused, with a message that lists the choices. Push and
   poll need no relay.

### What Codex can do with it

The plugin gives Codex six event tools and a sign-in tool for eligible HTTP servers. You don't call them yourself: you ask in
plain words.

| You say | Codex uses |
|---|---|
| "What can you watch on my servers?" | `list_event_types` |
| "Tell me when a high-priority ticket comes in." | `watch_event` |
| "What are you watching?" | `list_watches` |
| "Show me that last event in full." | `get_event`, `recent_events` |
| "Stop watching tickets." | `unwatch_event` |

A watch belongs to the Codex session that set it, and is kept on disk with its
cursor. Events that came while the session was closed arrive when the watch
starts again, if the server kept them. A resumed session's watches start at
its first call of one of these tools ([Limits](#limits)).

### How the parts fit together

```
your MCP server (SEP-3415) ──events/stream · events/poll─────────────────►  helper (plugin/dist/helper.js), an MCP server
        │                                                                    │  Codex starts for each session: the Events
        └─signed webhooks──►  relay (your Cloudflare Worker) ──WebSocket───► │  client, one connection per server, one
                              holds deliveries, no signing secret            │  subscription per watch; every event on
                                                                             │  disk before it is acknowledged
Codex  ── tools/call (_meta.threadId = this session) ──────────────────────► │
  ▲                                                                          │
  └── codex queue --thread <session> --message "[mcp-events] …" --resume ────┘  wakes the session when it is idle
```

- **Which session.** Every call Codex makes to an MCP server carries the
  session's id (`_meta.threadId`). That id says whose a watch is, and where
  its wake goes.
- **Finding servers.** The first time a tool is called, the helper reads the
  MCP servers in Codex's configuration, connects to each once, and keeps the
  ones that offer events. A server without Events can be checked on demand after
  one minute. Repeated misses increase the wait to at most five minutes. While a
  saved watch waits for a server, it is checked by itself at growing intervals
  up to five minutes.
- **Watching.** A watch is one subscription. The delivery mode follows the
  SEP's guidance: webhook where a relay is set up, then push
  (`events/stream`), then poll (`events/poll`).
- **Waking Codex.** Each event is written to disk first. Then the session is
  handed a message with `codex queue`. Its first line says it's from the
  plugin, not typed by you. The rest names the server and event type, gives
  the new events' ids, and repeats the note Codex saved with the watch. It
  carries nothing the server wrote: Codex reads what happened with
  `get_event`.
- **One process per copy and session** runs its watches. If the same session is open
  twice, the second lists them, and takes over if the first goes.
- **Lifetime.** Codex starts the helper with the session, as a child of the
  app server that runs it. It stops the helper when the session is unloaded,
  about a minute after you close it.

### Which servers it works with

- **Servers that implement the Events extension** (SEP-3415), over stdio or
  Streamable HTTP, with push, poll or webhook delivery.
- **Servers that speak the form from before the standard**, which is what
  ChatGPT reads. They advertise events as a top-level `events` capability
  instead of the extension. The plugin uses these by default, as the Claude
  Code form does. Strictly, the SEP says a client must not send `events/*` to
  a server that hasn't advertised the extension, so this is a step outside
  it. `MCP_EVENTS_PRE_STANDARD=off` keeps to the SEP exactly.
- **Servers that need credentials**, when the credential is in the server's
  configuration ([below](#servers-that-need-credentials)).

### Servers that need credentials

The plugin works with a server whose credential is in its configuration:
`http_headers`, `http_headers_helper`, or a variable named by
`env_http_headers` or `bearer_token_env_var` that reaches the helper.

That last condition matters. Codex passes a plugin's server only the variables
the plugin names: here `CODEX_HOME` and the plugin's own `MCP_EVENTS_*`. So a
server whose token comes from `bearer_token_env_var` or `env_http_headers` is
left out, with the reason, unless that variable reaches the helper. To use
such a server, put the header in `http_headers` or `http_headers_helper`, or
run the helper as an MCP server of your own, with `env_vars` naming the
variable.

### Servers that need sign-in

The plugin connects to each server separately from Codex. When a server requests
OAuth authorization and supplies its protected resource metadata, ask Codex to
sign in to that server. The `publisher_login` tool shows the server name, its
URL and the authorization server’s origin in a Codex form. Approving opens
your browser. After you finish there, the plugin reconnects. Dismissing the
form leaves the server signed out.

This requires macOS Keychain, Node 22.18 or later, and a publisher that supports
dynamic client registration and PKCE S256. Use a credential-free HTTPS URL, or
a loopback IP address for a local server. The optional `?login` flag is supported.
Other query strings can contain credentials that would be exposed in the form.
The grant belongs to this Codex
home, the plugin and the exact server URL. A bundled copy uses the plugin that
declared the server. Later sessions reuse the grant and refresh it when needed.
If the server refuses it, the plugin removes it and tells you. Ask Codex to sign
out to delete the grant and request revocation where the publisher supports it.
Starting a sign-in requires an interactive turn with approvals enabled.

### Webhook delivery: the relay

Push and poll need no setup. A server that delivers only by webhook needs a
public https address, which Codex on your machine doesn't have. A relay is
that address. It keeps each delivery until the plugin collects it: at once
while the session is open, and on its next start otherwise.

#### Your own relay (recommended)

This is a small Cloudflare Worker on your own account, the same one the
Claude Code form uses. One relay serves both. From a clone of this
repository, with Node 22.18 or newer:

```bash
cd polyfills/events/claude-code/mod/relay
npm install && npx wrangler login && npm run setup
```

The plugin reads the relay settings written by setup.

#### The public relay (opt-in)

AgentPolyfill provides the public relay at
`https://mcp-events-public-relay.idosalomon.workers.dev`. It's off unless you
set `MCP_EVENTS_RELAY=public` in the environment Codex starts from.

- **Event payloads pass through it**, and are stored there until collected,
  for about a day at most.
- It can't create or alter an event.
- Each watch that uses it says so.

#### A forwarder of your own

Set `MCP_EVENTS_PUBLIC_URL` (and `MCP_EVENTS_RECEIVER_PORT`) to forward to
the plugin's local receiver.

The relay's own documentation is in
[`../claude-code/mod/relay/README.md`](../claude-code/mod/relay/README.md).

### Where it runs

| | Tools | An event wakes the session |
|---|---|---|
| The Codex TUI (`codex`), with the app-server daemon (the default) | Yes | Yes |
| `codex --remote <app server>` | Yes | Yes, with `MCP_EVENTS_CODEX_REMOTE` set to the same address |
| `codex exec` | Yes | No: the session, and the helper with it, end with the run |
| The TUI without the daemon (`--no-daemon`, `-c`, `--profile`) | Yes | Not tested. `codex queue` then has no daemon to resume the session on, so the message is expected to wait in its queue |
| The ChatGPT desktop app (Work chats) | Yes: a watch is set and stores its events | No: its chats are not local Codex sessions, which is all `codex queue` reaches. Ask for `recent_events` |
| T3 Code, or another app that runs Codex through an app server of its own | Yes: a watch is set and stores its events | No: the plugin can't tell that the app would show the wake, so it doesn't wake the session there. `list_watches` says so. In T3 Code, [mcp-events for T3 Code](../t3/README.md) wakes a thread instead ([Limits](#limits)) |
| The IDE extension | Not tested | Not tested |

Checked in the Codex TUI 0.172.0 on macOS.
Not checked on Windows. On Windows the plugin runs only
`codex.exe`, or Node with an npm install's `codex.js`, never npm's `codex.cmd`
([`SECURITY.md`](SECURITY.md)). Without either, it can't wake a session.

### If something doesn't work

- Ask Codex "what can you watch?" If a server you expected is missing, it's
  listed under `unavailable`, with the reason.
- `list_watches` says when waking the session last failed, and why.
- The log is `mcp-events/mcp-events.log` inside the Codex home directory. Tokens are removed from it.
- `codex mcp list` shows whether Codex sees the `mcp-events` server.

For bugs and questions, [open an issue](https://github.com/idosal/AgentPolyfill/issues)
that names `mcp-events` for Codex, with your Codex version, your operating
system and the relevant lines of the log. For a security problem, see
[`SECURITY.md`](SECURITY.md) instead.

### What differs between Claude Code and Codex

Both forms share the same Events client ([`../core`](../core)). Where they
differ:

| | Claude Code | Codex |
|---|---|---|
| What runs | A mod: a hooks module inside Claude Code, and a helper process it starts | A plugin: a helper that Codex starts as an MCP server for each session |
| Needs | Claude Code 2.1.326 or newer; Node 20 or newer, or Bun | Codex 0.170 or newer (0.172 or newer to wake a session); Node 20 or newer on the PATH Codex runs with |
| No Node on the machine | `/mcp-events setup` fetches Bun (macOS and Linux) | Codex reports that the `mcp-events` server failed to start; the plugin downloads nothing |
| Who a watch belongs to | The project folder. One session per project runs the watches | The Codex session that set it (`_meta.threadId`). One process per copy and session runs them |
| Asking before a tool runs | Claude Code asks the first time Claude uses each tool, in the default permission mode | `watch_event` and `unwatch_event` go through Codex's approval; the four tools that only read run without asking |
| How a wake arrives | `$.prompt.submit`, shown as "Prompt from the mcp-events plugin" | `codex queue --thread <id> --message "[mcp-events] …" --resume`, an input message whose first line says it's from the plugin |
| After 30 wakes in an hour | Not woken again until you send a message | Not woken again for an hour, or until you write and Codex calls one of the plugin's tools in that turn (this needs Codex 0.172's turn metadata) |
| Servers it reads | Claude Code's configuration scopes, and only servers Claude Code itself uses in the session | Personal servers in `config.toml` and matching stdio and Streamable HTTP servers from enabled plugins |
| Servers it can't reach | `/mcp` OAuth sign-in, and claude.ai connectors | `auth = "chatgpt"`, and tokens in variables that don't reach the helper |
| Setting up your own relay | `/mcp-events:relay-setup` inside Claude Code, or by hand | By hand, from a clone. The same relay serves both forms |
| A session you come back to | Watches pick up when Claude Code starts in the project again | A resumed session's watches start at its first call of one of the plugin's tools |
| One prompt, then exit | `claude -p`: tools work, no wake | `codex exec`: tools work, no wake |
| Where state is kept | The plugin's data folder | `$CODEX_HOME/mcp-events` |
| Checked in | Claude Code on macOS | The Codex TUI 0.172.0 on macOS |

## Settings

Settings are environment variables, in the environment Codex's app server
runs with. The plugin passes on only these. For the daemon, that is the
environment it was started from, so run `codex app-server daemon restart`
after a change. You don't need any of them to start.

| Variable | What it does |
|---|---|
| `MCP_EVENTS_OFF=1` | Installed, and doing nothing (no tools). |
| `MCP_EVENTS_PRE_STANDARD` | `off` refuses servers that advertise events only in the form from before the standard. A comma-separated list of server names allows that form for those servers only. |
| `MCP_EVENTS_SERVERS` / `MCP_EVENTS_SKIP` | Only these server names, or never these. |
| `MCP_EVENTS_CONFIG` | A servers file of your own (TOML `[mcp_servers.*]`, or JSON `{"mcpServers": …}`) instead of `config.toml`. |
| `MCP_EVENTS_CODEX_BIN` | The full path of the `codex` to run `codex queue` with. Default: the first on the PATH, then where Codex's installers put it. |
| `MCP_EVENTS_CODEX_REMOTE` | The app server to queue wakes on (`ws://…`, `unix://…`), for Codex run with `--remote`. |
| `MCP_EVENTS_BATCH_MS` | How long the plugin waits after an event before waking, so a burst is one message. Default 1000. |
| `MCP_EVENTS_WAKE_GAP_S` | The least time between two wakes one watch starts, in seconds. Default 60; 0 for none. |
| `MCP_EVENTS_WAKES_PER_HOUR` | How many times events may wake a session in an hour. Default 30; 0 for no limit. |
| `MCP_EVENTS_WAKE_VALUES=1` | Put a few short payload fields into the wake message. Off by default, because it puts text a server wrote into the conversation. |
| `MCP_EVENTS_MIN_POLL_MS` | The least time between two polls of one watch. Default 1000. |
| `MCP_EVENTS_RELAY=public`, `MCP_EVENTS_RELAY_URL`, `MCP_EVENTS_RELAY_ACCESS_KEY`, `MCP_EVENTS_RELAY_FILE` | The relay ([Webhook delivery](#webhook-delivery-the-relay)). |
| `MCP_EVENTS_PUBLIC_URL`, `MCP_EVENTS_RECEIVER_PORT` | A forwarder of your own to the local receiver. |
| `MCP_EVENTS_STATE` | Where watches and events are kept. Default `$CODEX_HOME/mcp-events`. |

### When Codex supports Events itself

This plugin is a stopgap. Codex supports Events today only for OpenAI's own
hosted apps server. Once it handles them for your servers, remove this plugin
(`codex plugin remove mcp-events@agent-polyfill`) or set `MCP_EVENTS_OFF=1`.
Running both would show each event twice. The plugin can't stand down by
itself: Codex gives a plugin no way to see what its own MCP client supports.

## Limits

The changes both hosts would need are in
[What hosts would need to change](../../../docs/host-changes.md).

- **It needs an open session.** Nothing starts Codex when an event arrives and
  no session is open. (`codex queue --resume` would resume a closed session in
  the daemon, but by then no helper is running to receive the event.)
- **A resumed session needs a running helper.** A trusted bundled hook resumes
  existing watches from their cursors. Otherwise call `list_watches` in the
  original thread to reconnect. A closed session has no background service.
- **A wake only where Codex's own app shows it.** `codex queue` runs the wake
  in whichever app server has the session open. Codex's own TUI shows that
  turn. An app that runs Codex through an app server of its own, as T3 Code
  does, may not show a turn it didn't start. T3 Code (0.1.11) runs the turn
  and never shows it. So the plugin wakes a session only while the latest of the
  session's turns that called its tools was one you started in Codex's own
  app.
  - **How it tells.** Codex sends what started each turn with every call
    (`x-codex-turn-metadata.turn_trigger`, from the app's `turnTrigger`).
    These count, each where it is set (Codex 0.172):
    - `user`, typed in the TUI (`codex-rs/tui/src/chatwidget/input_submission.rs`);
    - `composer`, sent in the ChatGPT desktop app. It's the app's default
      for a message. Not checked with this version;
    - `exec`, a `codex exec` run (`codex-rs/exec/src/lib.rs`);
    - `realtime`, voice (`codex-rs/core/src/session/realtime_handoff.rs`).
  - **What stops the wakes.** Any other call. That covers a turn that names
    nothing, as another app's app server sends (T3 Code sets no trigger) and
    a Codex before 0.172 does. It also covers a trigger the plugin doesn't
    count: a goal, an automation, a review, or an app's own name for its
    turns. The session then isn't woken until your next turn. Its watches
    still store every event, `list_watches` and `watch_event` say why, and
    `recent_events` reads what came.
  - **What leaves it as it was.** Only a turn the queue started, which Codex
    marks `queue` in any app server (`codex-rs/ext/queue/src/service.rs`).
  - **When waking starts again.** Once a turn you start in Codex's own app
    calls one of the plugin's tools, what waited is handed over.
  - **What it can't tell apart.** An app that marks its own turns `user`,
    as the TUI does, is taken for Codex's own.
  - **In T3 Code** this form doesn't wake a thread. Use
    [mcp-events for T3 Code](../t3/README.md) there, which wakes a thread
    through T3 Code itself, as a message the thread shows. The change in
    Codex that would remove this limit is a turn metadata field naming the
    app the session is open in, or a `codex queue` that doesn't leave a
    message for an app server whose app may not show it.
- **The ChatGPT desktop app.** In the ChatGPT desktop app, a watch records
  events but can't wake the chat: its threads aren't local Codex sessions
  that `codex queue` can reach. Ask for recent events. Waking works in the
  Codex TUI (and `codex exec` resumes). The first wake that fails this way is
  the last one tried for that chat, and `list_watches` says why.
- **Events wake a session only so often.** A watch can start a wake at most
  once a minute. Each owner can wake a session at most 30 times in an hour. Then it's
  told once that events are waiting, and isn't woken again for an hour, or
  until, sooner, you write to it and Codex calls one of the plugin's tools in
  that turn. Telling that you wrote depends on the turn metadata Codex 0.172
  sends with each call (`turn_trigger`: `user`, `composer`, `exec`, or
  `realtime`). With an
  older Codex, or a turn it marks otherwise, the pause ends only after its
  hour. With the session open in two windows, only a turn in the window that
  runs its watches counts. That's the window whose `list_watches` shows them
  active; the other shows them as `elsewhere`. Nothing is dropped:
  `recent_events` lists what waited. Two [settings](#settings) change the
  numbers.
- **The wake is an input message.** Codex has no separate channel for a
  plugin's message, so it appears in the conversation like something typed,
  with a first line saying it's from the plugin. The change in Codex: a turn
  started by an extension, marked as such to the model and in the UI.
- **Credentials from environment variables** reach the plugin only if the
  plugin names them ([Servers that need credentials](#servers-that-need-credentials)).
- **Server discovery.** The full plugin reads personal servers from
  `config.toml` and local stdio or Streamable HTTP servers from enabled plugins as described in
  [Bundle Events in another plugin](#bundle-events-in-another-plugin).
  A custom `MCP_EVENTS_CONFIG` replaces both sources. Project-only servers
  are outside this scope.
- **A second connection.** The helper opens its own connection to each server
  that offers events, so a local (stdio) server runs twice.
- **After a crash or a hung `codex queue`, an event can be announced twice,
  or not at all.** From a server, an event stored just before a crash can come
  again and be stored twice. To Codex, stored events are handed over at most
  once: if the plugin stops while `codex queue` runs, or `codex queue` doesn't
  answer within a minute, they count as announced, and may not have been. That
  holds with the session open in two windows too. Either way they're stored,
  and `recent_events` lists them.
- **Sizes.** One event is at most 256 KiB, one answer from a remote server
  4 MiB, and one session's stored events 64 MiB.
- **Managed machines.** Where your organisation manages Codex's MCP servers,
  the plugin connects to nothing. On macOS and Linux it looks at `/etc/codex`
  (and, on macOS, managed-preferences profiles). On Windows it looks at
  `%ProgramData%\OpenAI\Codex\requirements.toml`. A Windows policy set only in
  the registry or by MDM isn't detected.
- **One forwarder port.** With `MCP_EVENTS_PUBLIC_URL` and a fixed
  `MCP_EVENTS_RECEIVER_PORT`, only the first session to open the receiver gets
  the port. Webhook watches in a second session fail until it's free. A relay
  has no such limit.
- **Experimental parts of Codex.** The app server is marked experimental in
  Codex's CLI. `codex queue` and `daemon_auto_start` aren't. Nothing needs to
  be turned on.

## Security

An event is data from a server you configured. What the server sent reaches
Codex only as a tool result, when Codex reads it with `get_event` or
`recent_events`.

The message that wakes the session carries nothing the server wrote: only
which watch has new events, how many, and their ids.

Receiving an event gives Codex no permission it didn't already have. Keep in
mind that an event arrives without anyone asking. So in a session that
approves actions without asking, a server you watch can set work in motion, as
often as the [wake limit](#limits) allows.

A watch belongs to the Codex session that set it, and another session sees
none of its watches or events. Starting and stopping a watch go through
Codex's approval. The plugin never reads Codex's stored credentials, and its
separate sign-in stores grants in macOS Keychain. Details, what is stored, and
how to report a vulnerability are in [`SECURITY.md`](SECURITY.md).

## Spec and conformance

mcp-events implements
[SEP-3415](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/seps/3415-events-extension.md),
the Final text as of 24 November 2026. One step outside it is on by default:
servers that advertise events in the form from before the standard
([Which servers it works with](#which-servers-it-works-with)).
`MCP_EVENTS_PRE_STANDARD=off` makes it follow the SEP exactly.

The [conformance notes](docs/conformance.md) cover the Codex client and
its exceptions. The [wake model](../claude-code/model/README.md#wakecodexqnt-how-often-events-wake-a-codex-session)
covers one session, one watch and one helper. It covers wake limits and
delivery handover. Consent, bundle election and session claims are outside its scope.

## Build requirements

Building the packaged helper requires the dependencies in this folder and
in [the shared client](../core). Node 22.18 or newer runs the TypeScript
source directly. `npm run build` produces `plugin/dist/helper.js` and its
version marker. The installed plugin requires only the contents of `plugin/`.

## Licence

Part of [AgentPolyfill](../../../README.md): MCP extensions for hosts that
haven't shipped them yet.

Apache-2.0. See [`LICENSE`](../../../LICENSE). The bundled helper includes npm
packages under their own licences:
[`plugin/THIRD_PARTY_LICENSES.txt`](plugin/THIRD_PARTY_LICENSES.txt).
