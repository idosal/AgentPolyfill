---
description: Let your agent watch events on your MCP servers and act when one fires, even while the session is idle. Install steps and limits for each host.
---

# Events

`mcp-events` lets your agent watch events on your MCP servers ("tell me when
a deploy fails") and act when one fires, even while the session sits idle with
nobody typing. It adds the client side of the MCP **Events** extension,
`io.modelcontextprotocol/events`
([SEP-3415](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/seps/3415-events-extension.md),
Final).

The plugins discover event types by name with `events/list`. For each watch,
the server lists the delivery modes it offers. The plugin prefers a configured,
authenticated webhook, then push (`events/stream`), then polling
(`events/poll`). Push and polling work without a relay.

The forms fill these gaps:

- **Claude Code** uses [native Events](#native-events-in-claude-code) when available. The plugin fills in webhook delivery or handles all events when the native tool is absent.
- **Codex:** no Events support for your own servers; the polyfill is a plugin.
- **T3 Code:** the plugin delivers events to the thread that set the watch.
  [T3 Code setup](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/t3/README.md).
- **Pi:** no native Events support in Pi 1.6.0; the polyfill is an extension.
- **OpenCode** supports push through automations in 2.4 and 2.5. The plugin
  uses those automations for compatible events and adds polling, signed
  webhooks and push support for schemas OpenCode skips.
- **Antigravity:** the polyfill is a plugin for the App and the CLI
  (`agy`). Checked in App 2.35.1 and CLI 1.5.17. The IDE
  documents no plugin hooks, so the forms aren't supported there, and their
  gated calls are refused.
- **Copilot CLI:** no Events support in Copilot CLI 1.0.115; the polyfill is
  a plugin holding a Copilot extension, so it needs experimental mode.
- **Hermes:** The plugin delivers webhook, push and poll events to the watching
  session. Servers configured with `events: true` use Hermes’s native webhook delivery.
- **Muse Code:** a plugin that waits for one event, wakes the terminal for an
  alert, or collects recurring notices for your next message.
  [In Muse Code](#in-muse-code).
- **Grok Bot:** a watcher on your own machine sends alerts to a webhook-only
  Grok routine. Nothing is installed on the Bot’s computer.
  [In Grok Bot](#in-grok-bot).

<Recording
  cut="events"
  alt="Claude Code watches a Cloudflare Worker. When the Worker throws a JSON parsing error, the idle session wakes and reports the error."
  caption="A Worker error wakes a Claude Code session. This demo uses a local build of Cloudflare’s MCP server with the webhook fix from cloudflare/mcp#438."
/>

## Install

::: code-group

```txt [Claude Code]
/plugin install mcp-events --marketplace idosal/AgentPolyfill
```

```bash [Codex]
codex plugin marketplace add idosal/AgentPolyfill --sparse .agents/plugins --sparse polyfills
codex plugin add mcp-events@agent-polyfill
```

```bash [Pi]
pi install git:github.com/idosal/AgentPolyfill
```

```bash [OpenCode]
opencode plugin add 'github:idosal/AgentPolyfill#main::path:polyfills/events/opencode/plugin'
```

```bash [Antigravity]
agy plugin install https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/antigravity/plugin
```

```bash [Copilot CLI]
copilot plugin marketplace add idosal/AgentPolyfill
copilot plugin install mcp-events@agent-polyfill
```

```bash [Hermes]
hermes plugins install idosal/AgentPolyfill/polyfills/events/hermes/plugin --enable
```

```bash [Muse Code]
# From the root of a clone
muse plugins marketplace add agent-polyfill "$PWD/muse-marketplace.json"
muse plugins install mcp-event-monitor@agent-polyfill
muse plugins approve mcp-event-monitor
```

```bash [Grok Bot]
# From the root of a clone, on the machine that runs the watcher
node polyfills/events/grok-bot/dist/watch.mjs init
```

:::

For webhook delivery, see [relay setup](#webhook-delivery-the-relay). The Pi command installs Apps, Events, Skills, Server Cards and Tasks together. Grok Bot also needs a routine; see [In Grok Bot](#in-grok-bot).

See [Getting started](./getting-started) for host prerequisites and configuration.

## Try it

A demo server with events is hosted for anyone to try, with no sign-in:

::: code-group

```bash [Claude Code]
claude mcp add --transport http feeds https://event-feeds.idosalomon.workers.dev/mcp
```

```bash [Codex]
codex mcp add feeds --url https://event-feeds.idosalomon.workers.dev/mcp
```

```bash [Pi]
pi mcp add feeds --url https://event-feeds.idosalomon.workers.dev/mcp
```

```jsonc [OpenCode]
{
  "mcp": { "feeds": { "type": "remote", "url": "https://event-feeds.idosalomon.workers.dev/mcp", "oauth": false } }
}
```

```bash [Antigravity]
agy mcp add feeds https://event-feeds.idosalomon.workers.dev/mcp
```

```bash [Copilot CLI]
copilot mcp add --transport=http feeds https://event-feeds.idosalomon.workers.dev/mcp
```

```yaml [Hermes]
# config.yaml in your Hermes profile
mcp_servers:
  feeds:
    url: https://event-feeds.idosalomon.workers.dev/mcp
plugins:
  entries:
    mcp-events:
      allow_gateway_injection: true
```

:::

Start your host in the same folder:

- **Claude Code:** `claude`, in a folder you trust.
- **Codex:** `codex`.
- **Pi:** `pi`. Ask "Watch for new earthquakes from the feeds server and tell
  me where each one was." Confirm the watch in Pi's dialog; stop it with
  "Stop watching the earthquakes."
- **OpenCode:** `opencode`, with that entry in the project's `opencode.json`
  or the global one. OpenCode asks you before the watch starts.
- **Antigravity:** `agy`, or the App. `agy mcp add` is in CLI 1.5.17's own
  help, not in Antigravity's docs. The App doesn't ship `agy`; there, add
  the server under Customizations > Installed > MCP Servers, or in
  `~/.gemini/config/mcp_config.json`. This demo was not checked in
  Antigravity.
- **Copilot CLI:** `copilot --experimental`. Copilot's tool prompt comes
  first, then the plugin's own question before the watch starts.
- **Hermes:** `hermes`, with the YAML above merged into your profile's
  `config.yaml`. Hermes asks you to approve the watch. The wake starts with
  `[mcp-events]`; the model reads the event and tells you what you typed.

For the button demo, ask:

> Give me a demo button and tell me what I type when I press it.

The agent makes a private button page with the server's `new_demo_button`
tool, gives you its link, and watches it. Open the link and press the button:
a few seconds later the idle session wakes by itself and answers (in Claude
Code, under a "Prompt from the mcp-events plugin" line; in OpenCode's TUI,
under `◈ mcp-events: new events`). The same server also offers `hn.comment`
(new comments in a Hacker News thread), `hn.story`, `npm.release`,
`github.release` and `usgs.earthquake`, all delivered by poll. Its source is in
[`servers/event-feeds`](https://github.com/idosal/AgentPolyfill/tree/main/servers/event-feeds).

To stop: "Stop watching the demo button."

### Or run a demo server yourself

The polyfill's [`demo/`](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/claude-code/demo)
folder holds a small Events server: a "deploys" service with a page of
buttons. It needs Node 22.18 or newer.

```bash
git clone https://github.com/idosal/AgentPolyfill
cd AgentPolyfill/polyfills/events/claude-code/demo
npm install
DEPLOYS_TOKEN=demo-token npm start
```

In another terminal, in a project folder you trust:

```bash
claude mcp add --transport http deploys http://127.0.0.1:4010/mcp --header "Authorization: Bearer demo-token"
claude
```

> Watch the deploys server. When a deploy fails, tell me why in one line.

Open http://127.0.0.1:4010/ and press **Deploy a bad commit**. A couple of
seconds later the session wakes by itself, reads the event and the deploy's
log, and tells you the cause.

<Recording
  src="/media/events-deploys.mp4"
  poster="/media/events-deploys.jpg"
  :width="960"
  :height="540"
  alt="A Claude Code session is asked to watch the demo server for failed deploys, and goes idle. On the demo's page a bad commit is deployed; the idle session wakes by itself, reads the deploy's log and names the cause."
  caption="Claude Code watches the demo server and reports a failed deployment."
/>

## From install to the first event

### In Claude Code

1. **Install.** The plugin has no settings to fill in.
2. **A folder you trust.** In a folder you have not trusted, the mod does
   nothing.
3. **Node 20 or newer, or Bun.** The mod looks on Claude Code's PATH, then
   where your login shell finds them, then where their installers put them.
   Without one, the mod shows one notice saying so, and on macOS or Linux
   `/mcp-events setup` then fetches a copy of Bun for the mod alone.
4. **An MCP server with events that Claude Code itself uses in the session:**
   added with `claude mcp add` or in a project's `.mcp.json`, approved, and
   not switched off. The mod leaves alone any server Claude Code is not using.
5. **Ask for a watch**, in plain words. In the default permission mode, the
   first time Claude uses each of the mod's tools, Claude Code asks "Do you
   want to proceed?", as for any MCP tool. An event that arrives while you are
   away waits at that question until you answer, so choose the answer that
   stops Claude Code asking again for that tool, or allow all six of the mod's
   tools up front in `~/.claude/settings.json`:

   ```json
   { "permissions": { "allow": ["mcp__mcp-events__*"] } }
   ```

6. **A server that delivers only by webhook** also needs a relay (below).
   Push and poll delivery need no relay.

### In Pi

At session start, the extension connects to configured servers that offer
Events and lists their event types in the system prompt. When Pi calls
`watch_event`, a yes/no dialog names the server, event type, filters and note
in full, and says that events will start turns. Declining starts no watch. Print
and JSON modes cannot ask, so they start no watch.

After yes, an event wakes an idle session with a message starting
`[mcp-events]`, saying it was sent by the extension, not typed by you. Pi
reads the event with `get_event` and answers. A watch belongs to that Pi
session and resumes with it; a local (stdio) watch resumes only in the same
folder. Checked in Pi 1.6.0: approval, an idle session waking, the answer
and stopping the watch.

### In OpenCode

OpenCode loads the plugin once per project folder. Its six tools use the
`mcp_events` namespace. A watch belongs to the session that requested it.

For a compatible push event, `mcp_events_watch_event` creates an OpenCode
automation using the existing MCP connection. The automation sends the
event to the session as untrusted data. Repeating the same request leaves
that automation in place. Manage it with `/automation`.

For polling, webhooks or a push schema OpenCode skips, the plugin uses its
own client. Use `mcp_events_list_watches` and `mcp_events_unwatch_event`
for these plugin watches.

When the model calls `mcp_events_watch_event`, OpenCode asks you first,
naming the server and the event type, and again before a watch is stopped.
OpenCode's shipped rules allow every action, so the plugin makes its two
actions ask by default. "Allow always" keeps your answer for that server and
event type in this project. A `deny` or `ask` rule you write wins, and with
nobody there to answer, as in a scheduled run, OpenCode refuses the question,
so no watch starts unattended. The plugin option `askByDefault: false` (or
`MCP_EVENTS_ASK_BY_DEFAULT=0`) leaves watches to OpenCode's rules alone,
under whose default a watch starts without a prompt. In OpenCode 2.4.1's TUI
the question says only "Call tool mcp_events_watch": the server and event
type are on the model's call line just above it, and "Always allow" lists
the pattern it would save. OpenCode Desktop names them in the prompt itself.

When a plugin watch fires, the session wakes with a message that starts
with `[mcp-events]`. By default it contains event IDs and the model reads
the payload with `mcp_events_get_event`. The TUI shows that
message as `◈ mcp-events: new events`. OpenCode Desktop starts the turn too,
but shows no entry for the message, so the turn appears with no visible
cause. Watches are kept on disk and resume when OpenCode next opens the
project. Checked in OpenCode 2.4.1, through its server, in its TUI and in
OpenCode Desktop: the question, an idle session waking and the answer.

### In Antigravity

A watch asks in Antigravity's approval card: the plugin's hook answers
`force_ask` with its own question, which names the event type, server,
filters and note in its first two lines. The other Events tools pass with a
ticket and then get Antigravity's usual MCP question, which allow rules can
skip. An MCP server isn't told which conversation calls it, so the plugin's
`PreToolUse` hook passes the conversation id to the call in a one-use
ticket. New events reach the conversation at its next model call, through
the plugin's `PreInvocation` hook: checked in CLI 1.5.17, though
Antigravity's plugins page doesn't list `PreInvocation` among plugin hooks.
What it adds is fixed text with a count and the plugin's own watch ids, with
no event type, server name, note or payload; the model reads the events with
`recent_events` or `get_event`. In the App, the plugin's sidecar wakes an
idle conversation with `agentapi send-message`, once you turn it on. CLI
conversations can't be woken. The IDE documents no plugin hooks, so the
forms aren't supported there, and their gated calls are refused. Checked in CLI 1.5.17: a watch approved and one
declined, and delivery at the next turn. Checked in the App with earlier
builds: an idle conversation woken by the sidecar, and a wake during a
running turn.

### In Copilot CLI

The first session after the install asks once whether the extension may have
elevated permissions ("skip tool permission prompts, register hooks").
Choose **Yes**: the plugin uses them only so its four tools that only read
run without Copilot's prompt, and so its instructions reach the session at
its start. **No** keeps the extension from loading. The servers it reads are
the ones in `~/.copilot/mcp-config.json` (what `copilot mcp add` writes) or a
trusted project's `.mcp.json` or `.github/mcp.json`, that Copilot enables for
the session.

`watch_event` and `unwatch_event` go through Copilot's tool prompt. Then the
plugin asks its own question in a Copilot dialog before a watch starts.
It names the server, the event type, the filters and the note in full, and
says that events will start turns; **Don't watch it** comes first. Copilot
can approve a call without you: in assisted mode (an LLM review, which an
organisation can make the default) or with allow-all. So the plugin asks by
default. Where nobody
can be asked (`copilot -p`), the watch is refused. `MCP_EVENTS_ASK_BY_DEFAULT=0`
turns the plugin's own question off and leaves watches to Copilot's rules
alone. Say no to either, and nothing is watched.

When an event arrives, the plugin hands the session a message with
`session.send`, as a turn Copilot marks as an automation. Its first line says
the plugin sent it, not you. Copilot reads the event with `get_event` and
answers. A watch belongs to the Copilot session that set it;
`copilot --resume` starts its watches again from their cursors. Checked in
Copilot CLI 1.0.115: a watch set through Copilot's tool prompt, an idle
session waking and the event read.

### In Hermes

Starting and stopping a watch go through Hermes's own approval, on the
session's surface: once, session, always or deny. The question shows the
whole watch, including the server, event type, filters and note. A kept
approval covers that exact watch only. Where Hermes approves without asking
(`--yolo`, `/yolo`, `hermes -z`, `approvals.mode: off`), no watch starts: a watch starts
turns later by itself, so it needs your own yes. Stopping one still goes to
Hermes. Reading events asks nothing.

An event starts a turn through `ctx.inject_message`, in the session that
set the watch. A busy session handles it after the current turn. The wake
names the watch, your server's name and event ids; it contains no text from
the server. Hermes receives it as a user message, so its first line says
that the plugin sent it. The model calls `get_event` to read the payload.

Saved watches resume from their cursors at the first session or turn after
a gateway restart. Checked in Hermes v0.23.4: the hosted button demo by poll,
and a watch and a wake through Hermes's shared gateway, which the TUI and
Desktop attach to.

### In Muse Code

Approve the plugin, including its prompt hook, and open a new trusted session.
By default it watches the public AgentPolyfill feed. Ask "Watch the publicFeed
source for the next hn.story and tell me when it arrives." With no selection file, recurring discovery checks every eligible Muse user
connection. A named selection enables only those connections. An empty selection
enables none. Discovery skips names replaced or disabled by the project and stops
if the project settings are unreadable or Muse omits the plugin data directory.

```sh
node tools/muse-grok/select-muse-sources.mjs events tickets # only tickets
node tools/muse-grok/select-muse-sources.mjs events --clear # none
node tools/muse-grok/select-muse-sources.mjs events --auto  # remove the selection file
```

For a recurring or private watch, Muse shows the server, event type and
filters with a short confirmation phrase. Type that phrase to start the
watch. The plugin can:

- **Wait for one event,** up to 30 seconds, in the current turn.
- **Wake the terminal for one alert,** through Muse’s own `monitor` tool. Keep
  the terminal open. A session started with `--disable-shell` can’t attach
  the monitor.
- **Collect recurring notices,** which arrive with your next message.

The wake carries no publisher text; Muse reads the event with the plugin’s
inbox tool. The short wait and the terminal alert need an event type that
can be polled with empty arguments.

Muse Code 1.4.25 supports short waits, recurring prompt-hook delivery and private
terminal alerts. Delivery of a private ticket to the conversation after a terminal
wake is unverified.
[Private watch recording](https://github.com/idosal/AgentPolyfill/blob/8ee83e69/docs/media/demos/muse-grok/muse-events-wake.mp4)
· [Muse Events setup and private publishers](https://github.com/idosal/AgentPolyfill/blob/main/docs/muse-grok.md#watch-an-event).

### In Grok Bot

Grok Bot gets events from a watcher you run on your own machine. Create a
webhook-only routine for your Bot, and give it an instruction such as “Report
each source, watch and ticket ID in the webhook as a short message here.”
After `init`, copy the routine’s **POST to** URL and **key** into
`~/.grok-events/routine.json`, choose your source and watch in `config.json`,
then try one alert:

```bash
node polyfills/events/grok-bot/dist/watch.mjs once
```

For continued alerts, run `follow` instead of `once`, or
`node polyfills/events/grok-bot/dist/watch.mjs login enable` to start it at
login on a Mac. The webhook carries the source, watch and event or ticket
identifiers, and a short title only if you opt in; other event fields stay on
your machine. A send whose outcome is uncertain is held for you to review.
Treat the routine URL and key as credentials.
[Grok Events SECURITY.md](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/grok-bot/SECURITY.md).

Checked in a signed-in Grok Bot: the Bot posted two separate ticket alerts
from the packaged watcher, one before and one after a restart, with one
publisher login. The tickets came from a local test publisher.
[Routine alerts recording](https://github.com/idosal/AgentPolyfill/blob/8ee83e69/docs/media/demos/muse-grok/grok-events.mp4)
· [Grok Events setup](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/grok-bot).

## What Claude can do with it

The mod gives Claude six tools. You do not call them yourself; you ask in
plain words.

| You say | Claude uses |
|---|---|
| "What can you watch on my servers?" | `list_event_types` |
| "Tell me when a high-priority ticket comes in." | `watch_event` |
| "What are you watching?" | `list_watches` |
| "Show me that last event in full." | `get_event`, `recent_events` |
| "Stop watching tickets." | `unwatch_event` |

Watches belong to the project folder and survive a restart: when you start
Claude Code there again, a watch picks up where it stopped, and events from the
meantime arrive if the server (or your relay) kept them.

If a watch's server can't be reached when a session starts, the watch starts
once the server answers. It is tried again at growing intervals, at most five
minutes apart, in every host. Asking what you can watch also names the servers
that could not be reached.

## How it works

### In Claude Code

A hooks module has no network or process of its own, so the Events client
lives in a small helper process the module starts.

- **Finding servers.** The helper reads the MCP servers Claude Code is
  configured with, and connects only to those Claude Code itself is using in
  this session. It keeps the ones that offer events.
- **Watching.** A watch is one subscription. The delivery mode follows the
  SEP's guidance for clients: webhook where a relay is set up, then push
  (`events/stream`), then poll (`events/poll`).
- **Waking Claude.** Each event is written to disk, then handed to Claude Code
  as a prompt from the plugin, which starts a turn once the session is idle.
  Claude reads it as a message from the plugin, never as your words. The
  message names the server and event type and gives the new events' ids, and
  nothing the server wrote; Claude reads what happened with `get_event`.
- **One session per project** runs the watches. If the first window closes, a
  second one on the same project takes over.
- **Nothing to watch, nothing running.** If no server offers events and
  nothing is watched, the helper exits after 20 seconds.

## Which servers it works with

On macOS, a protected MCP server can offer Codex a separate sign-in.
Ask Codex to sign in to the named server. Its form shows the server URL and
the authorization server’s origin before your browser opens. The plugin
keeps its grant in Keychain for later sessions. Ask Codex to sign out to
remove it and request revocation. This works for full plugins and bundled copies.

In Pi, servers offering Events over stdio or Streamable HTTP work with
push, poll or webhook delivery. Credentials must be in Pi's configuration;
Pi's stored sign-ins cannot be used. See [Pi's limits](#limits).

In OpenCode, every server in your OpenCode configuration that declares the
Events extension works, with push, poll or webhook delivery. A remote server
works with the headers in its OpenCode configuration. A server OpenCode signs
in to with OAuth (`opencode mcp auth`) doesn't, and the plugin never reads
OpenCode's stored credentials; `mcp_events_list_event_types` names each
server it left alone, and why. See [OpenCode's limits](#limits).

In Antigravity, the plugin connects to the servers in
`~/.gemini/config/mcp_config.json`, using any header values there
(`agy mcp add --header "Authorization: Bearer <token>" <name> <url>` writes
one). Servers that need Antigravity's own sign-in are skipped. See
[Antigravity's limits](#limits).

In Copilot CLI, servers offering Events over stdio or Streamable HTTP work
with push, poll or webhook delivery, when Copilot enables them for the
session. Credentials must be in the server's entry in `mcp-config.json`: a
header, written out or from `${VAR}`. Copilot's sign-in can't be used, and
neither can a variable Copilot strips from extensions. See
[Copilot's limits](#limits).

In Hermes, local commands and URLs with or without headers work: every
server in `mcp_servers`, or only those named in
`plugins.entries.mcp-events.settings.servers`, less `settings.skip`. The helper opens its own
connection. Servers with `events: true`, `auth: oauth`, disabled entries,
and entries that take `${VAR}` from Hermes's `.env` are left alone. Client
certificates, per-user identity headers and legacy SSE aren't supported.
`list_event_types` names each server left alone and why. The configuration
is read again at every turn and tool call.

### In Claude Code

- Servers that implement the Events extension (SEP-3415), over stdio or
  Streamable HTTP, with push, poll or webhook delivery.
- Servers that speak the form from before the standard, which advertise events
  as a top-level `events` capability instead of the extension. The mod uses
  these by default. Strictly, SEP-3415 says a client must not send `events/*`
  to a server that has not advertised the extension, so this is a step outside
  it; set `MCP_EVENTS_PRE_STANDARD=off` to keep to the SEP exactly.
- Servers that need credentials, when the credential is in the server's
  configuration: a header (including `${VAR}`), or a `headersHelper`.

It does **not** work with a server you can only reach through Claude Code's
interactive OAuth sign-in (`/mcp`), or with claude.ai connectors.

## Webhook delivery: the relay

Pi uses the shared Events relay client. A relay of your own, the public relay
(`MCP_EVENTS_RELAY=public`), or your own forwarder (`MCP_EVENTS_PUBLIC_URL`)
provides the public address. Webhook delivery needs a connection carrying
credentials. The setup command below is for Claude Code; Pi's
[relay instructions](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/pi/README.md#webhook-delivery-the-relay)
link to the shared setup and trade-offs.

OpenCode uses the same relay client: a relay of your own, the public relay
(`MCP_EVENTS_RELAY=public`), or your own forwarder (`MCP_EVENTS_PUBLIC_URL`),
set in the environment OpenCode starts in. Deliveries are taken by the
plugin's receiver inside OpenCode's server, only when signed with the watch's
secret, and only from a subscription on a connection that carries your
credentials. Checked in OpenCode 2.4.1: a webhook through the public relay
wakes a session.
[OpenCode's README](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/opencode/README.md#webhook-delivery)
points to the shared setup. In Antigravity, a webhook watch was not checked.

Copilot CLI uses the same relay: one relay serves the Claude Code, Codex and
Copilot forms. The plugin reads `~/.mcp-events/relay.json`, which the relay's
setup writes. Copilot's
[relay notes](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/copilot/README.md#webhook-delivery-the-relay)
link to the setup.

For a Hermes session watch, configure a relay or HTTPS forwarder in the
gateway environment. To reuse an existing relay settings file, set
`MCP_EVENTS_RELAY_FILE` to its path. Servers with `events: true` use
Hermes’s native webhook listener.
[Hermes setup](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/hermes/README.md#webhook-delivery).

Some servers deliver only by webhook, and a webhook needs a public https
address, which Claude Code on your machine does not have. A relay is that
address: it keeps each delivery until the mod collects it. Nothing uses a
relay until you set one up, except that a plugin which bundles Events can
name one for its own servers (below).

**Your own relay (recommended)** is a small Cloudflare Worker deployed to your
own Cloudflare account. From inside Claude Code:

```
/mcp-events:relay-setup
```

Webhook delivery through a relay needs Node 22 or newer (or Bun); push and poll
work on Node 20.

**The public relay** is off unless you turn it on by name, with
`MCP_EVENTS_RELAY=public`. Ido Salomon operates the relay.
The payloads of your webhook-delivered events pass through that server and are
stored there until the mod collects them, for about a day at most; webhooks are
signed, not encrypted, so whoever runs a relay can read them. It cannot create
or alter an event: the signing secret never leaves your machine, and the mod
checks every delivery. It is a courtesy with limits and no promise of
availability.

**A plugin's relay.** A plugin that bundles Events can name a relay its
publisher runs. Its copy uses that relay for the plugin's own servers, and
only for event types they deliver by webhook alone. Your own relay or
forwarder comes first, and so does the public relay when you turn it on.
`MCP_EVENTS_RELAY=off` turns a plugin's relay off. Each watch that goes
through it says which plugin set it up.

| Delivery | Besides you and the MCP server |
|---|---|
| Push, poll | Nobody. |
| Webhook, your own relay | Nobody else's server. It runs on your Cloudflare account. |
| Webhook, the public relay | The public relay's operator could read payloads in transit and while stored (about a day at most). It cannot forge them. |
| Webhook, a plugin's relay | Whoever runs that plugin's relay could read payloads in transit and while stored. It cannot forge them. |
| Webhook, `MCP_EVENTS_PUBLIC_URL` | Whoever runs the forwarder you pointed it at. |

## Where it runs

### In Claude Code

| | Tools | An event wakes the session |
|---|---|---|
| `claude` in a terminal | Yes | Yes |
| A session kept open by an app or the Agent SDK (streaming input) | Yes | Yes |
| `claude -p "…"` (one prompt, then exit) | Yes | No: the process ends with its turn |
| Cloud sessions (Claude Code on the web) | Not supported: the mod has to start a local process | |

Checked in Claude Code on macOS. The helper's tests also run on Linux and
Windows on every push. Not checked inside Claude Code on Linux or Windows,
in the desktop app, or in an IDE.

### In Pi

In the interactive terminal and RPC mode, for as long as the session stays
open. RPC clients relay the extension's dialogs. Print and JSON modes can
list and read events but cannot start a watch.

### In OpenCode

The plugin runs inside OpenCode's server, which loads a project's plugins
when something uses that project: the TUI (`opencode`), OpenCode Desktop, or
another client of the server (`opencode serve`). Until then a saved watch
doesn't run; events from the meantime arrive when it resumes. An event wakes
an idle session in the TUI and in OpenCode Desktop; Desktop shows no entry
for the wake itself. Checked through the server's API, in the TUI and in
OpenCode Desktop 2.4.1. CI runs the tests on Linux, macOS and Windows;
Windows was not checked beyond the tests.

### In Antigravity

In the App, the CLI (`agy`) and editors on `agy acp`. Checked in App 2.35.1
and CLI 1.5.17. Only App conversations
can be woken, and only with the sidecar on. The IDE documents no plugin
hooks, so the forms aren't supported there, and their gated calls are
refused.

### In Copilot CLI

| | Tools | An event wakes the session |
|---|---|---|
| The Copilot CLI terminal (`copilot --experimental`) | Yes | Yes |
| `copilot -p` | Yes | No: the session, and the extension with it, end with the prompt |
| `copilot --acp` (an editor driving Copilot over ACP) | No: Copilot 1.0.115 doesn't load extensions in ACP sessions | No |
| VS Code 1.147.0's Copilot harness | Yes | Yes: a message from the plugin shows, then the turn |

Checked in Copilot CLI 1.0.115 on macOS. The tests also run on Linux in CI.
Not checked on Windows. Not checked in VS Code: the plugin's own watch
question.

### In Hermes

The Python plugin runs in the gateway, where CLI, TUI, Desktop and chat-app
sessions run. The Node helper runs on the gateway's machine. The injection
grant can reach any session in that profile, including chat apps; the
plugin only wakes the session that set the watch.

Checked in Hermes Agent v0.23.4, including the shared gateway the TUI and
Desktop attach to. With Tool Search on (Hermes's default) a model may not find
the tools; `tools.tool_search.enabled: off` lists them directly. Not checked
on Windows.

## Settings

In Pi, set environment variables before starting `pi`. `MCP_EVENTS_OFF=1`
turns the extension off. It cannot detect native Events support; remove it
or use that switch when Pi supports Events itself. The full
[Pi settings table](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/pi/README.md#settings)
lists its controls.

In OpenCode, set environment variables in the environment OpenCode starts
in, or plugin options in the object form of the plugin's entry in `plugins`
(`{ "package": "…", "options": { "askByDefault": false } }`).
`MCP_EVENTS_OFF=1`, or the option `off`, turns the plugin off, and
`MCP_EVENTS_ASK_BY_DEFAULT=0`, or `askByDefault: false`, leaves watches to
OpenCode's rules alone. Turning off the plugin leaves native automations
in place. Pause or delete them with `/automation`. The full
[OpenCode settings table](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/opencode/README.md#settings)
lists its controls.

In Antigravity, `MCP_EVENTS_OFF=1` in the environment Antigravity starts in,
or `{"MCP_EVENTS_OFF": "1"}` in `~/.gemini/agentpolyfill/mcp-events/settings.json`,
turns the plugin off; so does `agy plugin disable mcp-events`. It cannot
detect native Events support: Antigravity tells plugins nothing about its MCP
client's extensions. The sidecar is turned on in
`~/.gemini/config/config.json`, as under [Install](#install). The
[Antigravity README](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/antigravity/README.md#settings-and-state)
has its settings and state.

In Copilot CLI, settings are environment variables in the environment
Copilot starts in. `MCP_EVENTS_OFF=1` turns the extension off (no tools, no
hooks); so do `/extensions manage` and
`copilot plugin disable mcp-events@agent-polyfill`.
`MCP_EVENTS_ASK_BY_DEFAULT=0` turns off the plugin's own question before a
watch, leaving watches to Copilot's rules alone. It can't detect native
Events support. The full
[Copilot settings table](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/copilot/README.md#settings)
lists its controls.

In Hermes, set the server list and injection grant in the plugin's entry in
`config.yaml`. `MCP_EVENTS_WAKES_PER_HOUR`, `MCP_EVENTS_WAKE_GAP_S` and
`MCP_EVENTS_PRE_STANDARD` go in the gateway's environment. Disable the form
with `hermes plugins disable mcp-events`. It already leaves `events: true`
servers to Hermes; there is no detection of future native poll or push support.

The table below is for Claude Code.

Environment variables, for example in the `env` block of
`~/.claude/settings.json`. None is needed to start.

| Variable | What it does |
|---|---|
| `MCP_EVENTS_OFF=1` | Disable the plugin, including webhook delivery. |
| `MCP_EVENTS_WEBHOOK_FALLBACK=1` | Enable webhook tools alongside native Events even before a relay is configured. |
| `MCP_EVENTS_RUNTIME` | What runs the helper: the full path of a Node 20+ or a Bun, or `private` for only the copy of Bun `/mcp-events setup` fetched. |
| `MCP_EVENTS_PRE_STANDARD` | Servers that advertise events only in the form from before the standard are used by default. `off` refuses servers that advertise events only in the form from before the standard, which is exactly the SEP; a comma-separated list of server names allows that form for those servers only. |
| `MCP_EVENTS_SERVERS` / `MCP_EVENTS_SKIP` | Only these server names, or never these (comma-separated). |
| `MCP_EVENTS_SOURCES` | Which Claude Code configuration scopes to read: `project,local,user` (default all three). |
| `MCP_EVENTS_CONFIG` | A servers file of your own instead of Claude Code's configuration, outside the project folder and its repository. |
| `MCP_EVENTS_BATCH_MS` | How long the helper waits after an event before handing it over, so a burst arrives as one prompt. Default 1000. |
| `MCP_EVENTS_WAKE_GAP_S` | The least time between two wakes that one watch starts, in seconds. Default 60; 0 for none. |
| `MCP_EVENTS_WAKES_PER_HOUR` | How many times events may wake a session in an hour before waking stops until you send a message. Default 30; 0 for no limit. |
| `MCP_EVENTS_WAKE_VALUES=1` | Put a few short fields of each event's payload into the message that wakes the session. Off by default: it puts text a server wrote into a prompt. |
| `MCP_EVENTS_MIN_POLL_MS` | The least time between two polls of one watch. Default 1000. |
| `MCP_EVENTS_RELAY=public` | Use the public relay for webhook delivery when you have no relay of your own. Off by default. |
| `MCP_EVENTS_RELAY=off` | Use no public relay and no relay a plugin names. Your own relay, if you set one up, is still used. |
| `MCP_EVENTS_RELAY_URL`, `MCP_EVENTS_RELAY_ACCESS_KEY` | Your own relay, instead of `~/.mcp-events/relay.json`. |
| `MCP_EVENTS_PUBLIC_URL` | A public https forwarder of your own to the helper's local receiver, instead of a relay. |
| `MCP_EVENTS_STATE` | Where watches and events are kept. Default: the plugin's data folder. |

## Limits

### In Claude Code

- **No interactive OAuth**, as above.
- **It needs an open session.** Nothing starts Claude Code when an event
  arrives. With a relay, webhook events wait for your next session (for up to a
  week on your own relay, a day on the public one).
- **Events wake a session only so often.** A watch can start a wake at most
  once a minute, and a session is woken at most 30 times in an hour; after that
  it is told once that events are waiting, and is not woken again until you
  send a message. Nothing is dropped.
- **A second connection.** The helper opens its own connection to each server
  that offers events, so a local (stdio) server runs twice.
- **Webhook needs credentials.** Webhook delivery is used only for a server
  whose configuration carries a header or a `headersHelper`.
- **Delivery is at least once.** After a crash at the wrong moment an event can
  show twice.
- **Sizes.** One event is at most 256 KiB, one answer from a remote server
  4 MiB, one session's stored events 64 MiB.
- **Managed machines.** Where your organisation sets an MCP allow or deny
  policy that the mod can see, it connects to nothing.
- **The mod API is new.** It still gains and changes parts between releases,
  which can break the mod until it is updated.

### In Pi

- **Its own connection.** The extension cannot send requests over Pi's MCP
  connection, so a local (stdio) server runs twice. Events needs protocol
  revision 2026-07-28; Pi 1.6.0's own client stops at 2025-11-25.
- **No sign-in through Pi.** OAuth and `auth.provider` servers are out of
  reach, and the extension says so. An `Authorization` header in `mcp.json`
  works, written out or using `${VARIABLE}` or `!command`. The extension
  never reads Pi's stored credentials.
- **An open session and limited wakes.** Nothing starts Pi when it is closed.
  By default a watch wakes at most once a minute, and a session at most 30
  times an hour. Past that it is told once, and waits until you write.
- **Reload for later servers.** Servers are read at session start; one
  another extension registers later is reached after `/reload`.
- **Off with Pi's MCP support.** With `--no-mcp`, `-builtin:mcp` in the
  extension settings, or a replacement MCP extension, Events stands down too.

### In OpenCode

- **A separate connection for discovery and fallback.** Listing all event
  types or starting a plugin watch can start a local server twice. The plugin
  never reads credentials saved by `opencode mcp auth`.
- **Separate management.** OpenCode owns native push automations. Plugin
  settings for wake frequency, storage and payloads apply to plugin watches
  only. Existing plugin watches keep their cursors after an upgrade. Avoid
  overlapping manual automations or Console watches for the same events.
- **Watches resume when OpenCode opens the project**, not when its server
  starts. Events from the meantime aren't lost.
- **A plugin wake reaches the model as a user message.** OpenCode stores it as
  synthetic, but sends it in the user's role; its first line says it was
  sent by the plugin, not typed by you.
- **Limited wakes.** By default a watch wakes at most once a minute, and a
  session at most 30 times an hour. Past that it is told once, and waits
  until you write.
- **A watch's note and filter are plain text.** One holding a control or
  hidden character, a note over 500 characters or `arguments` over 2,000 is
  refused, and the model is told to write it again.
- **The plugin keeps its own "Allow always".** Taking a saved approval back
  in OpenCode doesn't take it back from the plugin; an `ask` rule does. An
  `allow` rule you write doesn't skip the question by itself, since the
  plugin can't tell it from OpenCode's default.

### In Antigravity

- **Wakes only in the App.** Only App conversations can be woken, and only
  with the sidecar on. CLI conversations get new events at their next model
  call, through the plugin's `PreInvocation` hook, which Antigravity's
  plugins page doesn't list among plugin hooks.
- **After a restart.** A watch restarts when its conversation next calls the
  plugin: a resumed CLI conversation gets the events it missed.
- **No sign-in through Antigravity.** Servers behind Antigravity's own
  sign-in can't be reached.
- **Not checked yet:** a webhook watch and the feeds demo. Whether
  `--dangerously-skip-permissions` also skips the watch's `force_ask` hasn't
  been checked.
- **Not in the IDE.** The IDE documents no plugin hooks, so the forms aren't
  supported there, and their gated calls are refused.

### In Copilot CLI

- **Experimental mode only.** Copilot loads extensions only in experimental
  mode, and its extension API may change in any release. Tested on 1.0.115.
- **No sign-in through Copilot.** Servers you sign in to through Copilot
  (`/mcp auth`, OAuth) are out of reach. A header in `mcp-config.json` works,
  written out or from `${VARIABLE}`, except variables Copilot strips from
  extensions. The extension never reads Copilot's stored credentials.
- **Its own connection.** The extension can't send `events/*` over Copilot's
  connection, so a local (stdio) server runs twice.
- **Only the servers Copilot enables.** Servers a plugin brings,
  `--additional-mcp-config` and the built-in GitHub server are listed as
  unavailable. A server you switch off with `/mcp disable` stops its watches
  until a session has it again.
- **An open session and limited wakes.** Nothing starts Copilot when an
  event arrives; `copilot --resume` picks watches up from their cursors. By
  default a watch wakes at most once a minute, and a session at most 30
  times an hour. Past that it is told once, and waits until you write.
- **No watches or wakes in `copilot -p`, and no wakes in `copilot --acp`.**
  `-p` has nobody to answer the plugin's question, so a watch is refused, and
  the session ends with the prompt. `--acp` loads no extensions.

### In Hermes

- **Its own connection.** A local server runs twice. Hermes's OAuth sign-in
  and secrets from `.env` are out of reach.
- **A wake is a user message.** Its `[mcp-events]` prefix identifies the
  plugin. Hooks can't tell who started a turn, so another plugin's turn can
  count as you writing and end the wake pause early.
- **A broad injection grant.** `allow_gateway_injection` covers the whole
  profile, chat apps included; the plugin wakes only the watch's session.
- **Watches resume at the first session or turn,** not at gateway startup.
  Configuration changes take effect at the next turn or tool call, not at
  `/reload-mcp` itself.
- **Limited wakes.** A watch wakes at most once a minute, a session 30 times
  an hour, then one notice and a pause. `recent_events` lists what waited.
  After a crash, an event can be announced twice or not at all; it stays stored.
- **No new watches in YOLO.** `--yolo`, `/yolo`, `hermes -z` and `approvals.mode: off`
  refuse new watches, and so does a plugin that can't tell. Unattended approve
  modes still approve them. Telling uses Hermes's unpublished gate test.
- **Not tested on Windows.**

## Security

### In Claude Code

An event is data from a server you configured. What the server sent reaches
Claude only as a tool result, when Claude reads it with `get_event` or
`recent_events`. The message that wakes the session carries nothing the server
wrote: only which watch has new events, how many, and their ids. Receiving an
event gives Claude no permission it did not already have: what Claude does
next goes through Claude Code's own permission mode, rules and hooks. An event
arrives without anyone asking, so in a session that approves actions without
asking, a server you watch can set work in motion, as often as the wake limit
allows.

The mod connects only to servers Claude Code itself uses, verifies every
webhook itself (Standard Webhooks signatures, a five-minute window, no
replays), holds no OAuth grant, and listens only on the loopback address behind
a token.

How it is checked:

- **Conformance.** Every client-side rule of SEP-3415, clause by clause, with
  the code and the test for each. The upstream conformance suite's Events
  client scenarios (an unmerged pull request) pass 17 of 17, as run on 0.5.0.
- **Property-based tests** over what a server, a relay or anyone on the wire
  sends first reaches.
- **A formal model** of delivery and of waking, in Quint and in TLA+:
  simulated, and model-checked with TLC to small, stated bounds. TLC checks the
  model, not the code, and says nothing past its bounds.

The full account, including what it does not protect against:
[`SECURITY.md`](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/claude-code/SECURITY.md).

### In Pi

Pi runs tools without asking unless a permission extension asks. Events adds
its own question before each watch; that does not grant extra permission for
what Pi does next. The tools carry `readOnlyHint` annotations so permission
extensions can distinguish reads from changes. The wake reaches the model
in the user's turn, so its first line identifies the extension. Event payloads
are read as tool results. See
[Pi's SECURITY.md](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/pi/SECURITY.md).

The shared client's clause table applies in Pi. The Events scenarios in
conformance PR #541 pass 17 of 17 with the shared client as Pi runs it. End
to end through real Pi, 11 pass, none fail and 6 cannot be evaluated because
Pi's own client also connects to the suite's server. See
[Pi's conformance report](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/pi/docs/conformance.md).

### In OpenCode

Starting or stopping a watch is put to OpenCode's permission rules, and
asked about by default. The plugin never answers a prompt and never turns
anything into `allow`. Receiving an event grants nothing, but OpenCode's
shipped default allows the model's other actions, so what it does after a
wake isn't asked about unless your rules say so. Native automation prompts
include event data marked as untrusted. By default a plugin wake carries
event IDs and the model reads payloads with `mcp_events_get_event` or
`mcp_events_recent_events`. The plugin verifies webhooks, caps its own
wakes and never reads OpenCode's stored credentials.
See [OpenCode's SECURITY.md](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/opencode/SECURITY.md).

The shared client's clause table applies in OpenCode: the form bundles that
client unchanged (with `MCP_EVENTS_PRE_STANDARD=off`, 80 clauses met and 6
not applicable). The upstream suite's Events scenarios were run against that
client in the Claude Code and Codex forms, not through OpenCode. The form's
own tests run it in OpenCode 2.4.1: listing, poll, push and webhook delivery, a wake with no
payload, a watch resumed after a restart, and the permission question.
Separate tests compare native delivery with standalone and bundled installs
on OpenCode 2.4.1 and 2.5.1. See
[OpenCode's conformance report](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/opencode/docs/conformance.md).
Checked in OpenCode 2.4.1: AgentPolyfill's event-feeds server by poll, and a
webhook through the public relay, each wake an idle session.

### In Antigravity

A watch asks in Antigravity's approval card, through the plugin's
`force_ask`, and nothing is auto-approved. The other Events tools pass with a
ticket and then get Antigravity's usual MCP question, which allow rules can
skip. The plugin reads `~/.gemini/config/mcp_config.json`, which
can hold API keys in headers, to connect to your servers, and never logs or
shows those values. It never opens `~/.gemini/antigravity/mcp_oauth_tokens.json`
or any sign-in store, and writes only its own folder,
`~/.gemini/agentpolyfill/mcp-events/`. See
[Antigravity's SECURITY.md](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/antigravity/SECURITY.md)
and its [conformance page](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/antigravity/docs/conformance.md).
By default Antigravity asks before any MCP tool: in the App, its card; the
interactive CLI starts in auto mode, where an MCP tool call still asks; and
headless `agy -p` reports `request-review` and denies a call nobody answers.
In CLI 1.5.17 a `PreToolUse` hook that fails makes the call fail. Whether
`--dangerously-skip-permissions` also skips `force_ask` hasn't been checked.
The Events scenarios in conformance PR #541 (suite at `c8625de`) pass 17 of
17 checks, through the form's MCP server and its ticket hook.

### In Copilot CLI

What a server sent reaches Copilot only as a tool result, when Copilot reads
it with `get_event` or `recent_events`. The wake carries nothing the server
wrote, and goes in as an automation turn, which Copilot gives no human
authority. `watch_event` and `unwatch_event` go through Copilot's tool
prompt, and then the plugin's own question in a Copilot dialog, because
Copilot's prompt may be answered without you: by an LLM review in
"assisted" mode, which an organisation can make the default, or by
allow-all. Where nobody can be asked (`copilot -p`), a watch is refused.
`MCP_EVENTS_ASK_BY_DEFAULT=0` leaves watches to Copilot's rules alone. Once
you grant it elevated permissions, the extension skips the prompt only for
its four tools that only read. It uses only the servers Copilot enables for
the session, lets go of one you switch off, and never reads Copilot's stored
credentials. In a session that allows tools without asking
(`--allow-all-tools`, `--yolo`), a server you watch can set work in motion,
as often as the wake limit allows. See
[Copilot's SECURITY.md](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/copilot/SECURITY.md).

The shared client's clause table applies in Copilot. The Events scenarios in
conformance PR #541 pass 17 of 17, end to end through the bundled extension.
hookbench's reference server passes 7 of 7, and this repository's
event-feeds 3 of 3. See
[Copilot's conformance report](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/copilot/docs/conformance.md).

### In Hermes

A watch goes through Hermes's approval, keyed by the whole watch, and none
starts where Hermes approves without asking. The wake
contains nothing the server wrote; payloads reach the model as tool results,
marked with their server. What the model does next uses Hermes's ordinary
approvals. In YOLO or `approvals.mode: off`, an event from a watch started
before can lead to actions without a prompt. Only the session that set the watch is woken, and only
servers named in the plugin's settings are used. The plugin reads no stored
credentials. See [Hermes's SECURITY.md](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/hermes/SECURITY.md).

The [conformance record](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/hermes/docs/conformance.md)
covers the shared client and Hermes's wake and approval rules. The upstream
suite passed all 14 applicable checks through the helper; webhook checks
were unverified, not violated, because Hermes owns that delivery. hookbench's
reference server passes 6 of 6 through Hermes.

## The mod's own runtime

The helper is JavaScript, so it needs Node or Bun, and Claude Code comes with
neither. On a machine with none, `/mcp-events setup` fetches one:

- **Only when you ask, and only after you say yes.** The command counts only
  when you type it at the prompt, or send it from your own Remote Control.
  Claude Code's own dialog then asks whether to download; "Not now" is the first
  answer.
- **What is fetched:** one fixed Bun release, for macOS or Linux, arm64 or x64,
  from that release's page on GitHub, over HTTPS only.
- **Checked before it is installed:** its SHA-256 must equal the one written in
  the mod's source, copied from the release's own checksum file. A download that
  does not match is deleted.
- **Where it goes:** a `runtime` folder in the plugin's data folder, used for
  this mod's helper and nothing else. `/mcp-events setup remove` deletes it.

**Not checked as one sequence.** The download, the check and the unpacking
each have tests; the download itself has not been checked from this mod.

## Native Events in Claude Code

To try [Claude Code’s Events beta](https://code.claude.com/docs/en/mcp#mcp-events)
in an eligible terminal session, start Claude Code 2.1.345 or later with
`CLAUDE_CODE_EXPERIMENTAL_MCP_EVENTS=1 claude`.

At startup the plugin checks whether the session offers `McpEvents`. If the
tool is available, Claude handles push and polling. With no webhook configuration
the plugin stays idle, skips the setup prompt and starts no helper. If the
tool is unavailable, the plugin offers all three delivery methods, even if
the beta flag is set.

A configured relay or public callback URL keeps webhook delivery available,
including for a bundled server with its own relay. Set
`MCP_EVENTS_WEBHOOK_FALLBACK=1` to enable the webhook tools before configuring
delivery. You still need a public endpoint to receive events. The plugin lists
only events that require webhooks. Claude handles events with multiple delivery
methods if they support push or polling.

Saved push and poll watches stay paused with their cursors intact. Ask Claude
to recreate those watches with its native tool.

Set `MCP_EVENTS_OFF=1` to disable the plugin completely in either mode.

## In T3 Code

[T3 Code](https://github.com/pingdotgg/t3code) runs Codex and Claude Code for
you, and neither of their Events forms can wake one of its threads: the Codex
plugin's wake runs a turn the thread doesn't show, and the Claude Code mod's
helper ends when T3 Code closes the session. So Events has a form of its own
there, [`mcp-events-t3`](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/t3), for **Codex threads
only**:

- It's an MCP server you add to Codex (see [Getting started](./getting-started#t3-code)).
  T3 Code tells it which thread it serves (`T3CODE_THREAD_ID`).
- A watcher it starts runs the watches, and outlives the agent's sessions and
  T3 Code itself. It ends by itself when no thread has a watch.
- An event wakes the thread through T3 Code's own `t3 thread send`. The turn
  runs in the thread's permission mode; the message says it's from the
  polyfill, and T3 Code adds that it came through T3 Code's tools.
- Checked in T3 Code 0.1.11: with T3 Code stopped entirely when the event
  arrives, the thread wakes and reads the event once T3 Code is back.

Claude Code threads can't use it: T3 Code doesn't tell Claude Code's servers
which thread they serve. Not checked: the approval prompt for `watch_event`
in a thread whose mode asks.

## More

On GitHub, in [`polyfills/events/claude-code`](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/claude-code):

- [`README.md`](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/claude-code/README.md): the full guide, the mod's own runtime, development.
- [`docs/conformance.md`](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/claude-code/docs/conformance.md): every client-side rule of SEP-3415, with the code and the test for each.
- [`model/`](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/claude-code/model/README.md): the formal model, what it found, and what it shows within its bounds.
- [`docs/sign-in.md`](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/claude-code/docs/sign-in.md): servers that need credentials, and why interactive OAuth is out of reach.
- [`docs/performance.md`](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/events/claude-code/docs/performance.md): what it costs to run.
