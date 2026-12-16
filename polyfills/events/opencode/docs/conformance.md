# SEP-3415 client conformance, in OpenCode

How this client (the OpenCode form of mcp-events, 0.2.2) stands against the
**Final** text of SEP-3415 (`seps/3415-events-extension.md` in
`modelcontextprotocol/modelcontextprotocol`, as fetched on 24 November 2026),
the same revision as the Claude Code and Codex forms.

**Every rule the SEP puts on a client is implemented once, in the shared
client ([`../../core`](../../core)), which this form bundles unchanged.** The
clause-by-clause table, with the code and the test for each of the 86
client-side clauses, is the Claude Code form's
[`docs/conformance.md`](../../claude-code/docs/conformance.md). Its tests and
its result in the upstream conformance suite (17 of 17 Events client
scenarios) are for that same client. These results cover plugin delivery.
OpenCode's own automation client is tested separately.

With `MCP_EVENTS_PRE_STANDARD=off`, the shared client meets 80 clauses and
6 are inapplicable. With default settings it meets 78, has documented
exceptions for CAP-2 and CAP-4, and 6 are inapplicable.

What this file adds: which rules this form's own tests check end to end, in a
real OpenCode, and what is different in OpenCode.

## Checked end to end in this form

[`test/e2e.test.ts`](../test/e2e.test.ts) runs the bundled plugin in OpenCode
2.4.1, against the Claude Code form's fixture events server (written from the
SEP, sharing no code with the client).

| Clauses | What | Test |
|---|---|---|
| LIST-1, DM-1 | events/list read; delivery modes as listed | "lists the fixture server's event types" |
| POLL-1, POLL-2 | polled, with the cursor passed back; an event wakes the session | "approved, it watches; an event then wakes the idle session" |
| PUSH-1 | one plugin stream for an event type OpenCode omits | "a push event type omitted by OpenCode" |
| WH-1, RX-1, RX-7 | a webhook subscription with its own secret; only signed deliveries taken, by the plugin's receiver inside OpenCode's server; http only on loopback for tests | "a webhook-only event type is watched by webhook" |
| STATE-1, PUSH-11 | after OpenCode restarts, resumed from the saved cursor; what came meanwhile arrives once | "a watch resumes from its cursor" |
| SEC-1, SEC-2 | payloads reach the model only as tool results (`get_event`); the wake message carries no server text | "approved, it watches…" (the wake holds no payload) |
| SEC-3 | receipt is not authorization: watches are put to OpenCode's permission rules, and ask by default | "a watch is put to OpenCode's permission rules", "asks by default" |
| (sign-in) | a server that needs a sign-in this client can't do is named, and its configured header never shows | "a server that needs a sign-in" |

Also checked in OpenCode 2.4.1: AgentPolyfill's public event-feeds server by
poll, and a webhook through the public relay, each waking an idle session;
and, against the fixture server, an event waking a session in OpenCode's TUI
and in OpenCode Desktop.

## Plugin delivery in OpenCode

| Clause | In OpenCode |
|---|---|
| SEC-3 ("Receipt of an event does NOT constitute authorization to act") | The wake is a synthetic message (`ctx.session.synthetic`), and what OpenCode does next goes through its permission rules as for any turn. Starting or stopping a watch is put to those rules (`mcp_events_watch`, `mcp_events_unwatch`) and asks by default: OpenCode's shipped rules allow every action, so the plugin turns `allow` into `ask` for these two actions unless the person chose "Allow always" for that server and event type, or set `askByDefault: false`. |
| SEC-4 (policy evaluation between receipt and action) | OpenCode's own permission rules. The plugin adds none beyond its own two actions. |
| SEC-5 (the client owns all subscription state) | Per OpenCode session, in `$XDG_DATA_HOME/opencode/mcp-events/threads/<session id>/` (watches, cursors, the project folder) and `sessions/<session id>/` (events), private to the user. |
| STATE-1 across a restart | A session's watches resume when OpenCode next loads that project's plugins, which it does when something uses the project. The README says so under Limits. |
| CAP-1 | The client declares the extension on its own connection to each server (`clientInfo` `mcp-events-opencode`). OpenCode's own connection declares it too, for its automations. |

## Native push and rule 4 of the polyfill contract

[`test/native-host.test.ts`](../test/native-host.test.ts) runs the OpenCode
2.4.1 and 2.5.1 CLIs with a scripted model and a separate stdio MCP server.
The control has no plugin installed. It lists push types and creates a
session automation through OpenCode's own tools.

The standalone and bundled cases call `watch_event` twice with the same
filters. They check for a single upstream stream, one wake for the matching
event and no wake for the filtered event. They then request a poll-only
event on the same server. The permission test allows the plugin request and
declines the native watch. Neither client should start delivery.

The plugin retains existing watches, handles schemas the host omits,
and supports replay age limits, polling and webhooks. OpenCode delivers
native payloads in prompts marked as untrusted. The plugin's payload and
storage guarantees above apply to plugin watches only.

OpenCode Console, for a signed-in workspace, has `console_watch` tools that can
also wake a session on events of the workspace's MCP servers on Console. They
aren't checked here; the plugin doesn't look for them.

## Bundled owners

OpenCode 2.4.1 supports owner-scoped Events in a V2 plugin. The elected
copy uses the same Events client and delivery code as the full plugin.
Each declaring owner has separate state and a separate wake budget for
each session. A change of serving copy preserves its watches, cursors and
events. The wake identifies the declaring owner and the tool to read the
event. OpenCode admits it as synthetic input with queued delivery and
`resume: true`.

The local terminal offers a preference for every participating plugin and asks at startup only when the plugin requests it. The
server owns the watch permission request. This separation also applies
in standalone terminal mode, where the local server and terminal run in
different processes. An unattended session can use an already approved
owner. With no answer, an automatic copy can serve and an opt-in copy stays off. A saved refusal excludes the owner from combined and separate service.

## The upstream conformance suite

Run against the shared client in the Claude Code and Codex forms
(`npm run conformance` there); this form bundles that client unchanged and
adds no Events protocol code of its own.
