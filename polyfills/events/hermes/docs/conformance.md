# Events client conformance for Hermes

mcp-events 0.4.1 implements the Final text of SEP-3415 through the
[shared Events client](../../core). With `MCP_EVENTS_PRE_STANDARD=off`,
80 client clauses apply and six are inapplicable. The default compatibility
mode has two exceptions, CAP-2 and CAP-4. The [clause table](../../claude-code/docs/conformance.md)
describes negotiation, delivery and subscription state.

## Hermes integration

| Clauses | Behavior in Hermes 0.23.6 |
|---|---|
| CAP-1, CAP-2, CAP-4 | The helper negotiates its own connection. Eligible profile and enabled portable package servers use the same grant and capability checks. A server with `events: true` stays with Hermes. |
| LIST-1, DM-1 | The client lists event types with their advertised delivery modes. |
| PUSH-1, PUSH-2, STATE-1, DEDUP-1 | Each push watch has one stream. Unwatch cancels it. The client records event IDs to suppress duplicates. |
| POLL-1, POLL-2, POLL-5 | The client uses the recommended polling interval and returns the server's cursor. |
| WH-11, RX-1, RX-7 | The webhook client verifies the callback, accepts signed occurrences and unsubscribes when the watch ends. |
| STATE-1, PUSH-11, PUSH-14 | Saved watches resume from their cursor after a session opens or a turn starts. Server termination removes the watch and notifies its session. |
| RH-1, RH-4 | Streamable HTTP requests carry `Mcp-Name` and `Mcp-Param-*` routing headers. |
| SEC-1, SEC-2 | Server payloads reach the model as tool results. Wakes use the watch ID, the host's server label, event IDs and the user's approved note. |
| SEC-3, SEC-4 | Starting and stopping watches require Hermes approval. A retained approval covers the exact watch and server definition. A mode that approves without asking cannot start a watch. |
| SEC-5 | Subscription state belongs to the Hermes session. The helper checks current server grants before a wake. Package withdrawal retires the old connection during an idle session. |

## Bundled service

In Hermes 0.23.6 the full client can discover eligible portable package
servers. A bundled client restricts the same discovery to its registered
owner. An enabled full client or the Events off switch suppresses bundled
service. Servers with native Events remain with Hermes in both modes.

For SEC-1 through SEC-5, each bundled watch uses its declaring owner's
grants, approval key, private state and session-keyed injection route.
Consent to enable an owner and approval of a specific watch are separate
decisions. The elected copy hands off the existing watch cursor and event
history when leadership changes. A bundle runs only where it can wake a
session. The protocol negotiation and transport rules in the table also
apply to bundled connections.
