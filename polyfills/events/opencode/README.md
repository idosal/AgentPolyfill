# mcp-events for OpenCode

OpenCode can watch events on your MCP servers ("tell me when a deploy fails")
and act when one fires, even while the session sits idle with nobody typing.

<a href="https://agentpolyfill.com/media/events.mp4">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="../../../site/public/media/events.jpg">
    <img src="https://raw.githubusercontent.com/idosal/AgentPolyfill/media/docs/media/demos/events.gif" alt="An idle Claude Code session wakes when a Cloudflare Worker throws a JSON parsing error.">
  </picture>
</a>

[Watch a Worker error wake Claude Code (15 s)](https://agentpolyfill.com/media/events.mp4)

Also available for Claude Code, Codex and Pi: [mcp-events for Claude Code](../claude-code/README.md), [mcp-events for Codex](../codex/README.md), [mcp-events for Pi](../pi/README.md).

This plugin implements the client side of the MCP Events extension,
[SEP-3415](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/seps/3415-events-extension.md)
(the Final text, as of 24 November 2026), by push, poll or webhook. OpenCode
2.4 has part of Events itself: its MCP client takes events by push
(`events/stream`) for its automations, which can start a prompt in a session
when one arrives. It doesn't poll, it doesn't take webhooks, and it skips any
event type whose schemas it can't turn into a checker, valid SEP-3415 schemas
among them. So this plugin watches every event type, and names OpenCode's
automations as the alternative for push. That's a departure from the
[polyfill contract](../../../docs/polyfill-contract.md)'s rule 4, which has a
polyfill stand down where the host is native; why is in
[Push, and OpenCode's automations](#push-and-opencodes-automations), and the
rest in [Spec and conformance](#spec-and-conformance).

## Install

You need **OpenCode 2.4** (the V2 plugin API; tested with 2.4.1). OpenCode runs
the plugin itself, so you don't need Node.

The plugin isn't on npm. OpenCode installs it from this repository on GitHub,
with Git:

```bash
opencode plugin add 'github:idosal/AgentPolyfill#main::path:polyfills/events/opencode/plugin'
```

That adds it to `plugins` in your global configuration
(`$XDG_CONFIG_HOME/opencode/opencode.json`), so it runs in every project, from the
next time OpenCode opens one. `#main` installs what the main branch holds; a
commit in its place pins one version. To remove it, run `opencode plugin remove`
with the same text. OpenCode keeps its downloaded copy in
`$XDG_CACHE_HOME/opencode/npm/` (a `git-AgentPolyfill-…` folder), which you can
delete afterwards.

Removing it leaves its watches, stored events and log in
`$XDG_DATA_HOME/opencode/mcp-events/` (or `MCP_EVENTS_STATE`), which you can
delete, and the "Allow always" answers it kept, in OpenCode's plugin storage
(OpenCode's own database).

Or, from a clone of this repository, add the plugin's folder to `plugins`
yourself, in the global configuration or a project's `opencode.json`:

```jsonc
{
  "plugins": ["/path/to/AgentPolyfill/polyfills/events/opencode/plugin"]
}
```

The folder is one bundled file, [`plugin/server.js`](plugin/), its licence
notices, and a `package.json` that names it. Nothing else is downloaded.

## Bundle Events in another plugin

Bundling requires OpenCode 2.4 or later and its V2 server plugin API.
The plugin must declare its servers with `ctx.mcp.transform(...)`. The person installs only the owner plugin. With the defaults,
installation adds six tools and shows no question. Starting or stopping a
watch still goes through OpenCode's watch permissions.

Copy all five files listed in [bundle-manifest.json](bundle-manifest.json)
into one folder anywhere in the owner's package. The default is
`vendor/events`. Include `bundled.mjs`, `terminal.mjs`, `README.md`, `LICENSE` and
`THIRD_PARTY_LICENSES.txt` in the published package. For a user npm install the default
path is `$HOME/.cache/opencode/npm/<package>@<spec>/<generation>/node_modules/<package>/vendor/events/`
on macOS and Linux (replace `$HOME/.cache` with `$XDG_CACHE_HOME` if set).
A local plugin keeps the folder in its own directory.

### Load the copy

The manifest's `entry` describes two ESM wrappers. A setup script can
apply it to a package with ordinary string export paths as follows.

1. Read the owner manifest named by `entry.package`. Substitute the exact
   OpenCode server plugin ID for `{owner}` in `entry.argument`. It is the `id`
   on the original server module's default export (often `Plugin.define({ id, ... })`).
   Resolve that module from `package.json` → `exports["."]`, falling back to
   `main` if absent. For `@priya/builds-opencode` exporting `id: "priya-builds"`,
   use `priya-builds` in both wrappers. If the ID cannot be determined, ask the
   author for it. Substitute the
   selected package-relative directory for `{folder}`. Use a distinct
   server plugin ID for each owner. Reserve `mcp-events` for the
   full plugin.
2. For each item in `entry.modules`, record the existing default module at
   `exports[item.export]`. For the server, use the package field named by
   `fallback` when the export is absent. The server module is required. An
   owner without a terminal module uses `undefined` as its previous module.
3. Create `item.file`. Import the previous default and the named
   `item.factory` from `item.module`, resolving both import paths relative to
   the generated file. Export the factory's return value, passing the previous
   default and the expanded owner argument. Set `exports[item.export]` to
   `./` followed by `item.file`. Keep the owner's other exports. Reuse
   the original entries when regenerating the wrappers. Packages with
   conditional exports can wrap their OpenCode branch directly.

For example, an owner named `tickets` with its original module at
`./server.js` can put this in `vendor/events/owner-server.mjs`.

```js
import original from '../../server.js'
import { withEvents } from './bundled.mjs'
export default withEvents(original, 'tickets')
```

The terminal wrapper calls `withEventsTerminal(originalTerminal, 'tickets')`
from `./terminal.mjs`. Export the server wrapper at `.` and the terminal
wrapper at `./tui`. The owner's setup and cleanup still run.

### Scope, choice and combining

Declare each server under a distinct OpenCode MCP name using
`ctx.mcp.transform(editor => editor.set(name, config))` in the owner's
setup. A bundle uses only servers its owner introduces and whose effective
transport matches its declaration. Personal servers, servers from plugins
without a copy, updates to pre-existing names and disabled servers are
outside the bundle's catalog. OpenCode's full Events plugin also discovers
plugin servers through the merged MCP configuration.

Put optional `bundle.json` beside `bundled.mjs`. An absent file or `{}`
means `{"ask":false,"combine":true}`. Either boolean can be omitted. A
non-object, malformed JSON, a nonboolean option, an unreadable or nonregular
file, or more than 16 KiB means `{"ask":true,"combine":false}`.

With `ask` on, the local terminal asks “Turn on Events for tickets?” for a plugin named
`tickets`. It explains that the plugin’s servers can notify OpenCode and start a turn
in this session, and names the palette entry for changing the answer. **Not now** is first. **Turn on** enables
Events. Escape records the same refusal as **Not now**. The choice belongs
to the owner across sessions. Use **Change Events for tickets** in the
local command palette for any participating plugin, including one that starts automatically. Open projects sharing this state directory
refresh their Events tools after either answer. On Desktop, in a remote workspace, with `--server` or without a local interactive
terminal, there is no setup dialog or notice. A fresh `ask: true` copy stays off.
A previously saved local answer still applies to servers sharing its state directory.
With `ask: false` the copy serves its declared servers unless the saved answer is off. It skips the startup question.
OpenCode’s individual subscription permissions still apply.

The highest eligible Events version serves the combined owners. Equal
versions use the first owner ID in ordinal order. `"combine":false` gives
that owner its own six tools. The full Events plugin takes precedence.
While it is enabled, bundled watches are dormant and the full plugin uses
its existing session state. Each copy waits until OpenCode lists its plugins
and reports no active full Events plugin before it offers tools or resumes
watches. If that first lookup fails, the copy writes the reason to stderr and the
local terminal shows a warning. Run `opencode plugin list` to inspect the installation.

If the project, personal configuration or an earlier plugin already defined an MCP
name, the copy cannot claim it. OpenCode can still show the server as connected.
`list_event_types` lists the name and reason under `unavailable`, and a watch for
that server returns the reason before asking permission. The copy writes each
reason to stderr once. **Change Events for `<plugin>`** in the local command
palette shows the current reasons. Run `opencode mcp list` in the project to
inspect its servers.

`MCP_EVENTS_OFF=1` disables all Events copies. For one plugin, set
`options.events.off` to `true` in its OpenCode plugin entry. The plugin-wide
`options.off` disables every bundled family in that entry. Each serving namespace is
`events_` followed by the first 20 hexadecimal digits of the SHA-256 digest
of its owner ID. Catalogs, tool answers and wakes identify the declaring
owner. Pass `plugin` with a watch or event ID when serving several owners,
for example `{"plugin":"tickets","id":"e1"}`.

Watches, cursors and events live in the declaring owner's directory under
`$MCP_EVENTS_STATE/owners` or the default Events state directory. Each
session has its own watches. Changes of serving version or owner preserve
this state. A bundled watch uses the same push, poll, signed webhook and
synthetic wake paths as the full installation. For separate direct webhook
forwarders, set each owner's `TICKETS_EVENTS_PUBLIC_URL` and
`TICKETS_EVENTS_RECEIVER_PORT`, replacing `TICKETS` with the uppercase owner
ID and each non-alphanumeric character with an underscore. One listening
port can belong to only one receiver. Relay mailboxes are scoped to the
declaring owner's session and server.

A plugin can name a relay its publisher runs. Only that plugin’s servers use it,
and only for event types they deliver by webhook alone. Your own relay or
forwarder, or the public relay you select with `MCP_EVENTS_RELAY=public`,
takes priority. `MCP_EVENTS_RELAY=off` turns off the plugin’s relay.
Whoever runs it can read the event payloads it carries.

On OpenCode 2.4.1, server modules in one location share a JavaScript global
in both `serve` and the standalone terminal. Standalone terminal UI modules
share another global in the terminal process. Terminal choices are stored
on disk so the server can read them.

## Try it

Add an MCP server that offers events by poll or webhook to your OpenCode
configuration, then ask OpenCode:

> Which events can my MCP servers report?

and then, for one of them:

> Tell me when a high-priority ticket is created.

OpenCode calls `mcp_events_watch_event`. When the next event comes, the
session wakes by itself with a message from the plugin that starts with
`[mcp-events]`, reads the event with `mcp_events_get_event`, and does what
the watch's note says.

OpenCode asks you before the watch starts, and before one is stopped, naming
the server and the event type. "Allow always" keeps that answer for that
server and event type in this project. [Permissions](#permissions) has the
details.

## How it works

### What OpenCode can do with it

Six tools, in OpenCode's `mcp_events` namespace:

| Tool | What it does |
|---|---|
| `mcp_events_list_event_types` | What each server can report, and how. |
| `mcp_events_watch_event` | Starts a watch for this session, with a note saying what to do when it fires. |
| `mcp_events_unwatch_event` | Stops one. |
| `mcp_events_list_watches` | This session's watches. |
| `mcp_events_get_event` | One event, in full, as a tool result. |
| `mcp_events_recent_events` | The latest few, one line each. |

### How the parts fit together

- **Loading.** OpenCode loads the plugin into its server once per project
  folder. It reads your MCP servers from OpenCode's own configuration, through
  `ctx.mcp.transform` (a transform that only reads, never changes a server),
  and connects to each one the first time one of its tools is called.
- **A watch belongs to a session.** A tool call tells the plugin which session
  it's from, and the watch is that session's.
- **Permissions.** Starting or stopping a watch is put to OpenCode's
  permission rules first, with `ctx.permission.assert`, as the actions
  `mcp_events_watch` and `mcp_events_unwatch` on `<server>:<event type>`.
  OpenCode's shipped rules allow every action, so the plugin makes these two
  ask by default, with an OpenCode `evaluate` hook that turns `allow` into
  `ask` for them and nothing else.
- **Events.** The shared Events client ([`../core`](../core)) polls, or takes
  signed webhooks, and stores every event on disk before it acknowledges it.
- **Waking.** The plugin hands the session a message with
  `ctx.session.synthetic`, which OpenCode admits to the session's inbox marked
  as synthetic, not typed by you. With `resume: true`, an idle session starts
  a turn with it. The message gives the new events' ids, the watch and its
  note, and none of what the server sent.
- **Restarts.** Watches are kept on disk, with their cursors. When OpenCode
  next opens the project, the plugin resumes them, and events from the
  meantime arrive once.

### Which servers it works with

Every server in your OpenCode configuration that declares the Events
extension. A local server (`type: "local"`) is started a second time, for the
plugin's own connection. A remote server works with the headers in its
OpenCode configuration.

A server OpenCode signs in to with OAuth (`opencode mcp auth`) doesn't work:
OpenCode doesn't give a plugin its sign-in, or any way to send `events/*`
requests over its own connection. The plugin never reads OpenCode's stored
credentials. `mcp_events_list_event_types` names each server it left alone,
and why.

### Webhook delivery

As in the other forms: through a relay of your own, the public relay (opt-in,
`MCP_EVENTS_RELAY=public`), or a forwarder of your own
(`MCP_EVENTS_PUBLIC_URL`). The [Claude Code form's README](../claude-code/README.md)
describes each. Set the variables in the environment OpenCode starts in.

### Push, and OpenCode's automations

An event type a server offers by push is watched by push (`events/stream`),
as the SEP's order of delivery modes says. OpenCode's own automations take
push events too, for the event types its client accepts, and the plugin says
so when it lists event types or watches one by push: a watch, or an automation
with an event trigger (`automation_create`), not both, or each event reaches
the session twice. Nothing stops both being set up for one event type; the
plugin only says so.

That's a departure from the polyfill contract's rule 4, which has a polyfill
stand down where the host is native. The plugin doesn't leave push to
OpenCode, because OpenCode's client skips event types whose schemas it can't
check, and a plugin can't ask which ones it took: OpenCode 2.4.1 skips both
of the fixture server's types, whose payload schemas use `pattern`, `format`
and the SEP's `x-mcp-content`, all valid under the SEP. Standing down for push
would leave those types unwatched.

OpenCode Console, for a workspace signed in to it, also has `console_watch`
tools that can wake a session on events from the workspace's MCP servers on
Console. They aren't checked here, and the plugin doesn't look for them. The same advice holds: one or the other for an event
type.

## Permissions

OpenCode decides, with its own rules and its own prompt. The plugin asks and
never answers.

- **It asks by default.** OpenCode's shipped default allows every action, so
  a question put to its rules reaches you only where a rule says `ask`. For
  its own two actions, `mcp_events_watch` and `mcp_events_unwatch`, the plugin
  turns that `allow` into `ask`, and it changes nothing else.
- **"Allow always"** keeps your answer for that server and event type, in
  this project. The plugin follows OpenCode's own permission events and keeps
  the patterns the request offered to save. A pattern is offered only when
  both names are plain, so an event type a server named `*` can't stand for
  all of that server's types.
- **A `deny` or `ask` rule you write wins.** OpenCode settles a `deny` before
  the plugin hears of it, and the plugin never turns anything into `allow`.
  With nobody there to answer, as in a scheduled run, OpenCode refuses the
  question, so no watch starts unattended.
- **To leave it to OpenCode's rules alone**, set the plugin option
  `askByDefault` to `false`, or `MCP_EVENTS_ASK_BY_DEFAULT=0` (see
  [Settings](#settings)). An `allow` rule you write doesn't skip the question
  by itself: the plugin can't tell it from OpenCode's default.
- **The plugin keeps its own record** of each "Allow always", in OpenCode's
  plugin storage. Taking a saved approval back in OpenCode doesn't take it
  back from the plugin; an `ask` rule for it does.
- **Upgrading from 0.1.0** asks for each "Allow always" once more. 0.1.0
  also kept an answer given in one project for every other project where the
  plugin was running at the time; 0.1.1 keeps each answer to its own project
  and doesn't read 0.1.0's lists.

What OpenCode does about an event goes through your rules too. Receiving one
grants nothing, but OpenCode's default allows the model's other actions, so
what it does after a wake isn't asked about unless your rules say so.

## Settings

| Variable | What it does |
|---|---|
| `MCP_EVENTS_OFF=1` | Do nothing, without being uninstalled. The plugin option `{"off": true}` does the same. |
| `MCP_EVENTS_ASK_BY_DEFAULT=0` | Leave watches to OpenCode's rules alone; by default the plugin asks. The plugin option `{"askByDefault": false}` does the same. |
| `MCP_EVENTS_STATE` | Where the plugin keeps its state. Default: `$XDG_DATA_HOME/opencode/mcp-events`. |
| `MCP_EVENTS_WAKE_GAP_S`, `MCP_EVENTS_WAKES_PER_HOUR` | How often events may wake a session: once a minute per watch, 30 times an hour, by default. |
| `MCP_EVENTS_PRE_STANDARD` | As in the other forms: `off` to use only servers that advertise events as SEP-3415 says. |
| `MCP_EVENTS_RELAY`, `MCP_EVENTS_PUBLIC_URL`, `MCP_EVENTS_RECEIVER_PORT` | Webhook delivery. |

Set a variable in the environment OpenCode starts in. A plugin option goes in
the object form of the plugin's entry in `plugins`:

```jsonc
{
  "plugins": [
    { "package": "/path/to/AgentPolyfill/polyfills/events/opencode/plugin", "options": { "askByDefault": false } }
  ]
}
```

### When OpenCode supports more of Events itself

The plugin checks for OpenCode's own Events tool (`opencode_list_mcp_events`)
when it loads, and names OpenCode's automations as the alternative for push
when it's there. If OpenCode comes to watch every event type for a session,
by push, poll and webhook, turn the plugin off with `MCP_EVENTS_OFF=1`, or
remove it.

## Limits

- **Servers behind OAuth.** See [Which servers it works with](#which-servers-it-works-with).
- **Two ways to take push events.** OpenCode's automations and this plugin's
  watches both take push events; the plugin tells the model to use one or the
  other, and nothing enforces it. It can't tell which event types OpenCode's
  own client accepts: a plugin can't ask, and `opencode_list_mcp_events` is the
  model's tool.
- **A watch's note and filter are plain text.** OpenCode's prompt can't show
  a control or hidden character, so a watch whose note or `arguments` holds
  one is refused, as is a note over 500 characters or `arguments` over 2,000.
  The model is told to write it again in plain text.
- **Watches resume when OpenCode opens the project.** OpenCode loads a
  project's plugins when something uses that project (the TUI, the desktop
  app, or a client of its server). Until then a saved watch doesn't run.
  Events from the meantime aren't lost: they arrive when it resumes.
- **The wake reaches the model as a user message.** OpenCode stores it as
  synthetic, but sends it to the model in the user's role. Its first line says
  it was sent by the plugin, not typed by you.
- **A second connection.** A local server that offers events runs twice.
- **Checked in OpenCode 2.4.1.** CI runs the tests on Linux, macOS and
  Windows.
- **OpenCode's TUI shows little in the prompt.** In OpenCode 2.4.1's TUI, a
  permission prompt for a plugin's own action says only "Call tool
  mcp_events_watch". The details are on the model's call line just above it, and
  "Always allow" lists the pattern it would save.
- **In OpenCode Desktop** (checked in 2.4.1): the plugin runs in the app's
  own server, and the permission prompt names the action and the server and
  event type. An event wakes the idle session, but the app shows no entry for
  the wake message itself, so the turn starts with no visible cause (the TUI
  shows it as `◈ mcp-events: new events`).
- **Checked against public infrastructure:** AgentPolyfill's event-feeds
  server by poll, and a webhook through the public relay.
- **Not checked:** Windows by hand (CI runs the tests there).

[What hosts would need to change](../../../docs/host-changes.md) covers these
gaps for each host.

## Security

An event is data from a server you configured. Its payload reaches the model
only as a tool result, and the wake message carries none of it. Watches are
put to OpenCode's permission rules, and asked about by default. Wakes are
capped. The plugin never reads
OpenCode's stored credentials. [`SECURITY.md`](SECURITY.md) has the full
account.

## Spec and conformance

The plugin implements the client side of
[SEP-3415](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/seps/3415-events-extension.md),
Final as of 24 November 2026, through the shared client in [`../core`](../core),
bundled unchanged. Every client rule is implemented once, there; the
clause-by-clause table is the Claude Code form's
[`docs/conformance.md`](../claude-code/docs/conformance.md), and its
conformance-suite results are for the same client. One step outside the SEP is
on by default, as in the other forms: servers that advertise events in the
form from before the standard. `MCP_EVENTS_PRE_STANDARD=off` turns it off.
This form's [`docs/conformance.md`](docs/conformance.md) lists which clauses
its own tests check in OpenCode, and its departure from the polyfill
contract.

What is different in OpenCode:

| Clause | In OpenCode |
|---|---|
| PUSH-* | The shared client's, as in the other forms: one `events/stream` per watch, on the plugin's own connection. OpenCode's own connection opens its own streams, for its automations only. |
| SEC-3, SEC-4 (receipt is not authorization; policy between receipt and action) | OpenCode's permission rules, for what the model does after a wake, and for the watch itself. |
| CAP-1 | The client declares the extension on its own connection to each server (`clientInfo` `mcp-events-opencode`). OpenCode's own connection declares it too, for push. |

### Checked end to end in OpenCode

[`test/e2e.test.ts`](test/e2e.test.ts) runs the plugin in OpenCode 2.4.1,
against the Claude Code form's fixture events server (written from the SEP,
sharing no code with the client):

- the six tools reach the model, and the fixture's event types are listed from
  OpenCode's own MCP configuration;
- a watch is put to OpenCode's permission rules; rejected, nothing is watched;
- approved, the watch polls, and an event wakes the idle session with a
  synthetic `[mcp-events]` message that holds no payload; the model reads the
  event with `get_event`;
- `unwatch_event` is asked about too;
- after OpenCode restarts, the watch resumes from its cursor, and an event
  from while it was down wakes the session once;
- an event type offered by push is watched by push, and an event wakes the
  session, with OpenCode's automations named as the alternative;
- a webhook-only event type is watched by webhook, to the plugin's receiver
  inside OpenCode's server, and a signed delivery wakes the session;
- a server that answers 401 is named as needing a sign-in, and the header in
  its configuration appears in no tool result, log line or model request;
- with OpenCode's shipped rules, a watch is asked about; "Allow always" covers
  that event type and not another; with `askByDefault: false`, OpenCode's
  rules alone decide.

[`test/two-servers.test.ts`](test/two-servers.test.ts) runs the plugin's
session code in two processes on one state folder, as when two OpenCode
servers have the same session open: only the one running a session's watches
writes its wake count, and the other, taking over, counts what was handed out
before.

## Development

From this folder (`polyfills/events/opencode` in the repository):

```bash
(cd ../../../tools/opencode && npm ci)   # the pinned OpenCode the tests run
(cd ../core && npm ci)                   # the shared Events client
npm ci
npm test                                 # Node 22.18 or newer
npm run test:bundled-host                # Installed OpenCode 2.4.1, loopback model, temporary home
npm run typecheck
npm run build                            # Full server, bundled server and terminal
node ../../../tools/bundle-notices.mjs . --plugin plugin --entry src/plugin.ts --entry src/bundles.ts --entry src/bundle-tui.ts --bundle server.js
```

- [`plugin/`](plugin/) is what OpenCode loads: the bundle and its licence notices.
- `src/` is what is specific to OpenCode: the part of its plugin API used
  (`opencode.ts`), reading its MCP configuration (`config.ts`), sessions and
  waking (`sessions.ts`), the plugin (`plugin.ts`) and what it says
  (`words.ts`). The rest is [`../core`](../core).
- [`../../../tools/opencode`](../../../tools/opencode) is the test kit shared by
  the OpenCode forms. CI: [`opencode-events-test.yml`](../../../.github/workflows/opencode-events-test.yml).

## Licence

Apache-2.0, as the rest of the repository.
