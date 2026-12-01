// End to end against a running hub, the way Grok uses it: no sign-in, the bot's first watch_event
// returns a watch key, and the "Watch an app" routine calls check_events with that key.
// Uses the public demo Events server, so it presses a real demo button.
//
//   HUB_URL=https://<hub> node test/e2e.mjs

import assert from 'node:assert/strict';

const HUB = process.env.HUB_URL;
if (!HUB) throw Error('Set HUB_URL');
const DEMO = 'https://event-feeds.idosalomon.workers.dev';
const step = (s) => console.log('·', s);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

let id = 0;
async function rpc(method, params) {
    const res = await fetch(`${HUB}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) });
    assert.equal(res.status, 200, `${method} HTTP ${res.status}`);
    return (await res.json()).result;
}
async function raw(name, args = {}) {
    const r = await rpc('tools/call', { name, arguments: args });
    const text = r.content[0].text;
    let value = text;
    try { value = JSON.parse(text); } catch {}
    return { isError: !!r.isError, value };
}
async function call(name, args) {
    const r = await raw(name, args);
    assert.ok(!r.isError, `${name}: ${JSON.stringify(r.value)}`);
    return r.value;
}

async function button() {
    const loc = (await fetch(`${DEMO}/b/new`, { redirect: 'manual' })).headers.get('location');
    const channel = loc.split('/b/')[1];
    return { channel, press: async () => assert.equal((await (await fetch(`${DEMO}/api/press`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channel }) })).json()).ok, true) };
}

// The connector needs no sign-in: initialize and list tools without any credential.
const init = await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'e2e', version: '0' } });
assert.equal(init.serverInfo.name, 'agentpolyfill-events-cloud');
const tools = (await rpc('tools/list', {})).tools;
const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
for (const t of ['list_event_types', 'watch_event', 'check_events', 'list_watches', 'unwatch_event', 'delete_my_data']) assert.ok(byName[t], t);
assert.equal(byName.check_events.annotations.readOnlyHint, true, 'Grok triggers call only read-only tools');
step(`no sign-in; tools: ${Object.keys(byName).join(', ')}`);
assert.ok((await call('list_event_types', { server: 'demo' })).some((t) => t.name === 'demo.button'));

// The first watch creates a key; the routine checks with it.
const one = await button();
const w = await call('watch_event', { server: 'demo', event: 'demo.button', arguments: { channel: one.channel }, note: 'Report button presses' });
assert.match(w.key, /^ape_[A-Za-z0-9_-]{43}$/);
assert.match(w.routine, /check_events/);
const key = w.key;
step(`first watch ${w.watch} returned a new watch key`);
assert.deepEqual((await call('check_events', { key })).events, []);
await one.press();
await pause(2500);
let events = (await call('check_events', { key })).events;
assert.equal(events.length, 1);
assert.equal(events[0].eventId, `${w.watch}:press-1`);
step(`after a press: ${events[0].eventId}`);

// A check made by hand doesn't hide the event: the routine still sees it (Grok skips ids it has seen).
events = (await call('check_events', { key })).events;
assert.deepEqual(events.map((e) => e.eventId), [`${w.watch}:press-1`]);
step('a second check still returns it, so a manual check never hides it from the routine');

// A later watch joins the same key, and its event ids don't collide with the first watch's.
const two = await button();
const w2 = await call('watch_event', { server: 'demo', event: 'demo.button', arguments: { channel: two.channel }, key });
assert.equal(w2.key, key);
await two.press();
await pause(2500);
events = (await call('check_events', { key })).events;
assert.deepEqual(events.map((e) => e.eventId).sort(), [`${w.watch}:press-1`, `${w2.watch}:press-1`].sort());
step('second watch shares the key; both press-1 events have distinct ids');

// Another key sees nothing of this one.
const three = await button();
const other = await call('watch_event', { server: 'demo', event: 'demo.button', arguments: { channel: three.channel } });
assert.notEqual(other.key, key);
assert.equal((await call('list_watches', { key: other.key })).length, 1);
assert.deepEqual((await call('check_events', { key: other.key })).events, []);
step('another key: its own watch only, none of the first key\'s events');

// Keys are required and must exist.
assert.equal((await raw('check_events', {})).isError, true);
assert.equal((await raw('check_events', { key: 'ape_' + 'A'.repeat(43) })).isError, true);
step('no key, or an unknown key: refused');

// Unwatch and delete.
assert.equal(await call('unwatch_event', { key, watch: w2.watch }), 'Stopped.');
assert.deepEqual((await call('check_events', { key })).events.map((e) => e.eventId), [`${w.watch}:press-1`]);
await call('delete_my_data', { key });
assert.equal((await raw('list_watches', { key })).isError, true);
await call('delete_my_data', { key: other.key });
step('unwatch drops that watch\'s events; delete_my_data retires the key');
console.log('PASS');
