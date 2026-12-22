# mcp-events for Hermes

Hermes Agent can watch events on your MCP servers ("tell me when a deploy
fails") and act when one fires, even while the session sits idle with nobody
typing.

<a href="https://agentpolyfill.com/media/events.mp4">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="../../../site/public/media/events.jpg">
    <img src="https://raw.githubusercontent.com/idosal/AgentPolyfill/media/docs/media/demos/events.gif" alt="An idle Claude Code session wakes when a Cloudflare Worker throws a JSON parsing error.">
  </picture>
</a>

[Watch a Worker error wake Claude Code (15 s)](https://agentpolyfill.com/media/events.mp4)

Also available for [Claude Code](../claude-code/README.md),
[Codex](../codex/README.md), [Pi](../pi/README.md),
[OpenCode](../opencode/README.md), [T3 Code](../t3/README.md) and
[Copilot CLI](../copilot/README.md).

This plugin implements the client side of the MCP Events extension,
[SEP-3415](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/seps/3415-events-extension.md)
(the Final text, as of 24 November 2026), for **webhook, push and poll** delivery. Each watch uses a mode the server
advertises for that event type. Servers configured with `events: true` use
Hermes’s native webhook subscriptions. Details are in
[Spec and conformance](#spec-and-conformance).

## Install

```bash
hermes plugins install idosal/AgentPolyfill/polyfills/events/hermes/plugin --enable
```

It discovers eligible Events servers in the profile and in enabled portable plugins.
To let the full plugin start a gateway turn when an event arrives, add the
following to `$HERMES_HOME/config.yaml` (normally `~/.hermes/config.yaml`).

```yaml
plugins:
  entries:
    mcp-events:
      allow_gateway_injection: true   # an event may start a turn in its session
      settings:                       # optional
        servers: [feeds]              # only these MCP servers
        skip: [archive]               # never these
```

`settings` is where Hermes keeps a plugin's settings (the plugin reads it
with `ctx.get_config`). It isn't Hermes's `mcp_allowlist`, which lets a
plugin call a server's tools over Hermes's own connection: this plugin opens
a connection of its own, so it has a grant of its own. Without
`allow_gateway_injection`, the full plugin still registers its tools and
records events. If the gateway refuses a turn, `list_watches` reports the
last failed delivery after the attempt. The bundled copy behaves differently below.

You need:

- **Hermes Agent v0.23.4** or newer. Portable package discovery requires v0.23.6.
- **Node 20 or newer** on the `PATH` of the Hermes gateway. Hermes's TUI and
  Desktop app run on Node, so it's usually there; `node --version` tells you.
  `AGENTPOLYFILL_NODE` can name a different `node`.

To remove it, run `hermes plugins remove mcp-events`. Its state is in
`$HERMES_HOME/mcp-events/`.

## Bundle Events in another plugin

A publisher can ship Events with its own MCP servers. Installing the publisher's
plugin installs the copy. By default Events starts without a question unless
you have turned it off for that plugin.
Starting or stopping an individual watch still goes through Hermes approval.

The setup command creates `runtime/` for the Python plugin and `mcp/` for its
server declarations and Events copy. Hermes 0.23.6 needs both folders because
it loads native code and portable server declarations as separate plugins.
Follow the printed steps to move an existing native plugin into `runtime/`
and leave the collection root free of plugin manifests. Use the same plugin
name in both child manifests. For a plugin named `weather`, the default
installed copy is `~/.hermes/plugins/weather/mcp/lib/events/`. In another
profile, use `$HERMES_HOME/plugins/weather/mcp/lib/events/`.

```text
weather/
  mcp/plugin.json           portable package named weather
  mcp/mcp.json              the publisher's MCP server declarations
  mcp/lib/events/           the copy, at its default location
  runtime/plugin.yaml       native plugin named weather
  runtime/__init__.py       register(ctx)
```

Enable the collection and grant the native entry permission to wake sessions.
Only the profile operator can grant this permission. A publisher cannot supply
it in its manifest. Under `plugins` → `entries`, move any settings you want
to keep from `weather` to `"weather/runtime"`. In `~/.hermes/config.yaml` (or the active
profile's `$HERMES_HOME/config.yaml`), merge the following with existing entries.

```yaml
plugins:
  enabled: [weather]
  entries:
    "weather/runtime":
      allow_gateway_injection: true
```

For a plugin named `weather`, run `hermes config set plugins.entries.weather/runtime.allow_gateway_injection true`
in a terminal using the plugin's Hermes profile.
Without this permission, the copy registers no Events tools. In the local gateway,
type `/weather-events` for the command and profile path. Hermes can also show that
instruction once per plugin in each profile on an interactive local gateway turn. The permission reminder
is unconfirmed in a live session.

**Files and entry.** [bundle-manifest.json](bundle-manifest.json) is the copy
list. Copy each `files[].from` from this adapter to `files[].to` under the
selected folder. Its 13 files include a reader's README, the Python package,
the built Node helper, the tool definitions, the Apache licence and third-party notices. Keep the paths
inside the folder. Put it anywhere inside the installed owner distribution.

Each key in `entry` names a file relative to the distribution root. Replace
`{owner}` with the portable package name and `{folder}` with the relative
bundle path. Apply these operations once:

| Operation | What to write |
|---|---|
| `jsonSet` | Set each value at the sequence of object keys in `path`. Create missing objects and retain other keys. The portable manifest identifies the copy by its relative folder. |
| `createLines` | Create a missing file from the listed lines. An existing native manifest must already name the owner. |
| `pythonRegister` | Insert the lines inside the owner's synchronous `register(ctx)`, before any return. Create that function if absent. Substitute placeholders as **quoted Python string literals** in this operation. Keep the rest of the owner's registration. |

If you added the loader by hand, replace the old `_register_bundled_events`
function and its call when updating the copy.

**What the person sees.** Each participating owner has six tools. For example,
`ev_weather_watch_event` creates a watch and `ev_weather_get_event` reads an
event. Both the answer and the wake name the declaring plugin. Hyphens in
short owner names become underscores. Names containing dots or longer than
40 characters use `evx_` and a 32-digit hexadecimal owner digest. Reserve
these tool names and the owner's `/<owner>-events` command.

Put optional settings in `bundle.json` beside the copied `__init__.py`:

```json
{ "ask": true, "combine": false }
```

Without the file, or with an empty object, `ask` defaults to false and
`combine` to true. Each omitted key takes its own default. Invalid JSON,
a non-object, a nonboolean value for either key, an unreadable or nonregular
file, or more than 65,536 bytes requires a choice and keeps the owner separate.

With `ask` enabled, Hermes shows its picker directly on the first eligible
local turn, before the model answers.

> Turn on Events for weather? weather's servers can then notify Hermes (for example when a job finishes), and Hermes starts a turn in this session when they do. Change your answer with /weather-events.

Choose **Not now** to turn Events off or **Turn on** to enable it. Hermes
saves that answer for the plugin in this profile. Closing the picker keeps
your previous setting. Timeouts also keep it, although that behavior is
unconfirmed in a live session. The automatic picker appears at most
once per plugin and profile. In a local gateway session that asks before approving actions, type
`/weather-events` to open it yourself, whether or not the publisher chose `ask`.
An unattended run cannot supply an answer or use an owner that requires the question.
Open a fresh session if Hermes still shows an earlier tool list.

**Several publishers.** Copies register with one coordinator on the profile's
in-process plugin manager. Each supplies its own verified server list.
The highest Events version serves the combined owners. Equal versions use
the first owner name in ASCII order. An owner waiting for consent or with a
saved refusal stays out. An owner with `combine: false` serves itself.
Only the elected copy registers the combined owners' Events tools. It runs
a separate helper for each declaring owner that needs one. While the full
`mcp-events` plugin is active, copies stay dormant, including copies loaded
during that time. Their slash commands explain which plugin handles Events.
If the full plugin unloads, the next session elects from
the enabled copies with the same consent rules. `MCP_EVENTS_OFF=1` disables both modes.

Watches, cursors, received payloads and wake counts stay under
`$HERMES_HOME/bundled-events/<owner>/`, separated by session key. A change of
serving copy resumes active watches there. The full plugin has its own state.
For separate HTTPS forwarders, set `MCP_EVENTS_PUBLIC_URL__<owner>` and
`MCP_EVENTS_RECEIVER_PORT__<owner>` in the gateway environment for each owner.
These override the shared settings for that owner. A relay supports multiple
watching sessions.

A plugin can name a relay its publisher runs, with the setup command's
`--relay`. Only that plugin's servers use it, and only for event types
they deliver by webhook alone. Your own relay or forwarder, or the public
relay you select with `MCP_EVENTS_RELAY=public`, takes precedence.
`MCP_EVENTS_RELAY=off` turns off the plugin's relay. Whoever runs it can
read the payloads it carries.

Delivering bundled Events requires the in-process gateway, its session-keyed wake
route, the owner's injection grant, and Node 20 or newer. In plugin-host
isolation the slash command explains the missing grant or the isolation limit.
In the classic in-process CLI the command directs you to `hermes --tui`.
The message is unconfirmed in a live classic CLI session.
The owner and its portable server definitions must match
the installed registrations. Personal servers and plugins without a copy are
outside bundled scope. The [portable server limits](#which-servers-it-works-with)
apply, including native Events, name conflicts, managed policies and sign-in.
The full plugin and bundled copies check the managed `config.yaml` before using
package servers. If Hermes cannot read it, `list_event_types` names the file
under `unavailable`. Eligible profile servers keep their existing grants in the
full plugin. After the file is readable, the next catalog check can list the
package servers again. The copy also gives the reason in `/<plugin>-events`,
and writes it once on stderr. If Hermes cannot verify the copy from
`mcp/plugin.json`, it shows a notice in the session and leaves the tools off.

The copy imports private Hermes modules for server discovery, consent and
notifications. A Hermes update can change these interfaces and make a picker,
notice or server unavailable.

## Try it

A demo server with events is hosted for anyone to try, with no sign-in. Add
it to `config.yaml` (and to `settings.servers` above, if you set one):

```yaml
mcp_servers:
  feeds:
    url: https://event-feeds.idosalomon.workers.dev/mcp
```

Start `hermes` and ask:

> Give me a demo button and tell me what I type when I press it.

Hermes makes a private button page with the server's `new_demo_button` tool,
gives you its link, and asks you to approve the watch. Open the link, type a
message and press the button. A few seconds later the idle session gets a
message that starts with `[mcp-events]`, reads the event, and tells you what
you typed.

The same server also offers `hn.comment`, `hn.story`, `npm.release`,
`github.release` and `usgs.earthquake`, all delivered by poll.

To stop: "Stop watching the demo button."

## How it works

### From install to the first event

1. **Install and enable** the full plugin as above. Its tools list eligible
   servers. After the gateway refuses a notification, `list_watches` reports
   the delivery failure.
2. **Node.** Without it, the tools answer that Node 20 or newer is needed, and
   nothing else happens.
3. **A server with events** in the profile or an enabled portable plugin, not switched off, not
   in `settings.skip`, and, if you set `settings.servers`, named there. A server you sign in to through
   Hermes (`auth: oauth`) doesn't work ([Limits](#limits)).
4. **Ask for a watch**, in plain words. Starting and stopping a watch go
   through Hermes's own approval, like a dangerous command: Hermes asks you
   (once, for this session, always, or deny) wherever the session is, the
   terminal, Desktop or a chat app, and fails closed where nobody can answer.
   The question shows the whole watch (server, event type, every filter, the
   note), and "always" covers that exact watch only. A watch that can't be made
   (an unknown server or event type, or a bad `maxAgeMs`) is refused with the
   reason, and you aren't asked. Where Hermes approves
   without asking (`--yolo`, a session's `/yolo`, `hermes -z`, `approvals.mode: off`), no
   watch starts: Hermes would answer the question itself, and a watch starts
   turns later by itself, so it needs your own yes. Stopping one still goes
   to Hermes. Reading what happened (`get_event`, `recent_events`,
   `list_watches`, `list_event_types`) asks nothing.
5. **Waking.** When an event arrives, the plugin calls Hermes's
   `ctx.inject_message(..., session_key=<the session that set the watch>)`. An
   idle session starts a turn with it; a busy one runs it after the current
   turn. The message names the watch, the server (by its name in your config)
   and the event ids, and nothing the server wrote, not even the event type's
   name. The model reads the event with `get_event`.

### How the parts fit together

```
your MCP server ◄── events/list · poll · stream · subscribe ── helper (Node: plugin/dist/helper.mjs)
                                                                    │  ▲
                                  wake {session, text}              │  │ initialize {servers} · call {tool, session} · spoke
                                                                    ▼  │
Hermes gateway ◄── ctx.inject_message ── mcp-events plugin (Python: plugin/__init__.py)
               ── tools, pre_tool_call (approval), pre_llm_call ──►
```

- **The Python half** runs inside the Hermes gateway, where every Hermes
  session runs (CLI, TUI, Desktop and chat apps). It registers the six tools,
  asks Hermes's approval before a watch starts or stops (a `pre_tool_call`
  approve directive), reads Hermes's MCP configuration, and starts the helper.
- **The helper** is the same Events client the Claude Code and Codex forms
  use ([`../core`](../core/)), bundled into one file. It connects to the
  servers, runs the watches, stores every event on disk before it
  acknowledges it, and decides when a session may be woken. The per-session
  logic is in [`src/session.ts`](src/session.ts); the line between the two
  halves is newline-delimited JSON-RPC over the helper's stdin and stdout
  ([`../../../tools/hermes/shared`](../../../tools/hermes/shared)).

### Which servers it works with

Starting with Hermes 0.23.6, the plugin also serves MCP servers from enabled
[portable Agent Plugins v1 packages](https://hermes-agent.nousresearch.com/docs/developer-guide/plugins#portable-agent-plugins-v1-packages).
Hermes reads `plugin.json` and `mcp.json` at the package root. The plugin uses
the server name Hermes registered. For example, `Ticket.Board` becomes
`ticket-board`. The same `settings.servers`, `settings.skip` and consent rules
apply to both sources. A profile entry wins on a name collision, even when
disabled. An inherited package spending policy leaves the server with Hermes.

Discovery reads the active profile's registrations and the installed metadata.
User packages live in the profile's `plugins/` directory. User and bundled
packages must be named in `plugins.enabled` in the profile's `config.yaml`.
Disabled, removed, project-only and self-owned packages are excluded. It skips
ambiguous names, changed definitions, unresolved variables and explicit paths
outside the package. Hermes supplies `PLUGIN_ROOT` and `PLUGIN_DATA` to local
servers. A declaration that uses the external data folder as its working
directory or an explicit file path is skipped. Package-specific trust gates,
costs, deadlines and app requirements stay with Hermes. Managed plugin settings
or a same-name managed server also exclude package declarations. Native Python
plugins have no declarative MCP server entry. Without a compatible registry,
the plugin serves eligible profile entries. A portable HTTP server on port 80
with configured headers is skipped because the transport can forward those
headers on an upgrade to HTTPS. Use the final HTTPS address.

| Server configuration | Works |
|---|---|
| A local command (`command`, `args`, `env`, `cwd`) | Yes. The helper starts its own copy. Its `HERMES_HOME` defaults to the active profile. An explicit server `env.HERMES_HOME` takes precedence. |
| A URL, with or without `headers` | Yes |
| A `url`, `headers`, `command` or `env` that takes `${VAR}` from Hermes's `.env` | No: `.env` is where Hermes keeps secrets, and the plugin doesn't read them. Hermes's own connection still works |
| `events: true` | Left to Hermes, which delivers its events by webhook. The plugin doesn't connect to it. |
| `auth: oauth` (signed in with `hermes mcp login`) | No: the plugin can't use Hermes's sign-in |
| A client certificate (`client_cert`), a per-user identity header, or the legacy SSE transport | No |
| `enabled: false`, in `settings.skip`, or not in `settings.servers` where you set it | Left alone |

`list_event_types` reports exclusions for the entries it can resolve. The
configuration is read again at every turn, tool call and wake. While a package
server is active, the plugin also checks for revocation during idle sessions. When the servers the
plugin may use change (one named or removed, its entry edited, or switched to
`events: true`), the helper starts again with the new set: saved watches
resume on the servers still in it, and a watch on a server now left to Hermes
stays saved but doesn't run, so no server is watched twice.

### Webhook delivery

Push and poll work as soon as a server is connected. To receive signed
webhooks in the watching session, give the MCP server a credential header
in its configuration and set up a public HTTPS callback for the gateway.
For a type offering several modes, the plugin chooses webhook when configured
and authenticated, then push, then poll.

- **Private relay.** Set `MCP_EVENTS_RELAY_URL` and, if required by your
  relay, `MCP_EVENTS_RELAY_ACCESS_KEY` in the gateway environment. The
  gateway can also read a relay settings file at
  `$HERMES_HOME/mcp-events/relay.json`. Set `MCP_EVENTS_RELAY_FILE` to
  select an existing file, including one created by another Events plugin.
- **Public relay.** Set `MCP_EVENTS_RELAY=public` to opt in. Its operator
  can read event payloads. Both relay options need Node 22 or newer.
  See the [shared relay setup](../codex/README.md#webhook-delivery-the-relay).
- **Your HTTPS forwarder.** Set `MCP_EVENTS_PUBLIC_URL` to its public base
  URL and `MCP_EVENTS_RECEIVER_PORT` to the loopback port it forwards to.
  One session can own a given receiver port at a time. A relay supports
  concurrent sessions.

For native Hermes webhook runs, configure `events: true` on the server and
`platforms.webhook.extra.public_url` for Hermes. That server then uses
Hermes’s own `subscribe_event` tool.

### Where it keeps things

`$HERMES_HOME/mcp-events/`, private to you:

- `watch-sessions/<digest of the session key>/`: the session's watches
  (`watches.json`), and `session.json`, which holds the session key itself
  (the helper needs it to wake that session after a restart);
- `sessions/<digest>/`: the session's events, payloads included, how far
  they were handed over, and the wake count. The folder is removed 14 days
  after it last stored anything, if all its events were announced and no
  running helper has it open. Events never announced are kept for a year. A
  session's events are capped at 64 MB;
- `mcp-events.log`, with known secrets taken out, and `helper-stderr.log`,
  what Node itself printed, which isn't scrubbed. Watches outlive the
gateway: when Hermes starts again, they resume from their cursors when the
first session opens or the first turn runs, and what arrived meanwhile is
announced once.

### Settings

The shared client's
environment variables work as in the other forms (`MCP_EVENTS_WAKES_PER_HOUR`,
`MCP_EVENTS_WAKE_GAP_S`, `MCP_EVENTS_PRE_STANDARD`), set in the gateway's
environment.

### When Hermes supports Events itself

For a server with `events: true`, the plugin already stands down, from the
next turn after you set it. For the rest, Hermes v0.23.4 has no poll or push
delivery, and nothing to detect if a later release adds them. When it does,
turn this plugin off with Hermes's own switch, `hermes plugins disable
mcp-events`: Hermes then doesn't load it, so there are no tools or hooks of
it.

### Hermes calls it uses

The plugin reads profile settings with `hermes_cli.config.read_raw_config` and
uses Hermes's plugin context for registration and approvals. Portable server
discovery requires the in-process plugin manager's server and owner registries
and its manifest reader. These interfaces are private to Hermes. A missing
interface excludes package servers. The approval check also uses private host
interfaces. If it cannot establish that Hermes will ask, the operation is refused.

## Limits

Each limit is Hermes's, and names the change in Hermes that would close it.
The changes for all hosts are in
[What hosts would need to change](../../../docs/host-changes.md).

- **A second connection, and no servers behind Hermes's sign-in.** The plugin
  opens its own connection, with the headers in your config, so a local
  server runs twice and an `auth: oauth` server is out of reach. Hermes
  already sends `events/*` over its own connection for its webhook support
  (`tools/mcp_tool_events.py`); a plugin can't. The change:
  `ctx.mcp_request(server, method, params)` over the native client, behind
  Hermes's per-server `mcp_allowlist`, as `ctx.call_mcp` is. It would also
  reach servers whose entry takes `${VAR}` from `.env`, which the plugin's own
  connection leaves alone.
- **Push needs that request's notifications too.** `events/stream` delivers
  each event as a notification on the request's own stream. With
  `ctx.mcp_request`, push also needs a way to receive those notifications
  (a callback per request, or `ctx.mcp_subscribe`).
- **What a server advertised.** A plugin can't see a server's capabilities
  (Hermes's MCP SDK drops the `events` capability while parsing, which is why
  `events: true` is a manual setting). The change: `ctx.mcp_server_info(server)`
  with capabilities, extensions and the negotiated revision.
- **The wake is a user message.** `inject_message` puts it in the
  conversation as if typed (roles other than `user` only get a `[role]`
  prefix), so it starts with a line saying it's from the plugin. The change:
  an injected turn marked as a plugin's, to the model and in the UI (Hermes
  already marks turns the gateway starts itself, with `display_kind`).
- **Telling that you wrote.** Past the hour's wakes, waking resumes when you
  next write to the session. The plugin tells your message from its own wake
  only by the `[mcp-events]` prefix in `pre_llm_call`, so a turn another
  plugin or Hermes itself starts in the session counts as yours, and ends the
  pause early (the [model](../claude-code/model/README.md#wakehermestla-how-often-events-wake-a-hermes-session)
  shows what that costs). A delegated child agent's turn (`delegate_task`,
  which carries `parent_session_id`) doesn't count. The model can still start
  a turn that does, through another plugin or a Hermes tool that starts one.
  The change: the turn's origin in hook arguments.
- **Injection needs a broad grant.** `allow_gateway_injection` also lets the
  plugin start turns in chat-app sessions, whose replies go to that chat. The
  plugin only ever wakes the session that set the watch. The change: a grant
  scoped to sessions that called the plugin.
- **After a restart, watches wait for a session.** A plugin can't tell, in
  `register()`, whether it's loading in the gateway or in a short CLI command,
  so the helper starts with the first session or turn, not with the gateway.
  The change: a gateway-started hook.
- **If the helper ends by itself** while watches are saved, it starts again
  after a second, or at the next message or session. One that keeps ending is
  started less and less often, every five minutes at the longest.
- **Tool Search.** By default Hermes lists plugin tools by name only and the
  model loads them with `tool_search` / `tool_call`. This works, but
  a model may not find them there. `tools.tool_search.enabled: off` lists them
  directly.
- **Events wake a session only so often**, as in the other forms: a watch at
  most once a minute, a session 30 times an hour, then one notice and a pause.
  Nothing is dropped: `recent_events` lists what waited.
- **After a crash, an event can be announced twice, or not at all.** Stored
  events are handed over at most once: one the plugin handed to Hermes but
  heard nothing back about counts as announced. They're all stored.
- **Configuration changes.** The plugin checks the current server definitions
  at each turn, tool call and wake. While a portable package server is active,
  it also checks once a second and retires withdrawn watches. Without a package
  server, an edit to a server in use takes effect at the next turn, tool call or
  event, and a server you add is used from the next turn or tool call.
- **No new watches in YOLO.** Where Hermes approves without asking (above),
  no watch starts, and where the plugin can't tell (another Hermes version,
  `plugins.isolation: host`), none either. Unattended runs with an approve mode
  (`approvals.cron_mode`, `single_query_mode` or `unattended_mode: approve`)
  approve watches where nobody is present, as you set them to, and a kept
  "session" or "always" answer covers its exact watch there too. Telling this
  needs Hermes's unpublished gate test. The change: the approval mode in hook
  arguments, or a published call for it.
- **Windows support is unconfirmed.**

## Security

In short, details in [`SECURITY.md`](SECURITY.md):

- What a server sends is data. The wake names the watch, your server's name
  and event ids only; the payload reaches the model as a tool result, marked
  as the server's.
- A watch is a standing instruction, so Hermes asks first, showing the whole
  of it, and a kept approval covers that exact watch only.
- The plugin reads no Hermes credentials, connects only to servers you
  granted, and stays in the profile it was loaded for.
- The plugin verifies webhook signatures before recording a delivery. A relay operator can read the payload.

## Spec and conformance

The [client conformance notes](docs/conformance.md) describe the SEP-3415
rules and the limits specific to Hermes.

## Licence

Apache-2.0, like the rest of this repository.
