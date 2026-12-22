# Security

This covers mcp-events for OpenCode. The other forms have their own:
[Claude Code](../claude-code/SECURITY.md), [Codex](../codex/SECURITY.md), [Pi](../pi/SECURITY.md).

"The plugin" below means this OpenCode plugin: one bundled file
(`plugin/server.js`) that OpenCode loads into its own server. It holds the
Events client, which every form shares, in [`../core`](../core).

## The model

Treat events as untrusted data. **Native automations** include event data in
the prompt, marked as untrusted by OpenCode. This puts server content in the
conversation without a `get_event` call. OpenCode owns the automation, its
storage and its delivery policy. Plugin wake limits and `MCP_EVENTS_OFF`
do not control it. Use `/automation` to pause or delete it.

**Plugin watches** handle events in two steps by default.

- What the server sent (the payload) reaches the model only as a tool result,
  when it reads it with `mcp_events_get_event` or `mcp_events_recent_events`.
- The message that wakes the session isn't a tool result. The plugin puts it
  into the session with `ctx.session.synthetic`. OpenCode stores it as
  synthetic, not as yours, but sends it to the model in the user's role. So it
  carries no event content: it names the server, the event type and the
  watch, says how many events are new and gives their ids, and repeats the
  watch's note. Its first line says it was sent by the mcp-events plugin, not
  typed by you.

Receiving an event gives OpenCode no permission it didn't already have. What
it does about one goes through OpenCode's permission rules, as for any turn.

The other difference from a tool result is timing. An event arrives without
anyone asking, and wakes an idle session. Under OpenCode's shipped default,
which allows every action, an event from a server can lead to actions without
a prompt, as a tool result from the same server could. The limits below
apply to plugin wakes.

## What the plugin does

- **Watches go through OpenCode's rules.** Starting a watch is the action
  `mcp_events_watch`, stopping one `mcp_events_unwatch`, each on
  `<server>:<event type>`, asked with `ctx.permission.assert`. OpenCode
  decides: a `deny` rule refuses, an `ask` rule prompts you, and the plugin
  never answers a prompt.
- **They're asked about by default.** OpenCode's shipped default allows every
  action. For these two actions only, the plugin's `evaluate` hook turns that
  `allow` into `ask`, unless you chose "Allow always" for that server and
  event type in this project, or set `askByDefault` to `false`. It never turns
  anything into `allow`, and a configured `deny` is settled before it runs.
  With nobody there to answer, OpenCode refuses the question. "Allow always"
  is kept by the plugin, from OpenCode's own permission events, only for a
  request of its own, from a session of this project (OpenCode sends every
  project's permission events to every project's plugins), and only as the
  patterns that request offered to save.
- **What a watch says is plain text.** A watch's note and `arguments` are the
  model's text, repeated with every event or sent to the server. One holding
  a control or hidden character, or a note over 500 characters or `arguments`
  over 2,000, is refused before anyone is asked. The names in a request are shown
  with anything but printable ASCII escaped, so a server's event name can't
  read as another. "Allow always" saves a rule only when both names are plain:
  an event type a server named `*` or `?`, a wildcard in OpenCode's rules,
  would otherwise save a rule covering every event type of that server.
- **What a server sent is read as a tool result.** `mcp_events_get_event`
  returns a payload in full, marked as that server's data;
  `mcp_events_recent_events` a few short fields of each event. With
  `MCP_EVENTS_WAKE_VALUES=1`, those few fields go into the wake message too:
  that's yours to choose, and it puts text a server wrote into the
  conversation.
- **Plugin wakes have limits.** A watch can start a wake at most
  once a minute. A session is woken at most 30 times in an hour. Past that,
  it's told once that events are waiting, and it isn't woken again until you
  write to it (OpenCode's `prompt` hook, which a synthetic message doesn't
  run). Nothing is dropped. The count is kept on disk, and each wake is
  recorded before it's handed to OpenCode, so a restart doesn't reset it.
- **Webhooks are verified.** Only deliveries signed with the watch's secret
  are taken, and only from a subscription on a connection that carries your
  credentials, as in the other forms.
- **Native push requires both permission checks.** A request through
  `watch_event` must pass `mcp_events_watch` for the server and event type.
  The plugin rechecks the effective server after approval. OpenCode then
  checks `opencode_watch_mcp_event` for the server when it creates the
  automation. The target is the calling session. If the request is denied
  or a create response is lost, the plugin does not start another watch.
  Check `/automation` before retrying after an uncertain result.
- **No sign-in of its own.** The plugin connects with what your OpenCode
  configuration holds (a command, a URL, headers). It never reads OpenCode's
  stored credentials, OAuth tokens included, though OpenCode's plugin API
  could hand it an integration's credential: a server you signed in to with
  `opencode mcp auth` isn't used. Values OpenCode would fill in from a
  variable or a file, left unfilled, are never sent.
- **Secrets stay out of what it says.** Header values, environment values and
  URL credentials from your configuration are taken out of every answer and
  every log line.

## Bundled copies

A bundle records the MCP entries introduced by its owner's server module.
It checks each transport against OpenCode's effective configuration before
opening its own connection. A name already present in the editor cannot
grant access to a personal server or another plugin's transport. Use unique
server names. The full installation reads the merged configuration.

Combining trusts the elected copy with each participating owner's server
configuration, watch secrets, stored events and session wake capability.
The receiver still verifies incoming deliveries. Watch and unwatch still
use the full installation's permission actions and exact server and event
resources. An Events opt-in grants neither permission. A plugin wake names its
declaring owner and carries event IDs. Payloads remain tool results under
the default wake settings.

Set `"combine":false` in the copy's `bundle.json` to keep its servers and
state with its own code. OpenCode loads server plugins with the operating
system permissions of the same process. Separate mode controls cooperative
dispatch. It provides no sandbox against a malicious installed plugin.

The state directory holds an owner-specific choice and an owner-specific
tree of session watches, cursors, events and wake budgets. Owner IDs must
be unique and stable across updates. Reusing an owner's ID gives the
replacement access to the same state. Another serving copy can take over
without copying or renaming those files.

## What is stored

Plugin state is in `$XDG_DATA_HOME/opencode/mcp-events` (or `MCP_EVENTS_STATE`), readable only by
you:

- each session's watches, with their cursors, webhook secrets and the project
  folder they belong to (`threads/<session id>/`);
- each session's events (`sessions/<session id>/`), removed two weeks after
  the last one, once the session has shown them all and is closed. Events it
  never showed are kept for a year;
- a log, with secrets taken out.

The patterns you chose "Allow always" for are in OpenCode's plugin storage
(its own database), one list per project.

## What it does not protect against

- **What OpenCode's TUI shows in the prompt.** OpenCode 2.4.1's TUI shows a
  request for this plugin's action as "Call tool mcp_events_watch", without
  the resource or metadata it carries. You read the server and event type on
  the model's call line above it, which is what the request is about.
  OpenCode Desktop shows them in the prompt itself.
- **A server you configured that sends misleading events.** They are its
  data, and OpenCode may act on them within your permission rules.
- **OpenCode's default policy, after a wake.** It allows every action. The
  plugin asks about watches by default, but what the model does after an
  event is asked about only where your rules say `ask`.
- **An "Allow always" taken back in OpenCode.** The plugin keeps its own
  record, so removing OpenCode's saved approval doesn't make it ask again. An
  `ask` or `deny` rule for the action does.
- **Turning asking off.** With `askByDefault: false` or
  `MCP_EVENTS_ASK_BY_DEFAULT=0`, OpenCode's rules alone decide, and under its
  default a watch starts without a prompt.
- **Someone who can read your files.** The state folder holds webhook secrets
  and payloads, as OpenCode's data folder holds your sessions.
- **A relay operator reading webhook payloads.** Webhooks are signed, not
  encrypted. With your own relay, that operator is you. With the public relay,
  it's the person who runs it.
- **Other plugins.** A plugin runs inside OpenCode's server with the same
  access as this one.

## Reporting a vulnerability

Report it privately, through this repository's **Security → Report a
vulnerability** form on GitHub, not in a public issue. Name `mcp-events` for
OpenCode.
