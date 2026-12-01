# AgentPolyfill Events Cloud

A hosted, multi-tenant MCP Events ([SEP-3415](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/seps/3415-events-extension.md)) hub for Grok Bot. Grok Bot adds it as a remote connector and signs in with its own **Authorize** button. Nobody deploys anything, copies a key or pastes a header.

It is the middle of three ways to get MCP Events in Grok Bot:

| Mode | Where it runs | How Grok Bot hears about an event |
|---|---|---|
| Local (the plugin's default) | A command connector on the Bot's own computer | On the user's next message |
| **Events Cloud** (this Worker) | A shared Worker run by an operator | A "Watch an app" routine on this connector wakes the Bot |
| Your own Worker ([`../worker`](../worker)) | Your Cloudflare account | A webhook routine wakes the Bot |

## How it works

1. **Sign-in.** The Worker is an OAuth 2.1 authorization server ([`@cloudflare/workers-oauth-provider`](https://github.com/cloudflare/workers-oauth-provider)) with dynamic client registration, PKCE and RFC 9728 protected-resource metadata. On Grok's Authorize, the consent page creates an anonymous account, or reopens the account this browser used before (a signed `ap_tenant` cookie). Tokens are bound to `PUBLIC_URL/mcp`.
2. **One Durable Object per account.** A SQLite `Tenant` holds that account's watches, cursors and added servers. Accounts share nothing.
3. **Polls only when asked.** Nothing runs on a timer. `check_events` polls each watch once (`events/poll`, within a 20 s budget) and returns only what is new since the last check. Grok's "Watch an app" routine calls it and runs the Bot only when `newEvents` is not empty. Stop the routine and the hub stops reaching publishers for that account.

The SEP-3415 client and the JSON-RPC server are the self-hosted Worker's ([`../worker/src/mcp-client.ts`](../worker/src/mcp-client.ts), [`../worker/src/mcp-server.ts`](../worker/src/mcp-server.ts)). The rate limiting is the Claude Code public relay's ([`../../claude-code/mod/relay/src/limits.ts`](../../claude-code/mod/relay/src/limits.ts)).

## Tools

| Tool | What it does |
|---|---|
| `list_event_types` | Event types a server offers. Built in: `demo`, the public demo button feed. |
| `add_server` | Remember another public MCP server with Events, by name and `https` URL. No credentials. |
| `watch_event` | Start a watch. Returns its id and anything that already happened. |
| `check_events` | Poll every watch once; `{"newEvents": [...]}`, empty when nothing is new. |
| `list_watches` | The account's watches. |
| `unwatch_event` | Stop a watch. |
| `delete_my_data` | Delete every watch, server and cursor the account holds. |

Event data from publishers is returned as `untrustedData`, capped at 2 KB per event and 100 events per check.

## Limits

| Limit | Value |
|---|---|
| Watches per account | 32 |
| Added servers per account | 16 |
| Sign-ins (`/authorize`) per IP address (IPv6 /64) | 20 a minute |
| MCP requests per account | 120 a minute |
| Request body | 64 KiB |
| Refresh token lifetime | 90 days |

With `REQUIRE_LIMITS=1`, a request whose rate limit cannot be checked is refused. Outbound requests go only to the public internet (`global_fetch_strictly_public`), so `add_server` cannot reach internal addresses.

## What it does not do yet

- **No credentials for publishers.** Only servers that offer Events without sign-in. Hugging Face's MCP server offers them only to a signed-in user, so Hugging Face job events need the local mode or your own Worker.
- **Poll delivery only.** Event types offered only by webhook or push are refused.
- **Anonymous accounts.** An account follows the browser's cookie. A different browser, or cleared cookies, gets a new empty account.
- **No idle clean-up.** Accounts stay until `delete_my_data`.

## Trust

Whoever operates a deployment can read the watches and event data stored for every account. The front page and the consent page say who the operator is (`OPERATOR`) and where to report misuse (`ABUSE_CONTACT`). For data nobody else can read, run your own Worker ([`../worker`](../worker)).

## Deploy

Deploy on a Workers Paid account that holds nothing else, with billing notifications on. Requests the Worker refuses still count against the account's quotas.

```sh
npm install
npx wrangler kv namespace create OAUTH_KV      # put the id in wrangler.jsonc
npx wrangler secret put TENANT_COOKIE_SECRET    # 32 or more random bytes
```

Set `PUBLIC_URL` in `wrangler.jsonc` to the deployment's `https` origin (no path), and `OPERATOR` and `ABUSE_CONTACT` to the operator's own. Then:

```sh
npm run deploy
```

Grok Bot connects to `PUBLIC_URL/mcp`.

## Develop

`PUBLIC_URL` must be `https`. Start a tunnel to the Worker's local HTTPS port, then give the Worker the tunnel's host:

```sh
cloudflared tunnel --url https://127.0.0.1:8799 --no-tls-verify
printf 'PUBLIC_URL=https://<tunnel-host>\nTENANT_COOKIE_SECRET=%s\n' "$(openssl rand -hex 32)" > .dev.vars
npm run dev                                                   # https://127.0.0.1:8799
```

`npm run e2e` runs the sign-in, isolation, reconnect and deletion checks against a running hub. It presses a real button on the public demo feed.

```sh
HUB_URL=https://<tunnel-host> npm run e2e
npm run typecheck
```
