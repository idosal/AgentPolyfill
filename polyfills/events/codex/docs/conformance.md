# SEP-3415 client conformance, in Codex

The Codex Events adapter 0.4.4 implements the Final text of SEP-3415 with
the [shared client](../../core). The [clause table](../../claude-code/docs/conformance.md)
covers 86 client clauses. With `MCP_EVENTS_PRE_STANDARD=off`, 80 apply and
6 are inapplicable. The default has two documented exceptions, CAP-2 and
CAP-4, for servers that use the earlier capability declaration.

## Client behavior

| Clauses | Client behavior |
|---|---|
| LIST-1, DM-1 | events/list read; delivery modes as listed |
| CAP-2, CAP-4 | no `events/*` to a server that has not advertised the extension, with the earlier form off |
| CAP-2 (exception) | the earlier form used by default, as in Claude Code |
| PUSH-1, STATE-1, DEDUP-1 | one `events/stream` per watch; the client's own registry; dedup by eventId |
| PUSH-2 | unwatch cancels the stream (`notifications/cancelled` on stdio) |
| POLL-1, POLL-2, POLL-5 | polled at the recommended interval, with the cursor passed back |
| STATE-1, PUSH-11 | after a restart, resumed from the saved cursor; what came meanwhile arrives once |
| WH-1, WH-12, RX-1, RX-7 | a fresh `whsec_` secret per subscription; only signed deliveries taken, stored before 2xx; https except on loopback for tests |
| SEC-1, SEC-2 | payloads reach the model only as tool results; the wake message carries no server text |
| PUSH-14 | a subscription the server ends is removed, and the session told |
| RH-1, RH-4 | `Mcp-Name` and `Mcp-Param-*` on Streamable HTTP |
| WH-7, WH-11 | webhook only on an authenticated connection; `events/unsubscribe` with name, arguments and url |

## Different in Codex

| Clause | In Codex |
|---|---|
| SEC-3 ("Receipt of an event does NOT constitute authorization to act") | The wake is a message in the conversation, and what Codex does next goes through its approval policy as for any message. `watch_event` and `unwatch_event` are not marked read-only, so Codex's approval (or its auto-review) is asked before each; the four reading tools are marked read-only (`readOnlyHint`), which Codex runs without asking. |
| SEC-4 (policy evaluation between receipt and action) | Codex's own: approval policy, sandbox, `approvals_reviewer`. The plugin adds none. |
| SEC-5 (the client owns all subscription state) | Per Codex session, in `$CODEX_HOME/mcp-events/threads/<session id>/` (watches and cursors) and `sessions/<session id>/` (events), private to the user. |
| STATE-1 across a restart | A closed session's watches resume from their cursors the next time Codex calls one of this plugin's tools in that session (Codex starts a resumed session's MCP servers then). The README says so under Limits. |
| CAP-1 | The client declares the extension on its own connection to each server (`clientInfo` `mcp-events-codex`). Codex's own connection is not used: Codex has no way for a plugin to send `events/*` over it. |

### Bundled copies

On Codex 0.172.0 an active bundle uses the same SEP-3415 client and six
tools. Full and bundled copies can use a verified plugin Streamable HTTP
transport with static headers or credentials supplied to the helper. Plugin
HTTP credentials exclude helper settings and owner-specific receiver settings.
Servers that require a Codex-held sign-in are skipped. Its client name is `<owner>-events` (CAP-1). Its watches and events
belong to an owner and a thread under `bundled-events/<owner>@<marketplace>/` (SEC-5).
Its wake identifies the tool namespace for those event IDs. An inactive
bundle creates no watch and makes no Events requests. A bundle with `ask`
enabled can list tools before consent. It makes its first upstream request
only after the person chooses Turn on in a Codex form or runs the installed
helper with `--choice on`. In a new session a saved off excludes the owner
from separate and combined service, regardless of `ask`. A combined namespace
identifies the declaring owner in its answers and wake messages. Each
declaring owner keeps its client identity, watches, cursors, stored events
and wake budget when the serving plugin changes.

With claim-aware copies (0.4.0 or later) in one private local Codex home, at most one
helper serves each declaring plugin in each thread. The key in
`$CODEX_HOME/events-claims/` combines the thread UUID with a digest of
`<owner>@<marketplace>`. Election gives the preferred copy the first
attempt. A fallback can claim its own verified owner after 250 ms. A live
holder excludes every other copy even when their inventories disagree.
Separate threads can use the same owner. Closing the helper releases its
claims. Later launches recover stale claims.

A trusted SessionStart hook can bind the thread before the first Events call.
Without the hook, the call supplies the thread ID. Codex 0.172.0 can retain
a fallback in the startup catalog. Its presence grants no access to the
owner's upstreams or state. A full plugin or the off switch suppresses all
bundled service. The existing wake model does not model owner claims.

## Upstream scenarios

The external suite needs the Events scenarios from
[conformance PR 541](https://github.com/modelcontextprotocol/conformance/pull/541)
at revision `c8625de3118c2d5dc0561696cddeb0baaf124f2c` and its installed
dependencies. Set `MCP_CONFORMANCE_SUITE_DIR` to that checkout.
`npm run conformance` covers the client and `npm run conformance:helper`
covers the packaged helper. Both support `MCP_CONFORMANCE_OUTPUT_DIR`.
