// What keeps Grok's routine checking. Grok checks a "Watch an app" trigger less often, without a word,
// after its checks fail or time out (about 30 seconds), and a long outage can pause it. So
// check_events must answer quickly whatever the publisher does, and when no check comes for a while,
// the other tools tell Grok to re-save the routine and, later, the Mac helper tells the user.
//
// Runs a local publisher that can be slow, against a hub started for tests:
//
//   wrangler dev --local --port 8797 --var DEV_ALLOW_HTTP:1 --var ROUTINE_STALL_MS:12000 --var ROUTINE_NOTIFY_MS:20000
//   HUB_URL=http://127.0.0.1:8797 STALL_MS=12000 NOTIFY_MS=20000 node test/resilience.mjs

import assert from 'node:assert/strict';
import { createServer } from 'node:http';

const HUB = process.env.HUB_URL;
const STALL_MS = Number(process.env.STALL_MS), NOTIFY_MS = Number(process.env.NOTIFY_MS);
if (!HUB || !(STALL_MS > 0) || !(NOTIFY_MS > STALL_MS)) throw Error('Set HUB_URL, STALL_MS and NOTIFY_MS (the hub\'s ROUTINE_STALL_MS and ROUTINE_NOTIFY_MS)');
const step = (s) => console.log('·', s);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const SLOW_MS = 15_000;

// ---- A publisher whose slow.tick can take SLOW_MS to answer a poll. burst.tick has a backlog,
// flood.tick one larger than a check returns, and far.tick, which repeats an argument as a header,
// is on a later page of the list ----

const publisher = { slow: false, ticks: 0, polls: 0 };
const backlog = { cursors: [], ready: false };
const far = { regions: [] };
let flood = 0;
const tick = (name, id) => ({ eventId: id, name, timestamp: new Date().toISOString(), data: {} });
const PAGES = [
    [{ name: 'slow.tick', description: 'A tick', delivery: ['poll'], inputSchema: { type: 'object' } }, { name: 'burst.tick', delivery: ['poll'], inputSchema: { type: 'object' } },
        { name: 'flood.tick', delivery: ['poll'], inputSchema: { type: 'object' } },
        ...Array.from({ length: 197 }, (_, i) => ({ name: `filler.${i}`, delivery: ['poll'], inputSchema: { type: 'object' } }))],
    [{ name: 'far.tick', delivery: ['poll'], inputSchema: { type: 'object', properties: { region: { type: 'string', 'x-mcp-header': 'Region' } } } }],
];
const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const m = JSON.parse(body || '{}');
    if (m.id === undefined) return res.writeHead(202).end();
    const reply = (result) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }));
    if (m.method === 'server/discover') return reply({ protocolVersion: '2026-07-28', capabilities: { extensions: { 'io.modelcontextprotocol/events': {} } }, serverInfo: { name: 'slow', version: '0' } });
    if (m.method === 'events/list') return m.params?.cursor === 'page-2' ? reply({ events: PAGES[1] }) : reply({ events: PAGES[0], nextCursor: 'page-2' });
    if (m.method === 'events/poll' && m.params.name === 'far.tick') {
        far.regions.push(req.headers['mcp-param-region']);
        return reply({ events: [], cursor: 'f' });
    }
    if (m.method === 'events/poll' && m.params.name === 'flood.tick') {
        const from = m.params.cursor === null ? 0 : Number(m.params.cursor), to = Math.min(flood, from + (m.params.maxEvents ?? Infinity));
        return reply({ events: Array.from({ length: to - from }, (_, i) => tick('flood.tick', `f${from + i}`)), cursor: String(to), hasMore: to < flood });
    }
    if (m.method === 'events/poll' && m.params.name === 'burst.tick') {
        backlog.cursors.push(m.params.cursor);
        if (!backlog.ready) return reply({ events: [], cursor: 'b0' });
        // Three batches, the first after a gap, then an answer with no position to go on from.
        const n = backlog.cursors.filter((c) => c !== null).length;
        return reply(n <= 3 ? { events: [tick('burst.tick', `b${n}`)], cursor: `b${n}`, hasMore: n < 3, truncated: n === 1 } : { events: [] });
    }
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
const sync = async (key, body = {}) => (await fetch(`${HUB}/helper/sync`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(body) })).json();

try {
    const w = await call('watch_event', { server: PUB, event: 'slow.tick', note: 'Report ticks' });
    const key = w.key;
    assert.equal(w.routineStalled, undefined, 'a new key has no routine yet, and is not told it stopped');
    step(`watching ${PUB} with a new key`);

    // A backlog is taken in one check, and events the server no longer had are said to be missing.
    const b = await call('watch_event', { server: PUB, event: 'burst.tick' });
    backlog.ready = true;
    const drained = (await call('check_events', { key: b.key })).events;
    assert.deepEqual(backlog.cursors, [null, 'b0', 'b1', 'b2']);
    assert.deepEqual(drained.filter((e) => e.event === 'burst.tick').map((e) => e.eventId), ['b1', 'b2', 'b3'].map((e) => `${b.watch}:${e}`));
    assert.equal(drained.filter((e) => e.event === 'agentpolyfill.events_skipped').length, 1);
    await call('check_events', { key: b.key });
    await call('check_events', { key: b.key });
    assert.deepEqual(backlog.cursors.slice(4), ['b3', null], 'an answer without a cursor leaves no position to go on from');
    step('hasMore is followed within one check, a gap is said once, and a missing cursor means from now on');

    // A backlog larger than is kept is taken over several checks, whole.
    const f = await call('watch_event', { server: PUB, event: 'flood.tick' });
    flood = 250;
    const flooded = new Set();
    for (let i = 0; i < 3; i++) for (const e of (await call('check_events', { key: f.key })).events) flooded.add(e.event === 'flood.tick' ? e.eventId : e.event);
    assert.equal(flooded.size, 250, [...flooded].filter((x) => x.startsWith('agentpolyfill')).join());
    step('250 waiting events are returned over three checks, none missed');

    // What the user's Mac hands back between two checks is kept up to 100 events; that others were missed is said, once.
    const from = 'https://mac.example/mcp';
    await sync(f.key, { servers: [{ url: from, types: [{ name: 'mac.tick', delivery: ['poll'] }] }] });
    const m = await call('watch_event', { server: from, event: 'mac.tick', key: f.key });
    const hand = (start, n, cursor) => sync(f.key, { results: [{ watch: m.watch, cursor, events: Array.from({ length: n }, (_, i) => tick('mac.tick', `m${start + i}`)) }] });
    const check = async () => {
        const mine = (await call('check_events', { key: f.key })).events.filter((e) => e.watch === m.watch);
        return { ids: mine.filter((e) => e.event === 'mac.tick').map((e) => e.eventId.split(':')[1]), missed: mine.filter((e) => e.event === 'agentpolyfill.events_skipped').map((e) => e.eventId) };
    };
    await hand(0, 60, '1');
    assert.deepEqual((await check()).missed, []);
    await hand(60, 90, '2');
    const second = await check();
    assert.ok(second.ids.includes('m149') && second.ids.includes('m60'));
    assert.deepEqual(second.missed, [], 'only events that a check had returned made room');
    for (let i = 0; i < 3; i++) await hand(150 + i * 60, 60, `3.${i}`);
    const third = await check();
    assert.equal(third.missed.length, 1);
    assert.ok(third.ids.includes('m329') && !third.ids.includes('m150'));
    assert.deepEqual((await check()).missed, third.missed, 'not said again');
    await hand(330, 130, '4');
    assert.equal((await check()).missed.filter((x) => !third.missed.includes(x)).length, 1, 'more than 100 at once');
    await call('delete_my_data', { key: f.key });
    step('events dropped before any check returned them are said to be missing');

    // An event type past the first 200 can be watched, with the header it asks for.
    await call('watch_event', { server: PUB, event: 'far.tick', arguments: { region: 'eu' }, key: b.key });
    await call('check_events', { key: b.key });
    assert.deepEqual(far.regions, ['eu', 'eu']);
    step('an event type on a later page of the list is watched, with its header on every poll');

    // On a server the user's Mac is signed in to, the Mac looks for a name its first pages don't have.
    const [MAC, types] = ['https://signed-in.example/mcp', [{ name: 'near.tick', delivery: ['poll'] }]];
    await sync(b.key, { servers: [{ url: MAC, types }] });
    const absent = await raw('watch_event', { server: MAC, event: 'far.tick', key: b.key });
    assert.ok(absent.isError);
    assert.match(String(absent.value), /has no event "far.tick"/);
    await sync(b.key, { servers: [{ url: MAC, types, more: true }] });
    const later = await call('watch_event', { server: MAC, event: 'far.tick', key: b.key });
    assert.ok((await sync(b.key)).watches.some((x) => x.id === later.watch && x.event === 'far.tick'));
    step('a type past the first pages of a server the Mac is signed in to is left for the Mac to find');
    await call('delete_my_data', { key: b.key });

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

    // No check comes: an event arrives after the last check (a late poll). Grok is told after
    // STALL_MS, the user's Mac only after NOTIFY_MS.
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
    assert.match(listed.routineStalled.fix, /don't report them/);
    assert.equal(listed.routineStalled.waiting, 1, 'the late poll\'s event waits');
    assert.equal(listed.routineStalled.missed, undefined, 'Grok reports what it missed itself, so no events to repeat');
    const again = await call('watch_event', { server: PUB, event: 'slow.tick', key });
    assert.match(again.routineStalled.fix, /re-save/);
    assert.equal((await sync(key)).routineStalled, undefined, 'the Mac waits longer');
    step('no check for longer than the stall limit: list_watches and watch_event tell Grok to re-save the routine, one event waiting; the Mac says nothing yet');
    await pause(NOTIFY_MS - (Date.now() - started) + 1000);
    const helper = await sync(key);
    assert.equal(helper.routineStalled.never, false);
    assert.equal(helper.routineStalled.since, listed.routineStalled.lastCheck);
    step('after the longer limit, the Mac helper\'s sync says so too');

    // The routine checks again: it gets the day's events, the waiting one too, and the notices end.
    assert.ok((await call('check_events', { key })).events.some((e) => e.eventId === `${w.watch}:tick-2`));
    assert.ok(Array.isArray(await call('list_watches', { key })));
    assert.equal((await sync(key)).routineStalled, undefined);
    step('the next check lists the waiting event, and the notices are gone');

    // A key no routine has ever checked.
    const fresh = await call('watch_event', { server: PUB, event: 'slow.tick' });
    await pause(NOTIFY_MS + 1000);
    const never = await call('list_watches', { key: fresh.key });
    assert.equal(never.routineStalled.lastCheck, null);
    assert.match(never.routineStalled.fix, /No routine has checked/);
    assert.equal((await sync(fresh.key)).routineStalled.never, true);
    step('a key no routine ever checked: told to create the routine');

    for (const k of [key, fresh.key]) await call('delete_my_data', { key: k });

    // What a poll finds after its watch was stopped (or the key's data deleted) is not stored.
    const gone = await call('watch_event', { server: PUB, event: 'slow.tick' });
    publisher.slow = true;
    started = Date.now();
    await call('check_events', { key: gone.key });
    await call('unwatch_event', { key: gone.key, watch: gone.watch });
    await pause(SLOW_MS - (Date.now() - started) + 1500);
    publisher.slow = false;
    assert.deepEqual((await call('check_events', { key: gone.key })).events, []);
    await call('delete_my_data', { key: gone.key });
    step('what a slow poll finds after its watch was stopped is dropped');

    // Over the key's rate limit (120 a minute), a check still answers with what is stored. A burst can
    // straddle the limiter's window, so keep checking until the limit applies: 250 checks fill one window.
    const burst = (await call('watch_event', { server: PUB, event: 'slow.tick' })).key;
    let checks = 0, limited = 0;
    while (limited < 5 && checks < 250) {
        const c = await raw('check_events', { key: burst });
        assert.equal(c.isError, false, `check ${checks}: ${JSON.stringify(c.value)}`);
        assert.ok(Array.isArray(c.value.events));
        checks++;
        if (c.value.errors?.some((e) => /too many requests/i.test(e))) limited++;
    }
    assert.ok(limited > 0, 'the rate limit never applied');
    step(`${checks} checks in a row: none failed; ${limited} over the limit returned the stored events without polling`);
    // Other calls on this key stay limited for a minute; an unused key is deleted after 30 days.
    await raw('delete_my_data', { key: burst });
    console.log('PASS');
} finally {
    server.close();
}
