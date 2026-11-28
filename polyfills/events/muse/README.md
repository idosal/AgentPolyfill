# MCP Events for Muse

Experimental adapter for Meta's cloud-hosted Muse personal agent. It implements
[SEP-3415 (Final)](https://modelcontextprotocol.io/seps/3415-events-extension)
and the [Beta Events extension](https://github.com/modelcontextprotocol/ext-events)
over MCP `2026-07-28`. A Cloudflare Worker and one SQLite Durable Object manage
upstream polls, signed webhooks, OAuth, subscriptions and an event inbox.

Muse's native event hook polls a small HTTPS endpoint once a minute using Bash.
An idle response ends the script silently. An offered batch wakes a Muse worker
that reads and acknowledges it through the custom MCP connector. This uses no
scheduled model turns or idle model tokens. The Worker stores events while Muse
is unavailable, subject to backlog and upstream replay limits.

Meta documents [custom connectors and secure credential storage](https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse).
A connector author's [Muse integration report](https://parallel.ai/articles/meta-muse-custom-integrations)
describes Streamable HTTP and connector skills. A [Muse hook reference](https://gist.github.com/juleskuehn/480139a0ea9509e9b085459a045e03dd#namespace-hooks)
describes the cloud agent's native polling interface. A supported external
wake POST, API rate limits, hook availability and unattended behavior through
VM suspension or replacement remain unverified. One Muse account received and
acknowledged both a public demo button event and a signed T3 Code run-completion
webhook. Check hook availability and connector permissions on your account.

## Set up

Use a Cloudflare account with Workers and SQLite Durable Objects enabled, Node
22.18 or later, and a Muse account with private custom connectors and native
event hooks. Deploy one Worker per Muse account.

```sh
cd polyfills/events/muse
npm ci
npx wrangler login
npm run setup
npm run setup -- prompt
```

Paste the generated prompt in the Muse chat where you want reports. It installs
the remote MCP connector and a native event hook, dry-runs the script and checks
the tools. Enter the raw reader key in Muse's secure credential field when
prompted. To copy it again on macOS, run `npm run setup -- reader-key`.
On other platforms, retrieve `readerKey` privately from the local setup state
file at `~/.muse-events-worker.json`. Keep the admin key on the operator machine.

Enable the wake endpoint once the idle dry-run works and the connector has
the required host permissions.

```sh
npm run setup -- wake-on
```

With wake enabled, anyone who knows the Worker URL can observe when the inbox
offers a batch. The public endpoint returns `204` when idle and `200` with
one random signal when a batch is offered. It exposes no event payload,
identity, count, or credential and accepts no state changes. The signal cannot
authorize a read or acknowledgment. Use `npm run setup -- wake-off` to park
delivery while keeping the inbox and watches active.

## Verify on Muse

1. Open a fresh [private demo button](https://event-feeds.idosalomon.workers.dev/b/new)
   and copy the channel shown on that page.
2. Ask Muse to call `watch_event` with server `demo`, event `demo.button` and
   arguments `{"channel":"<your channel>"}`. Let the chat go idle for two hook
   polls. Check that both runs were silent and Muse started no turns.
3. Press the button once. Check that Muse reports `press-1` from `demo.button`
   on its own. Run `npm run setup -- list-servers` and check for zero pending
   events and a new reader acknowledgment. Stop the trial watch with
   `unwatch_event`.
4. Repeat after leaving the app idle for a representative period. This checks
   whether the hook schedule and connector permissions persist on your account.

## Connect T3 Code or another OAuth server

For T3 Code, copy the public MCP URL from the environment that owns the
thread you want to watch. If T3 Code shows several environments, fetch the
relay's public descriptor and compare its `environmentId` with the first ID
in the thread's `https://app.t3.codes/threads/<environmentId>/<threadId>` link.
A watch can register successfully on a different environment and receive no
matching events.

```sh
curl -fsS "${T3_MCP_URL%/mcp}/.well-known/t3/environment" | jq '{environmentId, label}'
```

```sh
npm run setup -- login t3-current "$T3_MCP_URL" orchestration:read
npm run setup -- list-servers
```

Open the sign-in URL printed by setup and choose the read-only grant. The Worker
uses dynamic client registration and OAuth authorization code with PKCE.
It holds the upstream tokens and rotates the refresh token when the provider
issues a replacement. It rejects grants that exceed the requested scope,
attempts to revoke the access and refresh tokens and reports whether the
provider confirmed both. Use `add-server <name> <https-mcp-url>` for a public
or static-bearer upstream. Setup keeps the local static server list scoped to
the saved Worker URL and checks Wrangler's active deployment before uploading
that list. If you switch Workers, add only the upstreams the new Worker needs.

Ask Muse to list the event types from `t3-current`, then watch
`thread.run_settled` with the filter for a single test thread. Let Muse go
idle, send a fresh prompt in that T3 thread, and let its run finish. A turn
ending emits the event. Moving an idle thread to the Settled shelf does
not emit it. Check for a Muse report and reader acknowledgment.
`npm run setup -- remove-server t3-current` retires the watches,
removes the stored sign-in and reports its revocation status.

## Delivery and limits

- The Worker batches matching events and offers each batch until it receives
  an authenticated acknowledgment. If Muse misses a wake or cannot use the
  connector, the Worker retries with exponential backoff. It holds the batch
  after four unanswered offers. The default rate cap is six offers per hour,
  at least one minute apart. The hook ignores repeated polls of the same offer.
- `npm run setup -- retry` reoffers the pending batch. Use
  `npm run setup -- accept <batch>` after independently accounting for the
  exact batch shown by `list-servers`. It records an operator acknowledgment.
  Repeated offers can result in duplicate reports if Muse completes work but
  misses its acknowledgment.
- A full inbox pauses polling and returns `503` with `Retry-After` to signed
  webhook deliveries so the upstream can retry. The limit is 5,000 pending
  events by default. Watch notices remain available via `recent_events` and
  alone never start a turn.
- The connector presents upstream data as untrusted tool results. Its
  `READER_KEY` authorizes only `/mcp`, including the watch and acknowledgment
  tools. The separate `ADMIN_KEY` is for OAuth, server management and operator
  delivery recovery. Cloudflare stores event data and upstream sign-in tokens
  in the deployment's Durable Object.
- `MCP_EVENTS_PRE_STANDARD=off` in `wrangler.jsonc` restricts upstream discovery
  to the standard Events declaration. The default also accepts older
  declarations that map onto the extension. The Worker supports poll and
  webhook modes. Upstreams that offer only a long-lived push stream require
  a different host adapter.
- Set `MCP_EVENTS_OFF=1` in `wrangler.jsonc` and redeploy to stand down. This
  stops alarms, hides MCP tools and disables the wake feed, signed callbacks
  and OAuth. After clearing stand-down, run `npm run setup -- retry` to resume
  retained work. Native Events support in Muse could replace this manual
  switch and the separate Worker sign-in.

## Tests

```sh
npm ci
npm run typecheck
npm test
```

The tests run Wrangler with temporary SQLite storage and loopback upstream
fixtures. They exercise modern MCP and strict mode, webhook signature and
size checks, replay and cursor behavior, OAuth, key separation, wake offers,
recovery and stand-down. The Bash test requires `jq` and simulates the native
hook runtime.

Live Muse verification covered a public demo poll and a T3 Code webhook
authorized with `orchestration:read`. Muse woke and acknowledged both batches.
In the T3 test, the Worker received the event within a second of the run ending,
and the reader acknowledged it about a minute after the run ended. A separate
strict-mode run used the public demo server and a simulated connector.
