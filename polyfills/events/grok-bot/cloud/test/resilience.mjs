// What keeps Grok's routine checking. Grok stops a "Watch an app" trigger, without a word, after its
// checks fail or time out (about 30 seconds). So check_events must answer quickly whatever the
// publisher does, and when the routine stops anyway, the other tools and the Mac helper must say so,
// without the re-saved routine swallowing an event.
//
// Runs a local publisher that can be slow, against a hub started for tests:
//
//   wrangler dev --local --port 8797 --var DEV_ALLOW_HTTP:1 --var ROUTINE_STALL_MS:12000 --var ROUTINE_HOLD_MS:30000
//   HUB_URL=http://127.0.0.1:8797 STALL_MS=12000 HOLD_MS=30000 node test/resilience.mjs

import assert from 'node:assert/strict';
import { createServer } from 'node:http';

const HUB = process.env.HUB_URL;
const STALL_MS = Number(process.env.STALL_MS), HOLD_MS = Number(process.env.HOLD_MS);
if (!HUB || !(STALL_MS > 0) || !(HOLD_MS > 0)) throw Error('Set HUB_URL, STALL_MS and HOLD_MS (the hub\'s ROUTINE_STALL_MS and ROUTINE_HOLD_MS)');
const step = (s) => console.log('·', s);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const SLOW_MS = 15_000;

// ---- A publisher with one poll-delivered event type, which can take SLOW_MS to answer a poll ----

const publisher = { slow: false, ticks: 0, polls: 0 };
const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const m = JSON.parse(body || '{}');
    if (m.id === undefined) return res.writeHead(202).end();
    const reply = (result) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }));
    if (m.method === 'server/discover') return reply({ protocolVersion: '2026-07-28', capabilities: { extensions: { 'io.modelcontextprotocol/events': {} } }, serverInfo: { name: 'slow', version: '0' } });
    if (m.method === 'events/list') return reply({ events: [{ name: 'slow.tick', description: 'A tick', delivery: ['poll'], inputSchema: { type: 'object' } }] });
    if (m.method === 'events/poll') {
        publisher.polls++;
        if (publisher.slow) await pause(SLOW_MS);
        const events = [];
        if (publisher.slow) events.push({ eventId: `tick-${++publisher.ticks}`, name: 'slow.tick', timestamp: new Date().toISOString(), data: { n: publisher.ticks } });
        return reply({ events, cursor: `c${publisher.ticks}` });
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } }));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PUB = `http://127.0.0.1:${server.address().port}/mcp`;

// ---- The hub, the way Grok calls it ----

let id = 0;
async function raw(name, args = {}) {
    const res = await fetch(`${HUB}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } }) });
    assert.equal(res.status, 200);
    const r = (await res.json()).result;
    let value = r.content[0].text;
    try { value = JSON.parse(value); } catch {}
    return { isError: !!r.isError, value };
}
async function call(name, args) {
    const r = await raw(name, args);
    assert.ok(!r.isError, `${name}: ${JSON.stringify(r.value)}`);
    return r.value;
}
const sync = async (key) => (await fetch(`${HUB}/helper/sync`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: '{}' })).json();

try {
    const w = await call('watch_event', { server: PUB, event: 'slow.tick', note: 'Report ticks' });
    const key = w.key;
    assert.equal(w.routineStalled, undefined, 'a new key has no routine yet, and is not told it stopped');
    step(`watching ${PUB} with a new key`);

    // A slow publisher doesn't make the check fail or time out.
    publisher.slow = true;
    let started = Date.now();
    let r = await raw('check_events', { key });
    const took = Date.now() - started;
    assert.equal(r.isError, false, JSON.stringify(r.value));
    assert.ok(took < 12_000, `check_events took ${took} ms`);
    assert.deepEqual(r.value.events, []);
    assert.ok(r.value.errors.some((e) => /slow/.test(e)), JSON.stringify(r.value.errors));
    step(`a publisher that takes ${SLOW_MS / 1000} s: check_events answered in ${(took / 1000).toFixed(1)} s, without an error`);

    // A check while that poll is still out doesn't poll the watch again.
    const polls = publisher.polls;
    r = await raw('check_events', { key });
    assert.equal(r.isError, false);
    assert.equal(publisher.polls, polls, 'the watch was polled again before its last poll ended');
    step('a check during the slow poll doesn\'t poll that watch again');

    // What the slow poll found comes with a later check.
    await pause(SLOW_MS - (Date.now() - started) + 1500);
    publisher.slow = false;
    r = await call('check_events', { key });
    assert.deepEqual(r.events.map((e) => e.eventId), [`${w.watch}:tick-1`]);
    step('the slow poll\'s event came with the next check');

    // The routine stops: an event arrives after the last check (a late poll), and no check comes.
    publisher.slow = true;
    started = Date.now();
    await call('check_events', { key });
    assert.equal((await call('list_watches', { key })).length, 1, 'not stalled yet: list_watches is the plain list');
    await pause(Math.max(SLOW_MS, STALL_MS) - (Date.now() - started) + 1500);
    publisher.slow = false;
    const listed = await call('list_watches', { key });
    assert.equal(listed.watches.length, 1);
    assert.match(listed.routineStalled.lastCheck, /^\d{4}-/);
    assert.match(listed.routineStalled.fix, /re-save its trigger unchanged/);
    assert.deepEqual(listed.routineStalled.missed.map((e) => e.eventId), [`${w.watch}:tick-2`]);
    step('no check for longer than the stall limit: list_watches says the routine stopped, with the event it missed');

    const again = await call('watch_event', { server: PUB, event: 'slow.tick', key });
    assert.match(again.routineStalled.fix, /re-save/);
    const helper = await sync(key);
    assert.equal(helper.routineStalled.never, false);
    assert.equal(helper.routineStalled.since, listed.routineStalled.lastCheck);
    step('watch_event and the Mac helper\'s sync say so too');

    // The routine checks again: nothing more to say.
    await call('check_events', { key });
    assert.ok(Array.isArray(await call('list_watches', { key })));
    assert.equal((await sync(key)).routineStalled, undefined);
    step('after a check, the notice is gone');

    // Grok is told, then events arrive before the re-saved routine's first check, which counts what
    // it lists as seen. The next two checks (one may be made by hand) leave them out; the third has them.
    const known = async () => new Set((await call('check_events', { key })).events.map((e) => e.eventId));
    const toldThenLate = async () => {
        const before = await known();
        publisher.slow = true;
        const start = Date.now();
        await call('check_events', { key });
        await pause(STALL_MS - (Date.now() - start) + 800);
        const told = await call('list_watches', { key });
        const at = Date.now();
        assert.deepEqual(told.routineStalled.missed, [], 'the slow polls haven\'t answered yet');
        await pause(SLOW_MS - (Date.now() - start) + 1500);
        publisher.slow = false;
        return { at, fresh: async () => (await call('check_events', { key })).events.map((e) => e.eventId).filter((x) => !before.has(x)) };
    };
    let round = await toldThenLate();
    assert.deepEqual(await round.fresh(), [], 'in the first check after Grok was told');
    assert.deepEqual(await round.fresh(), [], 'in the second check after Grok was told');
    let late = await round.fresh();
    assert.equal(late.length, 2, JSON.stringify(late));
    step(`events that came after Grok was told stay out of the next two checks, then come: ${late.join(', ')}`);

    // At most for the hold: with no checks, the routine stopped again, and the next notice lists them.
    round = await toldThenLate();
    await pause(HOLD_MS - (Date.now() - round.at) + 1000);
    late = await round.fresh();
    assert.equal(late.length, 2, JSON.stringify(late));
    step('without checks, held events come after the hold even so');

    // A key no routine has ever checked.
    const fresh = await call('watch_event', { server: PUB, event: 'slow.tick' });
    await pause(STALL_MS + 1000);
    const never = await call('list_watches', { key: fresh.key });
    assert.equal(never.routineStalled.lastCheck, null);
    assert.match(never.routineStalled.fix, /No routine has checked/);
    assert.equal((await sync(fresh.key)).routineStalled.never, true);
    step('a key no routine ever checked: told to create the routine');

    for (const k of [key, fresh.key]) await call('delete_my_data', { key: k });

    // Over the key's rate limit, a check still answers with what is stored.
    const burst = (await call('watch_event', { server: PUB, event: 'slow.tick' })).key;
    let limited = 0;
    for (let i = 0; i < 130; i++) {
        const c = await raw('check_events', { key: burst });
        assert.equal(c.isError, false, `check ${i}: ${JSON.stringify(c.value)}`);
        assert.ok(Array.isArray(c.value.events));
        if (c.value.errors?.some((e) => /too many requests/i.test(e))) limited++;
    }
    assert.ok(limited > 0, 'the rate limit never applied');
    step(`130 checks in a row: none failed; ${limited} over the limit returned the stored events without polling`);
    // Other calls on this key stay limited for a minute; an unused key is deleted after 30 days.
    await raw('delete_my_data', { key: burst });
    console.log('PASS');
} finally {
    server.close();
}
