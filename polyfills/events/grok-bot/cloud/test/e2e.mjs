// End to end against a running hub, the way Grok connects to it: discovery, dynamic client
// registration, PKCE, the consent page, token exchange, then MCP calls with the access token.
// Uses the public demo Events server, so it presses a real demo button.
//
//   HUB_URL=https://<hub> node test/e2e.mjs

import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';

const HUB = process.env.HUB_URL;
if (!HUB) throw Error('Set HUB_URL');
const DEMO = 'https://event-feeds.idosalomon.workers.dev';
const b64url = (b) => Buffer.from(b).toString('base64url');

/** One browser: keeps its cookies across the consent round trip. */
function browser(initial = {}) {
    const jar = { ...initial };
    const header = () => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
    const keep = (res) => {
        for (const c of res.headers.getSetCookie?.() ?? []) {
            const [pair] = c.split(';');
            const i = pair.indexOf('=');
            jar[pair.slice(0, i)] = pair.slice(i + 1);
        }
    };
    return {
        jar,
        async fetch(url, init = {}) {
            const res = await fetch(url, { ...init, redirect: 'manual', headers: { ...(init.headers ?? {}), ...(Object.keys(jar).length ? { cookie: header() } : {}) } });
            keep(res);
            return res;
        },
    };
}

/** Sign in as Grok does and return an access token and the browser that consented. */
async function signIn(b) {
    const resourceMeta = await (await fetch(`${HUB}/.well-known/oauth-protected-resource/mcp`)).json();
    const as = await (await fetch(`${resourceMeta.authorization_servers[0]}/.well-known/oauth-authorization-server`)).json();
    const redirect = 'https://grok.example/callback';
    const reg = await (await fetch(as.registration_endpoint, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ client_name: 'Grok Bot (test)', redirect_uris: [redirect], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }) })).json();
    assert.ok(reg.client_id, 'registered a client');
    const verifier = b64url(randomBytes(32));
    const challenge = b64url(createHash('sha256').update(verifier).digest());
    const state = b64url(randomBytes(8));
    const q = new URLSearchParams({ response_type: 'code', client_id: reg.client_id, redirect_uri: redirect, code_challenge: challenge,
        code_challenge_method: 'S256', scope: 'events', state, resource: resourceMeta.resource });
    const consent = await b.fetch(`${as.authorization_endpoint}?${q}`);
    assert.equal(consent.status, 200, 'consent page');
    const html = await consent.text();
    const handle = /name="handle" value="([^"]+)"/.exec(html)?.[1];
    assert.ok(handle, 'consent handle');
    const reconnect = html.includes('reconnects your existing');
    const approved = await b.fetch(as.authorization_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ handle, decision: 'approve' }).toString() });
    assert.equal(approved.status, 302, 'approve redirects');
    const back = new URL(approved.headers.get('location'));
    assert.equal(back.searchParams.get('state'), state);
    const code = back.searchParams.get('code');
    const tok = await (await fetch(as.token_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: reg.client_id, code_verifier: verifier, resource: resourceMeta.resource }).toString() })).json();
    assert.ok(tok.access_token, 'access token: ' + JSON.stringify(tok));
    return { token: tok.access_token, reconnect };
}

function mcp(token) {
    let id = 0;
    const rpc = async (method, params) => {
        const res = await fetch(`${HUB}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) });
        assert.equal(res.status, 200, `${method} HTTP ${res.status}`);
        return (await res.json()).result;
    };
    const call = async (name, args = {}) => {
        const r = await rpc('tools/call', { name, arguments: args });
        assert.ok(!r.isError, `${name}: ${r.content?.[0]?.text}`);
        const text = r.content[0].text;
        try { return JSON.parse(text); } catch { return text; }
    };
    return { rpc, call };
}

const step = (s) => console.log('·', s);

// A fresh demo button.
const loc = (await fetch(`${DEMO}/b/new`, { redirect: 'manual' })).headers.get('location');
const channel = loc.split('/b/')[1];
const press = async () => (await fetch(`${DEMO}/api/press`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channel }) })).json();

// User A signs in, watches the button, and hears a press exactly once.
const aBrowser = browser();
const a = await signIn(aBrowser);
assert.equal(a.reconnect, false);
step('user A signed in (new anonymous account)');
const A = mcp(a.token);
const init = await A.rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'e2e', version: '0' } });
assert.equal(init.serverInfo.name, 'agentpolyfill-events-cloud');
const tools = (await A.rpc('tools/list', {})).tools.map((t) => t.name);
for (const t of ['list_event_types', 'watch_event', 'check_events', 'list_watches', 'unwatch_event', 'add_server', 'delete_my_data']) assert.ok(tools.includes(t), t);
step(`tools: ${tools.join(', ')}`);
const types = await A.call('list_event_types', { server: 'demo' });
assert.ok(types.some((t) => t.name === 'demo.button'));
const w = await A.call('watch_event', { server: 'demo', event: 'demo.button', arguments: { channel }, note: 'Report button presses' });
step(`watch ${w.watch}`);
assert.deepEqual((await A.call('check_events')).newEvents, []);
step('check before any press: nothing new');
assert.equal((await press()).ok, true);
await new Promise((r) => setTimeout(r, 2500));
const got = (await A.call('check_events')).newEvents;
assert.equal(got.length, 1);
assert.equal(got[0].eventId, 'press-1');
step(`after a press: ${got[0].event} ${got[0].eventId}`);
assert.deepEqual((await A.call('check_events')).newEvents, []);
step('next check: nothing new');

// User B, another browser, sees none of A's watches or events.
const b = await signIn(browser());
assert.equal(b.reconnect, false);
const B = mcp(b.token);
assert.deepEqual(await B.call('list_watches'), []);
assert.equal((await press()).ok, true);
await new Promise((r) => setTimeout(r, 2500));
assert.deepEqual((await B.call('check_events')).newEvents, []);
step('user B: no watches, and no events from A\'s button');

// A reconnects from the same browser and gets the same account back.
const a2 = await signIn(aBrowser);
assert.equal(a2.reconnect, true);
const A2 = mcp(a2.token);
assert.equal((await A2.call('list_watches'))[0]?.id, w.watch);
const again = (await A2.call('check_events')).newEvents;
assert.equal(again[0]?.eventId, 'press-2');
step('user A reconnected: same watch, and the press made meanwhile (press-2)');

// Without a token there is no access.
assert.equal((await fetch(`${HUB}/mcp`, { method: 'POST', body: '{}' })).status, 401);
await A2.call('delete_my_data');
assert.deepEqual(await A2.call('list_watches'), []);
step('delete_my_data removed everything; no token gets 401');
console.log('PASS');
