# MCP Events for Grok Bot

Host polyfill implementing the client side of the MCP Events extension ([SEP-3415, Final](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/seps/3415-events-extension.md)) for **Grok Bot**.

Wake an idle Grok Bot routine only when a watched MCP server emits a matching event—with **zero scheduled model runs** and **zero idle token burn**.

This directory provides **two distinct implementations** so you can choose the deployment model that fits your servers:

| Form | Implementation | Best for |
|---|---|---|
| **[Cloudflare Worker](worker/README.md)** *(recommended)* | Standalone Workers-native client, webhook receiver, OAuth 2.1 PKCE manager, and Durable Object Alarm scheduler (`worker/src/`) | 24/7 remote HTTP servers using `webhook` or `poll` delivery (including OAuth servers like T3 Code and Ido's demo server) with zero Docker, localhost, or tunnels |
| **Self-hosted Node bridge** (`plugin/dist/bridge.mjs`) | Uses the shared [`../core`](../core) Events client and watcher (`src/`) | Local `stdio` MCP servers, `push`-only (long-lived SSE) servers, or local-disk/Docker deployments |

---

## Recommended: Cloudflare Worker (zero Docker, zero localhost, 24/7)

Deploy one Worker + SQLite Durable Object to your own Cloudflare account (same deployment pattern as the [Claude Code relay](../claude-code/mod/relay), though the Worker implements its own Events client rather than acting as a passive mailbox):

```sh
cd worker
npm install
npx wrangler login
npm run setup
```

Then:
1. Paste the printed `https://.../mcp` URL + `Authorization` header (auto-copied on macOS) into Grok Bot (**Connect apps → Add a custom connector → Remote HTTPS**).
2. Run `npm run setup -- prompt` to copy the exact routine creation prompt and paste it into Grok Bot.
3. Copy the routine's **POST to** URL & **key** from Routine Settings and run `npm run setup -- routine`.

Full guide, OAuth server sign-in (`npm run setup -- login`), and operator commands: **[worker/README.md](worker/README.md)**.

---

## Alternative: Self-hosted Node bridge (for local `stdio` or `push`-only servers)

If you need local `stdio` MCP servers or `push`-only (long-lived SSE) servers, use the self-hosted Node bridge (`plugin/dist/bridge.mjs`):

- **[Self-hosted Node setup guide](REMOTE-SETUP.md)**
- **[Docker setup](docker-compose.example.yml)**

With Node.js 22.18 or newer, the bundled CLI `plugin/dist/bridge.mjs` is self-contained and needs no dependency install:

```sh
node plugin/dist/bridge.mjs init
# Copy the Grok connector Authorization header (never prints the secret):
{ printf 'Bearer '; tr -d '\n' < ~/.grok-events/reader.key; } | pbcopy
# Start the unified watcher + MCP connector on 127.0.0.1:8787:
GROK_ROUTINE_URL="https://..." GROK_ROUTINE_KEY="..." node plugin/dist/bridge.mjs start
```

Expose `http://127.0.0.1:8787/mcp` over HTTPS (via a Cloudflare Tunnel, Tailscale Funnel, or reverse proxy) and add it in Grok Bot under **Connect apps → Add a custom connector → Remote HTTPS**.

## Grok adapter MCP tools

Both the Cloudflare Worker and the unified Node bridge (`start` mode) expose **7 Grok adapter tools** (the 6 MCP Events tools plus `read_batch` for Grok's webhook-wake handoff):

| You say | Tool | Access |
|---|---|---|
| *(Automatic on webhook wake)* | `read_batch` | Read-only (paginated events + subscription notices) |
| "What can you watch on my servers?" | `list_event_types` | Read-only |
| "Watch this T3 thread and let me know when it finishes." | `watch_event` | Creates a persistent watch |
| "What are you watching? Any delivery issues?" | `list_watches` | Read-only (includes delivery health) |
| "Show me event `e12` in full." | `get_event` | Read-only |
| "Show the last 10 events." | `recent_events` | Read-only |
| "Stop watching that thread." | `unwatch_event` | Stops watch & unsubscribes on server |

Dynamic watches created with `watch_event` persist across restarts (in Durable Object SQLite on the Worker, or in `$GROK_EVENTS_HOME` on the Node bridge).

## How it works

```
MCP servers (SEP-3415) ──push / poll / webhook──► Worker DO or bridge.mjs start (always-on)
                                                     ├─ stores events & notices durably
                                                     ├─ POSTs opaque batch ID to Grok webhook
                                                     └─ serves /mcp (7 Grok adapter tools)
Grok Bot routine ◄── native bearer webhook ──────────┘
Grok Bot ─────────── Remote HTTPS MCP (/mcp) ───────► reads untrustedEvents & manages watches
```

- **Zero idle token burn:** Stream heartbeats, reconnects, polling, webhook challenge verification, and subscription lease renewals run outside Grok's model.
- **Resilient overnight delivery:** Definite transient Grok webhook failures (`408`, `429`, `5xx`, respecting `Retry-After`) automatically retry with exponential backoff using the exact same batch reference. Fatal config/auth errors (`400`, `401`, `403`, `404`) hold delivery until fixed and resumed (`npm run setup -- retry` / `accept` on the Worker, or `--retry` / `--accepted BATCH` on the Node bridge).
- **Actionable notices:** Subscription notices (replay truncation, terminated watches, server errors) are queued and surfaced in `read_batch` (`notices`).
- **No VM-sleep delays:** Running outside Grok's cloud VM avoids Grok VM suspension pauses while waking your bot via its native webhook.

## Node bridge CLI commands

| Command | Purpose |
|---|---|
| `node plugin/dist/bridge.mjs init [--demo CHANNEL]` | Create `~/.grok-events` with `reader.key` (mode `600`) and starter `config.json` without overwriting existing files. |
| `node plugin/dist/bridge.mjs start [--retry \| --accepted BATCH]` | Run the watcher and the 7-tool MCP HTTP server in one process. |
| `node plugin/dist/bridge.mjs run [--retry \| --accepted BATCH]` | Watcher only (for local-disk or split-process deployments). |
| `node plugin/dist/bridge.mjs serve` | Read-only MCP HTTP server (`read_batch`, `get_event`, `recent_events`) reading from an existing `GROK_EVENTS_HOME`. |
| `node plugin/dist/bridge.mjs list [SERVER]` | Discover and print event types advertised by configured servers. |
| `node plugin/dist/bridge.mjs read INBOX.eFIRST-eLAST` | Print stored events for a batch reference locally. |

## Node bridge settings

### `config.json` (in `$GROK_EVENTS_HOME`, default `~/.grok-events`)

- `servers`: Map of named HTTP (`upstream.url`) or stdio (`upstream.command`, `args`, `env`) MCP servers. For bearer auth, set `upstreamBearerEnv` to an env var name holding the token (or set `upstream.headers`).
- `watches` *(optional)*: Declarative array of `{ server, event, arguments?, name? }`. Omit or leave `[]` to manage watches purely through Grok Bot chat (`watch_event` / `unwatch_event`).
- Wake & retry limits *(optional)*: `batchMs` (default `1000`), `minGapSeconds` (default `60`), `maxWakesPerHour` (default `6`), `retryBaseMs` (default `10000`), `retryMaxMs` (default `300000`), `holdOnAmbiguous` (default `false`; set `true` to hold rather than auto-retry on ambiguous network timeouts or mid-send crashes).

### Environment variables (Node bridge)

| Variable | Default | Purpose |
|---|---|---|
| `GROK_EVENTS_HOME` | `~/.grok-events` | Profile directory (`config.json`, `reader.key`, `delivery.json`, watches, spool). |
| `GROK_ROUTINE_URL` | *(required)* | Grok Bot routine webhook **POST to** HTTPS URL. |
| `GROK_ROUTINE_KEY` | *(required)* | Grok Bot routine webhook **key** (sent as `Authorization: Bearer`). |
| `GROK_EVENTS_READER_KEY` | `<home>/reader.key` | Bearer secret required by Grok's Remote HTTPS MCP connector (32+ chars). |
| `GROK_EVENTS_READER_HOST` | `127.0.0.1` | Bind address for `/mcp` and `/health` (set `0.0.0.0` in Docker/containers). |
| `GROK_EVENTS_READER_PORT` | `8787` (or `PORT`) | Listen port for `/mcp` and `/health`. |
| `GROK_EVENTS_READER_ORIGIN` | *(unset)* | Optional public `https://` origin allowed in browser `Origin` headers. When unset, all requests bearing an `Origin` header are rejected (`403`) while non-browser MCP clients remain reachable. |
| `MCP_EVENTS_OFF` | *(unset)* | Set `1` to stand down cleanly (no upstream connections, no watches, zero MCP tools). |
| `MCP_EVENTS_PRE_STANDARD` | *(all)* | Set `off` to require strict SEP-3415 `capabilities.extensions`, or a comma-separated list of server names allowed to use the pre-standard top-level `events` capability. |
| `MCP_EVENTS_PUBLIC_URL` / `MCP_EVENTS_RELAY` | *(unset)* | Optional webhook receiver or [shared Cloudflare relay](../claude-code/mod/relay) for webhook-only servers on the Node bridge. |

## Limits

- **Always-on host required for overnight watches:** Grok Bot's cloud VM suspends when idle. Use the Cloudflare Worker or run `bridge.mjs start` on a non-suspending host.
- **Separate credentials:** Neither form reads Grok Bot's own stored OAuth sessions. Configure static credentials per server or use the Worker's built-in `npm run setup -- login` OAuth 2.1 flow.
- **Storage caps:** The Node bridge caps `events.jsonl` at 64 MiB (plus 1 MiB notice reserve). The Worker caps unacknowledged backlog at 5,000 events (`MAX_PENDING_EVENTS`) with explicit backpressure and prunes acknowledged events older than 14 days (retaining at least 1,000).
- **Single-account connector scope:** Grok shares custom Remote HTTPS connectors across your bots. Keep sensitive sources in separate Workers/profiles if you isolate bots.

## Security

See [SECURITY.md](SECURITY.md) (covers both the Node bridge and the Cloudflare Worker).

## Spec and conformance

- **Node bridge (`src/`):** Implements [SEP-3415, Final](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/seps/3415-events-extension.md), `io.modelcontextprotocol/events`, via the [shared Events core](../core). Covered by `npm test` (`test/bridge.test.mjs`, 14 tests against the repository's independent fixture server).
- **Cloudflare Worker (`worker/`):** Implements a standalone Workers-native client/receiver/scheduler for SEP-3415 `webhook` and `poll` delivery over Streamable HTTP (MCP `2026-07-28` `server/discover` + legacy `initialize` fallback). Covered by `worker/test/worker.test.ts` against local `wrangler dev`, plus live end-to-end runs in a signed-in Grok Bot against `event-feeds.idosalomon.workers.dev/mcp` (poll) and T3 Code (signed webhook + OAuth `orchestration:read`).
- Both forms accept pre-standard top-level `events` servers by default unless `MCP_EVENTS_PRE_STANDARD=off` is set.

## Development

```sh
(cd ../core && npm ci)
npm ci
npm run build
npm test
(cd worker && npm ci && npm run typecheck && npm test)
```

After Node bridge dependency changes, regenerate third-party notices:

```sh
node ../../../tools/bundle-notices.mjs . --plugin plugin --entry src/bridge.mjs --bundle dist/bridge.mjs
```

Other Events adapters are listed in the [repository host table](../../../README.md#polyfills).
