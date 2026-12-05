# Grok Events data and permissions

The operator selects the MCP publishers, exact watch filters and destination routine. A stdio publisher runs on the watcher’s machine with the permissions of that account. Keep the profile private (mode 700) and the routine credential file owner-readable only (mode 600). The watcher checks the profile owner and permissions before loading configuration, including during event discovery. Configuration and credential paths must be regular files owned by the operator. Remote publisher connections require HTTPS. The webhook client sends credentials only to the supported Grok routine URL and refuses redirects.

A summary shares source and watch labels, event handles and short identifiers with Grok. Each watch can explicitly enable a bounded title. The publisher controls its data. The routine should quote titles and use its ordinary approvals for actions. A reference-only configuration keeps publisher values on the watcher machine.

The batch reader is a local operator tool. Read access to the private profile gives access to its contents. Run the reader on the watcher machine when the routine only needs a summary. The setup does not require storing credentials or a copy of the inbox on the Bot’s shared computer.

## Cloudflare Worker (`worker/`)

- **Separate keys.** `READER_KEY`, installed in Grok Bot's Remote HTTPS connector, authorizes `POST /mcp` only. Operator endpoints (`/oauth/start`, `/admin/servers`, `DELETE /admin/servers/*`, `/admin/delivery/retry`, `/admin/delivery/accept`) require a separate `ADMIN_KEY`. Both are encrypted Worker secrets, mirrored locally in `~/.grok-events-worker.json` (mode `0600`).
- **Routine credentials.** `GROK_ROUTINE_URL` and `GROK_ROUTINE_KEY` are encrypted Worker secrets, never in SQLite or logs.
- **Publisher credentials.** Static servers added with `add-server` are kept in the encrypted `UPSTREAM_SERVERS` secret. Servers connected with `npm run setup -- login` keep their OAuth access token, optional refresh token, client id, token endpoint and requested scope in the Durable Object's SQLite database on your account.
- **Redirects.** Upstream MCP requests, OAuth discovery, registration, token and revocation requests, and routine wakes use `redirect: 'manual'` and refuse `3xx` responses. Production endpoints, OAuth metadata URLs and issuers must be `https://` without userinfo or fragments; `http://127.0.0.1` and `localhost` are allowed only with `MCP_EVENTS_DEV=1`.
- **OAuth scope.** When a scope is requested, a broader grant at login or refresh is refused and never saved, revocation of both tokens is attempted when the server advertises an endpoint, and the callback page says whether revocation was confirmed.
- **Watch binding.** Each watch records its upstream URL. Removing a server, or signing in to it at a different URL, retires its watches and invalidates their webhook hooks (`410`).
- **Routine wakes** go over HTTPS with redirects refused and a 15-second timeout. The body carries only `{ "source": "mcp-events", "batch": "<inbox>.e<first>-e<last>" }`, never event data or secrets.
- **`/mcp`** compares `Authorization: Bearer <READER_KEY>` in constant time. With `READER_ORIGIN` set, only that exact `https://` origin is accepted; otherwise any request with a browser `Origin` header gets `403`.
- **Signed webhooks (`/hooks/<hookId>`)** are read with a 256 KiB cap, verified with Standard Webhooks HMAC-SHA256 over the exact bytes and `webhook-timestamp` (5-minute window), deduplicated by hook and webhook id and by event id, and answer `verification` challenges only after the signature checks.
- **Stand-down.** `MCP_EVENTS_OFF=1` empties the tool list, stops alarms and refuses `/hooks/*`, `/oauth/start` and `/oauth/callback` with `503`.
- **Health.** `/health` and `/healthz` return status and counters only.
- **Untrusted data and limits.** Publisher descriptions and event data are returned as untrusted data. Acknowledged events older than 14 days are pruned, keeping at least 1,000 recent ones; replay ids after 8 days. Unacknowledged backlog is capped at 5,000 events (`MAX_PENDING_EVENTS`), answering webhooks with `503` and `Retry-After: 60` and pausing polls until drained. `read_batch` reads one wake batch at a time. Known keys, routine URL and key, publisher credentials and hook secrets are removed from errors and tool output.

Report vulnerabilities through the [repository security process](../../../SECURITY.md).
