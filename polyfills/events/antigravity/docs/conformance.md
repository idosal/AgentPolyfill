# MCP Events conformance in Antigravity

This adapter implements the client side of SEP-3415, Final as of 24 November 2026. The [shared clause table](../../claude-code/docs/conformance.md) covers negotiation, push, poll, webhook delivery, cursors and replay.

Antigravity CLI 1.5.25 supplies plugin server identities. Eligible personal and plugin servers use the same capability negotiation, conversation tickets and watch approval. A disabled or removed plugin loses its connection and its active watches stop listening.

Set `MCP_EVENTS_PRE_STANDARD=off` for strict CAP-2 and CAP-4 behavior. The default also accepts the earlier top-level Events capability. SEC-3 and SEC-4 depend on Antigravity’s permission policy.

The invocation hook sends a count and opaque watch identifiers. Event types, notes, notices and payloads are available through the MCP tools. Idle wakes require the App sidecar. The App and CLI bind calls to a conversation through a one-use ticket. The IDE lacks the required hooks.

## Bundled service

Antigravity CLI 1.5.25 accepts the manifest's eager tools, lifecycle hooks
and App sidecar declaration. The elected copy uses the shared Events client
and the full adapter's watch gate. The declaring plugin and conversation
identify the stored watch, replay cursor and event spool. A change of serving
copy preserves those identifiers.

Tool discovery precedes conversation identification. Combined copies use a
host-scoped claim to select the advertised tools. When shared claims are
unavailable, each permitted copy advertises its own tools. Each call needs
a conversation ticket, and one process serves each publisher per conversation.
Consent uses the native
tool approval card in an identifiable interactive CLI. Antigravity exposes
no distinct callback for refusal or dismissal. Both outcomes leave service
off. When approval is required and there is no saved answer, the App
`SessionStart` hook sends the on and off commands once in
`metadata.user_markdown` with an empty system message. The server
identifies an App transport by a `PLUGIN_DATA` directory directly under
`~/.gemini/antigravity/plugin_data`. This identification and the App's
display of the notice are unconfirmed in a live session. App service for
a plugin that requires approval needs a saved on and an App conversation
ticket. An unattended CLI cannot use that approval. With either default,
a saved off also excludes the plugin from combined service. App idle delivery
requires the declaring publisher's enabled sidecar. CLI delivery waits for
the next model call. The IDE cannot issue the required ticket.

The optional external client suite requires an Events conformance checkout
with its dependencies installed. Set `MCP_CONFORMANCE_SUITE_DIR` to that
checkout and run `npm run conformance`. The scenarios cover absent Events
capability, poll, push and webhook delivery.
[Upstream suite revision](../../codex/docs/conformance.md#upstream-scenarios)
