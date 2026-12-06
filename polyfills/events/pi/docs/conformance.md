# SEP-3415 client conformance in Pi

Events 0.2.1 supports Pi 1.6.0. The full and bundled entry points use the
same SEP-3415 client. With `MCP_EVENTS_PRE_STANDARD=off`, the shared
clause inventory records 80 met and six inapplicable client requirements.
Default compatibility also accepts a pre-standard declaration for CAP-2 and
CAP-4. [Shared client conformance](../../claude-code/docs/conformance.md)

| Requirement | Pi behavior |
|---|---|
| CAP-1, RH-1 | Each eligible upstream has a separate Events connection. The client advertises Events and negotiates the required revision. Pi's own connection supports up to 2025-11-25 and retains any Pi-managed OAuth grant. |
| LIST-1 | The session receives the event catalog. Bundled tools identify the declaring plugin. |
| PUSH-1, POLL-1, STATE-1 | Confirmed watches receive events while the session is open. An event wakes an idle session or schedules a follow-up turn in a busy one. Resuming the session resumes saved watches at their cursors. |
| SEC-1, SEC-2 | Wake messages carry IDs and counts by default. Tools return payloads as server data. |
| SEC-3, SEC-4 | An event grants no authority for subsequent actions. Pi and installed permission extensions govern tool calls. |
| SEC-5 | A native confirmation shows the server, event, filters, note and wake behavior before each new watch. The client keeps subscription state under the session ID. Bundled state also belongs to the declaring package. |

## Bundled service

The full extension takes precedence at startup and on later registration.
Pi hides the bundled tools and the bundled runtimes close before the full
extension connects. A consent decision applies to one installed package.
The highest eligible Events version
serves combined owners. An owner that disables combining serves itself.
Changing the serving copy preserves the owner's watches, read position and
events. All owners share the session's wake cap. Stored events remain readable
through their declaring plugin after a change in the serving copy.

## Protocol limits

A local stdio watch resumes only with the same transport identity, including
the working directory. Pi-managed credentials cannot be used by a separate
Events connection. Webhook subscriptions require authenticated transport and
a relay or forwarder. The public relay requires explicit configuration.

The upstream Events scenarios cover absent capability, push, poll and
webhooks. Six assertions are not independently attributable to Events in a
Pi session that also opens its native connection. These cover routing headers,
Base64 encoding and list-change negotiation and delivery.
[Upstream scenarios](https://github.com/modelcontextprotocol/conformance/pull/541)
