# Security

This document describes the security boundary and storage model of **MCP Events for Muse** (`polyfills/events/muse/`).

## Credential boundaries & storage

- **Separated keys:** `READER_KEY` (stored in Muse's private connector credential field) authorizes `POST /mcp` only. Operator endpoints (`/oauth/start`, `/admin/servers`, `DELETE /admin/servers/*`, `/admin/delivery/retry`, `/admin/delivery/accept`) require a distinct `ADMIN_KEY` (the Worker refuses requests with `503` if both keys are identical or shorter than 32 characters). Both keys are stored as encrypted Cloudflare Worker secrets and mirrored locally in `~/.muse-events-worker.json` (mode `0600`).
- **No credentials in the Muse hook:** `scripts/muse-hook.sh` runs in Muse's cloud VM with no bearer token or secret. It polls `GET /wake`, which returns `204` when idle or `200` with a random 32-hex signal when a batch is offered. The signal carries no event payload, watch name, count, or credential and cannot authorize `read_batch` or `ack_batch`.
- **Public `/wake` opt-in:** Wake signals are disabled by default (`MUSE_WAKE_SIGNALS` unset or `0`). Enabling them (`npm run setup -- wake-on`) lets anyone who knows the Worker URL observe when the inbox is offering a batch (timing metadata only). Run `npm run setup -- wake-off` to disable `/wake` without stopping watches.
- **Upstream credentials:** Static servers configured with `add-server` are stored in the encrypted `UPSTREAM_SERVERS` Worker secret. `setup.mjs` scopes local static entries to the saved Worker URL and verifies Wrangler's active deployment version (`x-muse-worker-version` vs `wrangler deployments status`) before uploading `UPSTREAM_SERVERS`. Servers connected via `npm run setup -- login` store their OAuth `access_token`, optional `refresh_token`, `client_id`, `token_endpoint`, and `requested_scope` in the Worker's private Durable Object SQLite database on your Cloudflare account.
- **No cross-origin credential leaks:** All outbound upstream MCP requests and OAuth discovery, registration, token, and revocation requests use `redirect: 'manual'` and reject `3xx` responses. Production endpoints (including OAuth metadata URLs and issuers) must use `https://` with no userinfo or fragments (`http://127.0.0.1` / `localhost` is allowed only when `MCP_EVENTS_DEV=1`).
- **OAuth scope enforcement, refresh, and removal:** When a scope is requested (e.g. `orchestration:read`), the Worker rejects any broader grant returned during login or refresh, never stores it, attempts to revoke both access and refresh tokens if a revocation endpoint is advertised, and explicitly distinguishes confirmed vs. unconfirmed revocation. Removing a server (`DELETE /admin/servers/<name>`) cancels any pending OAuth exchanges, retires active watches/hooks (`410`), removes stored tokens, and reports revocation status.

## Transport, webhooks, and stand-down

- **Browser `Origin` guard:** If `READER_ORIGIN` is set, only that exact `https://` origin is accepted on `/mcp` and `/admin/*`. If unset, any request bearing a browser `Origin` header is rejected with HTTP `403`, while non-browser MCP clients remain reachable.
- **Signed webhooks (`/hooks/<hookId>`):** Incoming bodies are stream-capped at 256 KiB before allocation. Standard Webhooks HMAC-SHA256 (`v1,`) signatures are verified over the exact received bytes and exact raw `webhook-timestamp` header (5-minute freshness window), with watch state re-read synchronously after verification before committing events and `(hook_id, webhook-id)` deduplication. Verification challenges are echoed only after signature verification succeeds.
- **Stand-down (`MCP_EVENTS_OFF=1`):** Empties the MCP tool list, stops Durable Object alarms, returns `204` on `/wake`, and rejects `/hooks/*`, `/oauth/start`, and `/oauth/callback` with HTTP `503`.
- **Health endpoint (`/healthz`):** Returns `{ ok, off }` only — never secrets, server URLs, or event payloads.

## Untrusted server data, storage limits, and redaction

- Event payloads, notices, and server descriptions are untrusted external data returned under `untrustedEvents` (or explicitly labeled as untrusted data). Receiving an event does not grant Muse extra permissions; keep external follow-up actions manual unless explicitly approved.
- **Retention & backpressure:** Unacknowledged pending events are capped at 5,000 by default (`MAX_PENDING_EVENTS`), pausing polls and returning HTTP `503` with `Retry-After` on webhooks until drained. Acknowledged records and replay IDs are pruned periodically while keeping recent history readable via `recent_events` / `get_event`.
- **Redaction:** Known `READER_KEY`, `ADMIN_KEY`, upstream bearer/header credentials, and per-hook signing secrets are scrubbed from errors and tool outputs. Request observability logs are disabled in `wrangler.jsonc`.

Report vulnerabilities through the [repository security process](../../../SECURITY.md).
