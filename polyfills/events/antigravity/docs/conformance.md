# MCP Events conformance in Antigravity

This adapter implements the client side of SEP-3415, Final as of 24 November 2026. The [shared clause table](../../claude-code/docs/conformance.md) covers negotiation, push, poll, webhook delivery, cursors and replay.

Antigravity CLI 1.5.25 supplies plugin server identities. Eligible personal and plugin servers use the same capability negotiation, conversation tickets and watch approval. A disabled or removed plugin loses its connection and its active watches stop listening.

Set `MCP_EVENTS_PRE_STANDARD=off` for strict CAP-2 and CAP-4 behavior. The default also accepts the earlier top-level Events capability. SEC-3 and SEC-4 depend on Antigravity’s permission policy.

The invocation hook sends a count and opaque watch identifiers. Event types, notes, notices and payloads are available through the MCP tools. Idle wakes require the App sidecar. The App and CLI bind calls to a conversation through a one-use ticket. The IDE lacks the required hooks.
