# AgentPolyfill Events Cloud

Hosted MCP Events ([SEP-3415](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/seps/3415-events-extension.md)) for Grok Bot, for people who choose it. The optional **AgentPolyfill Events Cloud** add-on plugin lists this Worker as a remote connector with no sign-in, so Grok can tell the user about an event without being asked. When a user asks for events, the AgentPolyfill plugin offers [their own copy of this Worker](#run-your-own-copy), one click to deploy, and this add-on for those who'd rather not run one.

## How it works

1. **The bot watches an event.** Its first `watch_event` returns a **watch key**, a random secret. Later watches pass the same key.
2. **The bot keeps the key in a routine.** It creates one routine, "AgentPolyfill events", with a **Watch an app** trigger on this connector that calls `check_events` with `{"key": "<key>"}`. Grok stores the key in the trigger and passes it on every check.
3. **Grok runs the routine when something is new.** `check_events` polls every watch (`events/poll`, all at once), follows a server that says more is waiting for up to 10 pages, and returns the events received in the last day. If a server says it skipped events, the answer says so. Grok's trigger starts a run only for event ids it hasn't seen before, so the bot speaks up once per event, and a check made by hand never hides an event from the routine.

**Keeping the routine checking.** Grok's trigger checks less often after failed checks, with no message: after two in a row it skips the next one, and a long outage can pause the routine. It remembers the event ids it has reported, so when it checks again it reports what it missed. Re-saving the trigger restarts a paused one. So a check never fails for a publisher's sake: `check_events` answers within 10 seconds, a slow poll finishes after the answer and its events come with the next check, and a key over its rate limit still gets its stored events. If no check comes for 25 minutes while a key has watches, `watch_event`, `sign_in` and `list_watches` return `routineStalled`: when the routine last checked, how many events wait, and what to do. The bot re-saves the routine, which then reports them. After two hours without a check, the Mac helper, if the user signed in there, shows a notification once.

**A server that needs a login** is watched from the user's Mac instead. `watch_event` returns a one-time code. Grok copies the helper ([`../mac`](../mac)) from the AgentPolyfill plugin to that Mac and runs it with the code. Depending on the user's Grok settings, Grok may ask them to allow each first; either way, the helper's own page in their browser asks them to continue before anything is signed in. The helper signs the user in, keeps the login in the Mac's Keychain, and once a minute collects that key's watches and hands back their events. No login ever reaches this hub.

For every other watch, nothing runs on a timer: the hub reaches publishers only when the routine checks. Stop the routine and that key's traffic stops. One SQLite Durable Object per key holds its watches, cursors and recent events, encrypted (see [Trust](#trust)). A key unused for 30 days is deleted with everything it holds.

The SEP-3415 client and the JSON-RPC server are the self-hosted Worker's ([`../worker/src/mcp-client.ts`](../worker/src/mcp-client.ts), [`../worker/src/mcp-server.ts`](../worker/src/mcp-server.ts)). The rate limiting is the Claude Code public relay's ([`../../claude-code/mod/relay/src/limits.ts`](../../claude-code/mod/relay/src/limits.ts)). Both are copied into `src/shared/` (see [Develop](#develop)).

## Tools

| Tool | What it does |
|---|---|
| `list_event_types` | Event types a server offers. Built in: `demo`, the public demo button feed, and `huggingface`. Any other server can be named by its `https` URL. With `key`, also those of a server the user signed in to on their Mac. |
| `watch_event` | Start a watch. Without `key`, creates a new watch key and returns it. Returns the watch id and anything that already happened, or `signIn`, what Grok runs on the user's Mac, when the server needs their login. |
| `sign_in` | The same sign-in by itself: to see a server's event types first, or to sign in again. |
| `check_events` | Poll every watch for the key once; `{"events": [...]}`, the last day's events, oldest first. Marked read-only, as Grok's trigger requires. |
| `list_watches` | The key's watches; `{"watches": [...], "routineStalled": {...}}` when the routine has not checked for a while. |
| `unwatch_event` | Stop a watch and drop its events. |
| `delete_my_data` | Delete everything the key holds. The key stops working. |

Each event's `eventId` is unique across the key's watches (`<watch>:<publisher event id>`). Publisher data is returned as `untrustedData`, capped at 2 KB per event. A key keeps the last day's events, at most 100; a check asks servers for no more than that, and the rest of a backlog comes with later checks. If events are dropped before a check has returned them, as when the Mac hands back more than 100 between two checks, the next check includes an `agentpolyfill.events_skipped` event that says so.

## Limits

| Limit | Value |
|---|---|
| Watches per key | 32 |
| Requests per key | 120 a minute |
| New keys, for everyone together | 300 a minute |
| Request body | 64 KiB |
| Idle key lifetime | 30 days |
| Sign-in code | One use, 15 minutes |

New keys are limited for everyone together because Grok's requests come from a few shared addresses: a per-address limit would be one limit for all Grok users anyway. With `REQUIRE_LIMITS=1`, a request whose rate limit cannot be checked is refused. Rate limits are counted per Cloudflare account and namespace ID, so two copies on one account with the same IDs share them; the hosted copy (`wrangler.hosted.jsonc`) uses its own. Outbound requests go only to the public internet (`global_fetch_strictly_public`), so a watch cannot name an internal address.

## What it does not do yet

- **Logins need a Mac that is on.** Events from a server that needs a login arrive only while the user's Mac is. After a day without hearing from it, Grok tells the user.
- **Poll delivery only.** Event types offered only by webhook or push are refused.
- **Latency is the trigger's interval.** Grok's "Watch an app" trigger checks every 10 minutes unless the routine asks for another interval; The trigger works only in the user's own chat with a personal Bot, and must be the routine's only trigger.
- **A paused routine waits for the user.** Nothing can restart Grok's trigger but Grok. If it pauses, the bot learns of it the next time it calls this connector, and the user's Mac, when signed in, shows a notification; until then, events wait here.
- **Tool changes need care.** Grok keeps a connector's tool list from when it was added and checks calls against it. Change tools only compatibly, or serve an incompatible version at a new URL.

## Trust

**Stored data is encrypted per key.** Each watch's server, event, arguments, note and cursor, and each received event, are sealed with AES-256-GCM under a key derived (HKDF-SHA-256) from the watch key. The hub never stores the watch key: its Durable Object is named by the key's SHA-256 hash, and each call derives the storage key again from the key it carries. Storage holds only watch ids, timestamps, keyed event fingerprints and ciphertext, so reading it, by the operator or anyone else, shows none of what a user watches.

**In transit, the hub sees the data.** While it handles a check it decrypts the watches, calls the publishers and returns the events, so whoever controls the running code could read them then. Request logs are off (`observability` disabled), and the code is open. For events no one else ever handles, [run your own copy](#run-your-own-copy).

**Logins never come here.** The Mac helper sends events, cursors and event types, and removes its login from anything a server repeats. A sign-in code's object holds only the watch key, encrypted under the code itself, until it is used or 15 minutes pass.

A watch key is a bearer secret: whoever has it can read that key's watches and events. Grok keeps it in the routine's trigger. The front page says who the operator is (`OPERATOR`) and where to report misuse (`ABUSE_CONTACT`).

## Run your own copy

The private way to use it: only you handle your events. It needs no secrets or other storage.

**With Grok.** With the AgentPolyfill plugin and Cloudflare's connector, allowed to write Workers scripts, ask Grok to set up your own Events Cloud. It uploads this Worker to your account through the connector (the plugin carries it as `skills/agentpolyfill/scripts/events-cloud/module.json`, checked against its SHA-256 before upload, with the metadata from `wrangler.jsonc`), turns on its workers.dev address, and asks you to add that address as a connector. No API token is involved.

**By hand.**

1. [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/grok-bot/cloud) Cloudflare copies this folder into a repository of yours and deploys it. Or, from a checkout: `npm install && npm run deploy`.
2. In Grok Bot: **Connect apps → Add a custom connector → Remote HTTPS**, with your copy's `https://…/mcp` URL and no headers.

Then ask Grok to tell you when something happens. It sets up the watch and the routine itself.

Your copy's front page says nothing about an operator unless you set `OPERATOR` and `ABUSE_CONTACT` in `wrangler.jsonc`; set them if others will use it, and keep such a copy on a Workers Paid account that holds nothing else, with billing notifications on. Requests the Worker refuses still count against the account's quotas.

The public instance, which the optional AgentPolyfill Events Cloud add-on connects to, deploys from `wrangler.hosted.jsonc`: `npm run deploy:hosted`.

## Develop

This folder builds on its own: the modules it shares with the self-hosted Worker and the Claude Code relay are copied into `src/shared/` by `npm run sync`, and `npm run check` fails when a copy has drifted from its original.

```sh
npm run dev                                   # http://127.0.0.1:8799
HUB_URL=http://127.0.0.1:8799 npm run e2e     # presses real buttons on the public demo feed
npm run check
```

`test/resilience.mjs` checks that a slow publisher can't fail a check, that a routine that stopped checking is reported, and that no event is dropped without a word. It needs a hub started for it:

```sh
npx wrangler dev --local --port 8797 --var DEV_ALLOW_HTTP:1 --var ROUTINE_STALL_MS:12000 --var ROUTINE_NOTIFY_MS:20000
HUB_URL=http://127.0.0.1:8797 STALL_MS=12000 NOTIFY_MS=20000 node test/resilience.mjs
```

To try it from Grok Bot, put a tunnel in front of it (`cloudflared tunnel --url http://127.0.0.1:8799`) and add `https://<tunnel-host>/mcp` as a Remote HTTPS custom connector with no headers.
