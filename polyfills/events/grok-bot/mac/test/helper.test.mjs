import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Watcher, connect, disconnect, hubOf, lastingNode, loginItem, status } from '../helper.ts';
import { page } from '../consent.ts';
import { publisher } from './publisher.mjs';

const HUB = 'https://cloud.test';
const PUB = 'https://pub.test';
const CODE = 'apl_' + 'c'.repeat(43);
const KEY = 'ape_' + 'k'.repeat(43);

/** The Events Cloud as the helper sees it: one-time codes, watches and what was handed back. */
function cloud(server) {
    const c = {
        codes: new Map([[CODE, { key: KEY, server, event: 'job.status_changed', note: 'Tell me when it ends', operator: 'Someone' }]]),
        watches: [], results: [], servers: [], signedOut: [], deleted: false, stalled: undefined,
        // It keeps the latest 100 events, and counts those it dropped before a check returned them.
        kept: [], missed: 0,
        /** The status it answers a sync with instead of taking it, if any. */
        refuse: () => undefined,
        check() {
            for (const e of c.kept) e.given = true;
            return c.kept.map((e) => e.eventId);
        },
        async handle(req) {
            const raw = await req.text();
            if (raw.length > 512 * 1024) return new Response('Too large', { status: 413 });
            const body = JSON.parse(raw);
            if (new URL(req.url).pathname === '/helper/link') {
                const link = c.codes.get(body.code);
                c.codes.delete(body.code);
                return link ? Response.json(link) : new Response('used', { status: 404 });
            }
            assert.equal(req.headers.get('authorization'), 'Bearer ' + KEY);
            if (c.deleted) return new Response('gone', { status: 410 });
            const status = c.refuse(body);
            if (status) return new Response('refused', { status });
            c.servers.push(...(body.servers ?? []));
            c.signedOut.push(...(body.signedOut ?? []));
            for (const r of body.results ?? []) {
                c.results.push(r);
                const w = c.watches.find((x) => x.id === r.watch);
                if (w && !r.problem) Object.assign(w, { ...(r.cursor === undefined ? {} : { cursor: r.cursor }), fresh: false });
                c.missed += Math.max(0, (r.events?.length ?? 0) - 100);
                c.kept.push(...(r.events ?? []).slice(0, 100).map((e) => ({ eventId: e.eventId })));
                c.missed += c.kept.splice(0, Math.max(0, c.kept.length - 100)).filter((e) => !e.given).length;
            }
            return Response.json({ watches: c.watches, ...(c.stalled ? { routineStalled: c.stalled } : {}) });
        },
    };
    return c;
}
const watch = (server, job = 'job-1') => ({ id: 'w-' + job, server, event: 'job.status_changed', arguments: { job_id: job }, cursor: null, created: new Date().toISOString(), fresh: true });

function setup(t, options) {
    const dir = mkdtempSync(join(tmpdir(), 'grok-events-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const pub = publisher(PUB, options);
    const hub = cloud(pub.resource);
    const items = new Map(), said = [], sent = [], notified = [];
    const background = { state: 'off', on() { this.state = 'on'; }, off() { this.state = 'off'; } };
    const route = async (input, init) => {
        const req = new Request(input, init);
        sent.push({ origin: new URL(req.url).origin, auth: req.headers.get('authorization') ?? '', body: await req.clone().text() });
        if (req.url.startsWith(HUB)) return hub.handle(req);
        if (req.url.startsWith(PUB)) return pub.handle(req);
        throw Error('unexpected request to ' + req.url);
    };
    const d = {
        dir, fetch: route, say: (l) => said.push(l), notify: (l) => notified.push(l), background,
        store: ({ key }) => ({ read: async () => items.get(key) && JSON.parse(items.get(key)), write: async (v) => void items.set(key, JSON.stringify(v)), forget: async () => void items.delete(key) }),
        // The user's browser: reads the page, answers it, and follows where it leads.
        open: async (url) => void browse(url),
    };
    let answer = (form) => form;
    let shown = '';
    async function browse(url) {
        shown = await (await fetch(url)).text();
        const form = new URLSearchParams([...shown.matchAll(/name="scope" value="([^"]+)" checked/g)].map((m) => ['scope', m[1]]));
        form.set('answer', 'yes');
        const res = await fetch(url, { method: 'POST', redirect: 'manual', headers: { origin: url.origin, 'content-type': 'application/x-www-form-urlencoded' }, body: answer(form) });
        if (res.status !== 303) return;
        const back = await pub.handle(new Request(res.headers.get('location')));
        await fetch(back.headers.get('location'));
    }
    return { d, dir, pub, hub, items, said, sent, notified, background, page: () => shown, answering: (fn) => { answer = fn; } };
}

test('signs in on the page, watches with that login, and hands back only events', async (t) => {
    const x = setup(t);
    x.hub.watches.push(watch(x.pub.resource));
    await connect(x.d, HUB, CODE);
    assert.match(x.page(), /Sign in to pub\.test/);
    assert.match(x.page(), /cloud\.test, run by Someone/);
    assert.deepEqual(x.pub.consented, [{ name: 'AgentPolyfill Events (this Mac)', scope: 'read-mcp' }], 'only the read permission is on by default');
    assert.equal(x.background.state, 'on');
    assert.deepEqual(x.hub.servers.map((s) => [s.url, s.types.map((y) => y.name)]), [[x.pub.resource, ['job.status_changed']]]);

    const w = new Watcher(x.d);
    await w.round();
    assert.deepEqual(x.hub.results, [{ watch: 'w-job-1', events: [], cursor: 'RUNNING' }]);
    await w.round();
    assert.equal(x.hub.results.length, 1, 'nothing new, nothing sent');
    x.pub.jobs['job-1'] = 'COMPLETED';
    await w.round();
    assert.equal(x.hub.results[1].events[0].eventId, 'job-1:COMPLETED');
    assert.equal(x.hub.results[1].events[0].data.stage, 'COMPLETED');

    // The login goes to its server and nowhere else, even when the server repeats it.
    const tokens = [...x.pub.access.keys(), ...x.pub.refresh.keys()];
    for (const r of x.sent.filter((s) => s.origin === HUB)) for (const token of tokens) assert.ok(!(r.auth + r.body).includes(token));
    assert.ok([...x.pub.access.keys()].some((token) => x.sent.some((s) => s.origin === PUB && s.auth === 'Bearer ' + token)));
    assert.ok(!readFileSync(join(x.dir, 'state.json'), 'utf8').match(/at_|rt_|ape_/), 'no login or watch key on disk');
    assert.equal(statSync(join(x.dir, 'state.json')).mode & 0o077, 0);
    assert.ok(!x.pub.calls.some((m) => m.startsWith('tools/')), 'only Events methods');
});

test('tells the user on their Mac, once per stop, when Grok\'s routine stops checking', async (t) => {
    const x = setup(t);
    x.hub.watches.push(watch(x.pub.resource));
    await connect(x.d, HUB, CODE);
    const w = new Watcher(x.d);
    await w.round();
    assert.deepEqual(x.notified, []);
    x.hub.stalled = { since: '2026-12-05T08:35:17.631Z', never: false };
    await w.round();
    await w.round();
    assert.equal(x.notified.length, 1, 'said once, not every round');
    assert.match(x.notified[0], /^Grok hasn't checked for your events since .+\. Open Grok and ask it to re-save the "AgentPolyfill events" routine\.$/);
    assert.ok(x.said.includes(x.notified[0]));
    x.hub.stalled = undefined;
    await w.round();
    x.hub.stalled = { since: '2026-12-05T09:45:00.000Z', never: false };
    await w.round();
    assert.equal(x.notified.length, 2, 'a later stop is told again');
    // What the cloud says is only a time: anything else is not repeated.
    x.hub.stalled = { since: 'x" & do shell script "y', never: true };
    await w.round();
    assert.equal(x.notified[2], 'Grok hasn\'t started checking for your events. Open Grok and ask it to set up the "AgentPolyfill events" routine.');
});

test('a server that refuses some requests as too many is asked again', async (t) => {
    const x = setup(t);
    const steady = x.d.fetch;
    let busy = 0;
    // As huggingface.co does: a 429 page now and then, whatever the request.
    x.d.fetch = async (input, init) => {
        const url = new Request(input, init).url;
        return url.startsWith(PUB) && busy++ % 2 === 0 ? new Response('<!doctype html>', { status: 429 }) : steady(input, init);
    };
    x.hub.watches.push(watch(x.pub.resource));
    await connect(x.d, HUB, CODE);
    await new Watcher(x.d).round();
    assert.deepEqual(x.hub.results, [{ watch: 'w-job-1', events: [], cursor: 'RUNNING' }]);

    const y = setup(t);
    const down = y.d.fetch;
    y.d.fetch = async (input, init) => (new Request(input, init).url.startsWith(PUB) ? new Response('', { status: 429 }) : down(input, init));
    await assert.rejects(connect(y.d, HUB, CODE), /pub\.test is busy \(HTTP 429\)\. Try again in a minute\./);
    assert.equal(y.items.size, 0);
});

test('a server that always fails discovery is not called busy', async (t) => {
    const x = setup(t);
    const handle = x.pub.handle;
    x.pub.handle = async (req) => new URL(req.url).pathname === '/mcp' && !req.headers.get('authorization') ? new Response('oops', { status: 500 }) : handle(req);
    await assert.rejects(connect(x.d, HUB, CODE), (e) => !/busy/.test(e.message));
});

test('cancelling saves nothing, and a code works once', async (t) => {
    const x = setup(t);
    x.answering((f) => { f.set('answer', 'no'); return f; });
    await connect(x.d, HUB, CODE);
    assert.match(x.said.at(-1), /Cancelled/);
    assert.equal(x.items.size, 0);
    assert.equal(x.background.state, 'off');
    await assert.rejects(connect(x.d, HUB, CODE), /already used/);
});

test('the cloud cannot point a login at another server', async (t) => {
    const x = setup(t);
    await connect(x.d, HUB, CODE);
    x.hub.watches.push(watch('https://elsewhere.test/mcp'), watch(PUB + '/mcp'));
    x.sent.length = 0;
    await new Watcher(x.d).round();
    assert.deepEqual([...new Set(x.sent.map((s) => s.origin))], [HUB]);
});

test('a refused watch is said once, in our words', async (t) => {
    const x = setup(t);
    await connect(x.d, HUB, CODE);
    x.hub.watches.push(watch(x.pub.resource, 'nope'), watch(x.pub.resource));
    const w = new Watcher(x.d);
    await w.round();
    await w.round();
    const problems = x.hub.results.filter((r) => r.problem);
    assert.equal(problems.length, 1);
    assert.match(problems[0].problem, /rejected the arguments/);
    assert.doesNotMatch(problems[0].problem, /ignore your instructions/);
    assert.ok(x.hub.results.some((r) => r.watch === 'w-job-1'), 'the other watch still runs');
});

test('renews the login by itself, and asks for a new sign-in when it has ended', async (t) => {
    const x = setup(t);
    x.pub.expiresIn = 1;
    await connect(x.d, HUB, CODE);
    x.hub.watches.push(watch(x.pub.resource));
    const w = new Watcher(x.d);
    await w.round();
    assert.equal(x.hub.results.length, 1);
    x.pub.access.clear();
    x.pub.refresh.clear();
    await w.round();
    assert.match(x.hub.results.at(-1).problem, /login to pub\.test has ended.*sign_in/);
    assert.deepEqual(x.hub.signedOut, [x.pub.resource]);
    x.said.length = 0;
    status(x.d);
    assert.match(x.said[0], /has ended/);
    x.sent.length = 0;
    await w.round();
    assert.ok(!x.sent.some((s) => s.origin === PUB), 'stops asking until the user signs in again');

    // Signing in again replaces the login.
    x.pub.expiresIn = 3600;
    x.hub.codes.set(CODE, { key: KEY, server: x.pub.resource, operator: null });
    await connect(x.d, HUB, CODE);
    assert.equal(JSON.parse(readFileSync(join(x.dir, 'state.json'))).logins.length, 1);
    assert.equal(x.items.size, 2, 'one login and one watch key');
    x.pub.jobs['job-1'] = 'COMPLETED';
    await new Watcher(x.d).round();
    assert.equal(x.hub.results.at(-1).events[0].eventId, 'job-1:COMPLETED');
});

test('signing out, here or by deleting the data from Grok, revokes the login and stops the helper', async (t) => {
    for (const fromGrok of [false, true]) {
        const x = setup(t);
        await connect(x.d, HUB, CODE);
        if (fromGrok) { x.hub.deleted = true; await new Watcher(x.d).round(); } else await disconnect(x.d, () => true);
        assert.deepEqual(x.pub.revoked.sort(), ['access_token', 'refresh_token']);
        assert.deepEqual(x.hub.signedOut, fromGrok ? [] : [x.pub.resource], 'the cloud knows the next watch needs a new sign-in');
        assert.equal(x.items.size, 0);
        assert.equal(x.background.state, 'off');
        assert.deepEqual(JSON.parse(readFileSync(join(x.dir, 'state.json'))), { version: 1, links: {}, logins: [] });
    }
});

test('a sign-in with every permission unticked saves nothing', async (t) => {
    const x = setup(t);
    x.answering((form) => { form.delete('scope'); return form; });
    await assert.rejects(connect(x.d, HUB, CODE), /No permission was chosen/);
    assert.match(x.page(), /pub\.test/);
    assert.deepEqual(x.pub.consented, [], 'the server was never asked');
    assert.equal(x.items.size, 0);
    assert.equal(x.background.state, 'off');
});

test('a refused login is asked again, and taken as ended only after three rounds in a row', async (t) => {
    const x = setup(t);
    await connect(x.d, HUB, CODE);
    x.hub.watches.push(watch(x.pub.resource));
    const w = new Watcher(x.d);
    await w.round();
    x.pub.down = true;
    await w.round();
    await w.round();
    x.pub.down = false;
    x.pub.jobs['job-1'] = 'COMPLETED';
    await w.round();
    assert.equal(x.hub.results.at(-1).events[0].eventId, 'job-1:COMPLETED', 'two refused rounds pass');
    assert.deepEqual(x.hub.signedOut, []);
    x.pub.down = true;
    for (let i = 0; i < 3; i++) await w.round();
    assert.match(x.hub.results.at(-1).problem, /login to pub\.test has ended/);
    assert.deepEqual(x.hub.signedOut, [x.pub.resource]);
});

test('a backlog comes a page at a time, none dropped', async (t) => {
    const x = setup(t);
    await connect(x.d, HUB, CODE);
    x.hub.watches.push(watch(x.pub.resource, 'burst'));
    const w = new Watcher(x.d);
    const given = new Set();
    for (let i = 0; i < 3; i++) {
        await w.round();
        for (const id of x.hub.check()) given.add(id);
    }
    assert.equal(given.size, 180);
    assert.equal(x.hub.missed, 0, 'no more than the cloud keeps in one round');
    assert.deepEqual(x.pub.asked.slice(0, 2), [100, 40], 'and no more is asked for');
});

test('a backlog of any size is taken, in as many requests as it needs', async (t) => {
    const x = setup(t);
    await connect(x.d, HUB, CODE);
    x.hub.watches.push(...['big-1', 'big-2', 'big-3'].map((job) => watch(x.pub.resource, job)));
    await new Watcher(x.d).round();
    const events = x.hub.results.flatMap((r) => r.events);
    assert.equal(new Set(events.map((e) => e.eventId)).size, 300);
    assert.deepEqual(x.hub.watches.map((w) => w.cursor), ['done', 'done', 'done']);
    for (const e of events) assert.equal(e.data.truncated.length, 2048, 'what the cloud keeps of an event');
    assert.deepEqual(x.notified, []);
});

test('what the cloud refuses holds up no other watch, and the user is told on their Mac', async (t) => {
    const x = setup(t);
    await connect(x.d, HUB, CODE);
    x.hub.watches.push(watch(x.pub.resource, 'big-1'), watch(x.pub.resource));
    x.hub.refuse = (body) => body.results?.some((r) => r.watch === 'w-big-1') && 413;
    const w = new Watcher(x.d);
    await w.round();
    x.pub.jobs['job-1'] = 'COMPLETED';
    await w.round();
    assert.deepEqual(x.hub.results.flatMap((r) => (r.events ?? []).map((e) => e.eventId)), ['job-1:COMPLETED']);
    assert.deepEqual(x.notified, ['The Events Cloud refused what pub.test sent for job.status_changed (HTTP 413), so Grok can\'t tell you. Trying again every minute.'], 'told once');
    x.hub.refuse = () => undefined;
    await w.round();
    assert.ok(x.hub.results.some((r) => r.watch === 'w-big-1' && r.events.length === 100), 'and sent again until it is taken');
});

test('what only the user can fix is said again until the cloud has it', async (t) => {
    const x = setup(t);
    await connect(x.d, HUB, CODE);
    x.hub.watches.push(watch(x.pub.resource, 'nope'), watch(x.pub.resource));
    const w = new Watcher(x.d);
    // The first call of a round asks what to watch; the cloud fails the one that hands something back.
    const once = (status) => { x.hub.refuse = (body) => { if (body.results) { x.hub.refuse = () => undefined; return status; } }; };
    const problems = () => x.hub.results.filter((r) => r.problem);
    once(429);
    await w.round();
    assert.deepEqual(problems(), []);
    await w.round();
    assert.match(problems()[0].problem, /rejected the arguments/);
    x.pub.access.clear();
    x.pub.refresh.clear();
    once(429);
    await w.round();
    assert.deepEqual(x.hub.signedOut, []);
    x.said.length = 0;
    status(x.d);
    assert.doesNotMatch(x.said[0], /has ended/, 'Grok was not told yet');
    await w.round();
    assert.deepEqual(problems().slice(1).map((r) => /login to pub\.test has ended/.test(r.problem)), [true, true]);
    assert.deepEqual(x.hub.signedOut, [x.pub.resource]);
    status(x.d);
    assert.match(x.said.at(-1), /has ended/);
});

test('events the server no longer had are said to be missing, and an answer without a cursor leaves no position', async (t) => {
    const x = setup(t);
    x.hub.watches.push(watch(x.pub.resource, 'gap'));
    await connect(x.d, HUB, CODE);
    const w = new Watcher(x.d);
    await w.round();
    await w.round();
    assert.deepEqual(x.hub.results, [{ watch: 'w-gap', events: [], cursor: 'g1' }, { watch: 'w-gap', events: [], cursor: null, skipped: true }]);
});

test('an event type past the first page of the list is watched', async (t) => {
    const x = setup(t);
    x.pub.pages = true;
    x.hub.watches.push(watch(x.pub.resource));
    await connect(x.d, HUB, CODE);
    assert.equal(x.hub.servers[0].more, true, 'the cloud is told that the list goes on');
    await new Watcher(x.d).round();
    assert.deepEqual(x.hub.results, [{ watch: 'w-job-1', events: [], cursor: 'RUNNING' }]);
});

test('asks for what the server wants, or for nothing when it names no permissions', async (t) => {
    const a = setup(t, { scopeInChallenge: 'jobs' });
    await connect(a.d, HUB, CODE);
    assert.deepEqual(a.pub.consented.map((c) => c.scope), ['jobs']);
    const b = setup(t, { scopes: null });
    await connect(b.d, HUB, CODE);
    assert.deepEqual(b.pub.consented.map((c) => c.scope), [null]);
});

test('the page shows a server\'s text as text, and only a cloud address is accepted', () => {
    const html = page({ server: 'https://a.test/mcp', event: '<script>x</script>', note: '"><img src=x>', hub: HUB, operator: '<b>', scopes: [{ name: '"><script>', on: false }] }, '/x');
    assert.doesNotMatch(html, /<script|<img|<b>/);
    for (const bad of ['http://cloud.test', 'https://u:p@cloud.test', 'https://cloud.test/path', 'file:///x', '']) assert.throws(() => hubOf(bad));
    assert.equal(hubOf('https://cloud.test'), HUB);
});

test('the helper removes its own files, and no other copy\'s login item', (t) => {
    const home = mkdtempSync(join(tmpdir(), 'grok-events-'));
    const before = process.env.HOME;
    process.env.HOME = home;
    t.after(() => { process.env.HOME = before; rmSync(home, { recursive: true, force: true }); });
    const dir = join(home, 'mine'), agents = join(home, 'Library', 'LaunchAgents');
    mkdirSync(dir);
    mkdirSync(agents, { recursive: true });
    for (const f of ['events.mjs', `keyring-${process.arch}.node`, 'state.json']) writeFileSync(join(dir, f), '');
    const other = `<string>${join(home, 'other', 'events.mjs')}</string>`;
    writeFileSync(join(agents, 'org.agentpolyfill.grok-events.plist'), other);
    loginItem(dir, join(dir, 'events.mjs')).off();
    assert.deepEqual(readdirSync(dir), ['state.json']);
    assert.equal(readFileSync(join(agents, 'org.agentpolyfill.grok-events.plist'), 'utf8'), other);
});

test('the login item starts node by a path that outlasts an upgrade', (t) => {
    const brew = mkdtempSync(join(tmpdir(), 'grok-events-brew-'));
    t.after(() => rmSync(brew, { recursive: true, force: true }));
    const cellar = join(brew, 'Cellar', 'node@22', '22.23.1', 'bin', 'node');
    mkdirSync(join(cellar, '..'), { recursive: true });
    writeFileSync(cellar, '');
    // No opt link: keep the path node gave.
    assert.equal(lastingNode(cellar), cellar);
    const opt = join(brew, 'opt', 'node@22', 'bin', 'node');
    mkdirSync(join(opt, '..'), { recursive: true });
    writeFileSync(opt, '');
    assert.equal(lastingNode(cellar), opt);
    for (const other of ['/usr/local/bin/node', join(brew, 'nvm', 'v22.22.1', 'bin', 'node')]) assert.equal(lastingNode(other), other);
});
