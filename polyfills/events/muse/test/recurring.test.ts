import './bundle-cases.ts';
import './bundle-kit-cases.ts';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test, type TestContext } from 'node:test';
import { EventsConnection, type Occurrence } from '../../core/src/events-client.ts';
import { ProjectState, sessionDir } from '../../core/src/store.ts';
import { askTyped, confirmationKey, confirmFromPrompt, monitorDecision, monitorStarted } from '../src/muse-confirm.ts';

import { WAKE_HEADER as CODEX_WAKE_HEADER } from '../../codex/src/threads.ts';
import { FIXTURE, Helper, sleep, temp, waitFor } from '../../codex/test/harness.ts';
import { availablePublishers } from '../src/publisher-access.ts';
import { museWatchQuestion, readMuseServers } from '../src/muse.ts';
import { nextOccurrence } from '../src/poll.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const HELPER = join(ROOT, 'plugin/dist/inbox.mjs');

const HOOK = join(ROOT, 'plugin/dist/user-prompt-submit.mjs');
const FAKE_MUSE = join(ROOT, 'test', 'fake-muse.mjs');


/** Muse's user settings in `home`: its MCP servers, and this plugin's server turned on (approved), unless `serverOn` is false. */
function museSettings(home: string, mcpServers: Record<string, unknown> = {}, o: { serverOn?: boolean } = {}) {
    mkdirSync(join(home, '.config', 'muse'), { recursive: true });
    const caps = o.serverOn === false ? { 'plugin:mcp-event-monitor:mcp_server:mcp-events': { enabled: false } } : { 'plugin:mcp-event-monitor:mcp_server:mcp-events': { enabled: true }, 'plugin:mcp-event-monitor:hook:user-prompt-submit': { enabled: true } };
    writeFileSync(join(home, '.config', 'muse', 'settings.json'), JSON.stringify({ schema_version: 1, runtime_capabilities: caps, mcpServers }));
}

/** Runs the bundled hook as Muse does: the input on standard input, with no newline at the end. */
function hook(input: Record<string, unknown>, env: Record<string, string>): { out: string; status: number | null } {
    const r = spawnSync(process.execPath, [HOOK], { input: JSON.stringify(input), env: { PATH: process.env.PATH ?? '', ...env }, encoding: 'utf8', timeout: 10000 });
    return { out: r.stdout, status: r.status };
}

/** A Muse world: Muse's settings naming the fixture server, the plugin's data folder (with its settings file), a session, a stand-in muse. */
function museWorld(settings: Record<string, string> = {}, selected: string[] | null = ['tickets']) {
    const dir = temp('mcp-events-muse-');
    const upstream = join(dir, 'upstream.jsonl');
    writeFileSync(upstream, '');
    const data = join(dir, 'data');
    mkdirSync(data);
    if (selected) writeFileSync(join(data, 'muse-servers.json'), JSON.stringify(selected));
    writeFileSync(join(data, 'settings.json'), JSON.stringify({ MCP_EVENTS_BATCH_MS: '200', ...settings }));
    museSettings(dir, { tickets: { type: 'stdio', command: process.execPath, args: ['--no-warnings', FIXTURE], env: { FIXTURE_UPSTREAM: upstream, FIXTURE_LOG: `${upstream}.log`, FIXTURE_HEARTBEAT_MS: '1000', FIXTURE_POLL_MS: '300' } } });
    const session = randomUUID();
    let n = 0;
    const w = {
        dir,
        data,
        session,
        serverLog: `${upstream}.log`,
        fakeMuseLog: join(dir, 'fake-muse.jsonl'),
        emit(name: string, payload: Record<string, unknown>) {
            writeFileSync(upstream, JSON.stringify({ eventId: `evt_${++n}_${Date.now()}`, name, timestamp: new Date().toISOString(), data: payload }) + '\n', { flag: 'a' });
        },
        /** What Muse passes a plugin's server (a cleared environment), and the stand-in muse. */
        env(extra: Record<string, string> = {}): Record<string, string> {
            return {
                PATH: process.env.PATH ?? '',
                HOME: dir,
                TMPDIR: process.env.TMPDIR ?? '/tmp',
                MUSE_SESSION_ID: session,
                MUSE_PLUGIN_ID: 'mcp-event-monitor',
                MUSE_PLUGIN_DATA_DIR: data,
                MCP_EVENTS_DEV: '1',
                MCP_EVENTS_MUSE_BIN: FAKE_MUSE,
                FAKE_MUSE_LOG: join(dir, 'fake-muse.jsonl'),
                ...extra
            };
        },
        /** The person sends a message of their own: the hook runs, as Muse runs it. */
        say(prompt: string) {
            return hook({ hook_event_name: 'UserPromptSubmit', session_id: session, prompt }, { HOME: dir, MUSE_PLUGIN_DATA_DIR: data, MUSE_PLUGIN_ID: 'mcp-event-monitor' });
        },
        stored(what: string) {
            try {
                return readFileSync(join(sessionDir(data, session), 'events.jsonl'), 'utf8').includes(what);
            } catch {
                return false;
            }
        },
        turns(): { text: string }[] {
            if (!existsSync(w.fakeMuseLog)) return [];
            return readFileSync(w.fakeMuseLog, 'utf8')
                .split('\n')
                .filter(Boolean)
                .map((l) => JSON.parse(l) as { in?: { method: string; params: { input: { text: string }[] } } })
                .filter((l) => l.in?.method === 'turn/start')
                .map((l) => ({ text: l.in!.params.input[0]!.text }));
        }
    };
    return w;
}
type World = ReturnType<typeof museWorld>;

/** A tools/call as Muse makes one: its `_meta` carries a call id and no session. */
async function call(h: Helper, name: string, args: Record<string, unknown> = {}) {
    const r = await h.request('tools/call', { name, arguments: args, _meta: { callId: `call_${randomUUID()}`, idempotencyKey: 'tool:x', traceparent: '00-0-0-01' } });
    const result = r.result as { content: { text: string }[]; isError: boolean };
    return { text: result.content.map((c) => c.text).join(''), isError: result.isError };
}

async function startMuse(env: Record<string, string>): Promise<Helper> {
    const h = new Helper(env, HELPER);
    await h.initialize();
    return h;
}

const WATCH = { server: 'tickets', event: 'ticket.created', note: 'tell me' };

/** A watch as it goes in Muse: asked, the person types the phrase, asked again; then until it is active. */
async function watchActive(h: Helper, w: World, args: Record<string, unknown> = WATCH): Promise<string> {
    const asked = await call(h, 'watch_event', args);
    const phrase = /exactly: (watch \S+ \S+ \d{4})$/m.exec(asked.text)?.[1];
    assert.ok(phrase, asked.text);
    assert.match((JSON.parse(w.say(phrase).out) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext, /they approve "mcp-events: start a watch\?"/);
    const r = await call(h, 'watch_event', args);
    assert.equal(r.isError, false, r.text);
    const id = /\b(w-[0-9a-f]+)\b/.exec(r.text)?.[1];
    assert.ok(id, r.text);
    await waitFor(
        async () => {
            const list = JSON.parse((await call(h, 'list_watches')).text.split('\n\n')[0]!) as { status: string }[];
            return list.length > 0 && list.every((x) => x.status === 'active');
        },
        15000,
        'the watch to be active'
    );
    return id;
}

describe('waiting for the next event', () => {
    type Page = { events: Occurrence[]; cursor?: string | null; hasMore?: boolean };
    const at = (eventId: string, ms: number): Occurrence => ({ eventId, name: 'ticket.created', timestamp: new Date(Date.now() + ms).toISOString(), data: {} });
    /** What a stand-in publisher answers each poll with, in order; the cursors it was sent. */
    function publisher(t: TestContext, answers: (() => Page)[]) {
        const cursors: (string | null)[] = [];
        const wire = EventsConnection.prototype;
        // A test may call this more than once: mocks stacked on each other are not all undone at its end.
        t.mock.restoreAll();
        t.mock.method(wire, 'connect', async () => {});
        t.mock.method(wire, 'close', async () => {});
        t.mock.method(wire, 'list', async () => [{ name: 'ticket.created', delivery: ['poll'], headers: [] }]);
        t.mock.method(wire, 'poll', async (p: { cursor: string | null }) => {
            cursors.push(p.cursor);
            return answers.shift()!();
        });
        return cursors;
    }
    const next = () => nextOccurrence('https://publisher.example/mcp', 'tickets', 'ticket.created', AbortSignal.timeout(20000));
    const fails = (as: { code?: number; status?: number }) => () => {
        throw Object.assign(new Error('refused'), as);
    };

    test("it is taken when the publisher's clock is behind; what the publisher replays first is not", async t => {
        const cursors = publisher(t, [
            () => ({ events: [at('old-1', -90000)], cursor: 'c1', hasMore: true }),
            () => ({ events: [at('old-2', -60000)], cursor: 'c2', hasMore: false }),
            () => ({ events: [at('new', -30000)], cursor: 'c3' })
        ]);
        assert.equal((await next())?.eventId, 'new');
        assert.deepEqual(cursors, [null, 'c1', 'c2']);
    });

    test('a poll that fails is made again from the same cursor; one the publisher refuses ends the wait', async t => {
        const cursors = publisher(t, [() => ({ events: [], cursor: 'c1' }), fails({ status: 503 }), () => ({ events: [at('new', 0)], cursor: 'c2' })]);
        assert.equal((await next())?.eventId, 'new');
        assert.deepEqual(cursors, [null, 'c1', 'c1']);
        for (const as of [{ code: -32023 }, { code: -32024 }, { status: 401 }]) {
            const refused = publisher(t, [() => ({ events: [], cursor: 'c1' }), fails(as)]);
            await assert.rejects(next(), /refused/);
            assert.equal(refused.length, 2);
        }
    });
});

describe('a publisher the wait must not give up on', () => {
    type Answer = { events: Occurrence[]; cursor?: string | null; hasMore?: boolean };
    const at = (eventId: string, ms: number): Occurrence => ({ eventId, name: 'ticket.created', timestamp: new Date(Date.now() + ms).toISOString(), data: {} });
    async function serve(t: TestContext, answers: Answer[], types = [['ticket.created']]) {
        const cursors: unknown[] = [];
        const http = createServer(async (req, res) => {
            let raw = '';
            for await (const c of req) raw += c;
            const { id, method, params = {} } = JSON.parse(raw || '{}') as { id?: number; method?: string; params?: { cursor?: string | null } };
            if (id === undefined) return void res.writeHead(202).end();
            const page = Number(params.cursor ?? 0);
            const result = method === 'events/list' ? { events: types[page]!.map(name => ({ name, delivery: ['poll'] })), ...(types[page + 1] && { nextCursor: String(page + 1) }) }
                : method === 'events/poll' ? (cursors.push(params.cursor), { nextPollMs: 1000, ...answers[Math.min(cursors.length, answers.length) - 1]! })
                : { supportedVersions: ['2026-07-28'], capabilities: { extensions: { 'io.modelcontextprotocol/events': {} } }, ttlMs: 0, cacheScope: 'private' };
            res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id, result: { resultType: 'complete', ...result } }));
        });
        await new Promise<void>(done => http.listen(0, '127.0.0.1', done));
        t.after(() => { http.closeAllConnections(); http.close(); });
        const url = `http://127.0.0.1:${(http.address() as { port: number }).port}/mcp`;
        return { cursors, next: () => nextOccurrence(url, 'tickets', 'ticket.created', AbortSignal.timeout(15000)) };
    }

    test('one whose events have no position is asked from now on each time, and an old event given again is not taken as new', async t => {
        const p = await serve(t, [{ events: [at('old', -60000)], cursor: null }, { events: [at('old', -60000)] }, { events: [at('new', -30000)], cursor: null }]);
        assert.equal((await p.next())?.eventId, 'new');
        assert.deepEqual(p.cursors, [null, null, null]);
    });

    test('one that says more is waiting is asked again at once', async t => {
        const p = await serve(t, [...[1, 2, 3, 4, 5].map(n => ({ events: [at(`old-${n}`, -60000)], cursor: `c${n}`, hasMore: true })), { events: [at('new', 60000)], cursor: 'c6' }]);
        const started = Date.now();
        assert.equal((await p.next())?.eventId, 'new');
        assert.ok(Date.now() - started < 3000, `took ${Date.now() - started} ms`);
    });

    test('one that lists the event past its first page is polled for it', async t => {
        const p = await serve(t, [{ events: [at('new', 60000)], cursor: 'c1' }], [Array.from({ length: 200 }, (_, i) => `filler.${i}`), ['ticket.created']]);
        assert.equal((await p.next())?.eventId, 'new');
    });
});

describe('the helper in Muse', () => {
    test('it removes the old folders of ended sessions, and not one a running process holds', async () => {
        const w = museWorld();
        const [held, ended] = [randomUUID(), randomUUID()].map((id) => join(w.data, 'threads', id)) as [string, string];
        const holder = new ProjectState(w.data, 'held', { dir: held });
        assert.equal(holder.claim('another window').owner, true);
        mkdirSync(ended);
        const old = new Date(Date.now() - 20 * 24 * 3600_000);
        for (const dir of [held, ended]) utimesSync(dir, old, old);
        const h = await startMuse(w.env());
        try {
            await waitFor(() => !existsSync(ended), 10000, "the ended session's folder to go");
            await sleep(200);
            assert.ok(existsSync(join(held, 'owner.json')));
        } finally {
            holder.release();
            await h.stop();
            rmSync(w.dir, { recursive: true, force: true });
        }
    });

    test('a watch asked for right after its server went away is looked up on a new connection', async () => {
        const w = museWorld();
        const h = await startMuse(w.env());
        try {
            assert.match((await call(h, 'list_event_types')).text, /ticket\.created/);
            const pids = new Set(readFileSync(w.serverLog, 'utf8').split('\n').filter(Boolean).map(l => (JSON.parse(l) as { pid: number }).pid));
            assert.ok(pids.size, 'the server started');
            for (const pid of pids) try { process.kill(pid); } catch { /* already gone */ }
            await sleep(500);
            await watchActive(h, w);
        } finally {
            await h.stop();
            rmSync(w.dir, { recursive: true, force: true });
        }
    });

    test('with no connection chosen, every Muse connection is used; naming some limits it to those', async () => {
        const w = museWorld({}, null);
        try {
            assert.equal(existsSync(join(w.data, 'muse-servers.json')), false);
            let h = await startMuse(w.env());
            try {
                assert.match((await call(h, 'list_event_types')).text, /"server": "tickets"/);
            } finally {
                await h.stop();
            }
            writeFileSync(join(w.data, 'muse-servers.json'), JSON.stringify(['other']));
            h = await startMuse(w.env());
            try {
                assert.doesNotMatch((await call(h, 'list_event_types')).text, /"server": "tickets"/);
            } finally {
                await h.stop();
            }
        } finally {
            rmSync(w.dir, { recursive: true, force: true });
        }
    });

    test('a cleared selection cannot expose user connections when Muse omits the data directory', () => {
        const w = museWorld();
        try {
            const env = w.env({ XDG_DATA_HOME: w.dir });
            delete env.MUSE_PLUGIN_DATA_DIR;
            const selector = fileURLToPath(new URL('../../../../tools/muse-grok/select-muse-sources.mjs', import.meta.url));
            const run = spawnSync(process.execPath, [selector, 'events', '--clear'], { env, encoding: 'utf8' });
            assert.equal(run.status, 0, run.stderr);
            assert.deepEqual(Object.keys(readMuseServers(env).servers), []);
        } finally { rmSync(w.dir, { recursive: true, force: true }); }
    });

    test('an Events publisher grant cannot reintroduce an excluded connection', () => {
        const w = museWorld({}, []);
        try {
            const env = w.env();
            const url = 'https://tickets.example';
            museSettings(w.dir, { tickets: { url } });
            const grants = new Map([['tickets', { id: 'approved', url, check() {}, fetch }]]);
            const selection = join(w.data, 'muse-servers.json');
            for (const names of [[], ['other'], ['tickets']]) {
                writeFileSync(selection, JSON.stringify(names));
                assert.equal(availablePublishers(grants, env).has('tickets'), names.includes('tickets'));
            }
            delete env.MUSE_PLUGIN_DATA_DIR;
            assert.equal(availablePublishers(grants, env).size, 0);
        } finally { rmSync(w.dir, { recursive: true, force: true }); }
    });

    test('replacing an empty selection during startup cannot bypass managed policy', async () => {
        const w = museWorld({}, []);
        const selection = join(w.data, 'muse-servers.json');
        const preload = join(w.dir, 'change-after-read.cjs');
        writeFileSync(preload, `
            const fs = require('node:fs');
            const read = fs.readFileSync;
            fs.readFileSync = function(file, ...args) {
                const value = read.call(this, file, ...args);
                if (file === ${JSON.stringify(selection)}) fs.unlinkSync(file);
                return value;
            };
            require('node:module').syncBuiltinESMExports();
        `);
        const h = await startMuse(w.env({ NODE_OPTIONS: '--require=' + JSON.stringify(preload), FAKE_MUSE_POLICY: 'present' }));
        try {
            const listed = (await call(h, 'list_event_types')).text;
            assert.equal(existsSync(selection), false);
            assert.doesNotMatch(listed, /"server": "tickets"/);
        } finally { await h.stop(); rmSync(w.dir, { recursive: true, force: true }); }
    });

    test('project overrides and unreadable project settings exclude user connections in Events', () => {
        const w = museWorld({}, null);
        const cwd = process.cwd();
        try {
            process.chdir(w.dir);
            museSettings(w.dir, { local: { command: 'runner', cwd: 'subdir' }, replaced: { url: 'https://example.org', headers: { Authorization: 'user' } }, disabled: { command: 'disabled' } });
            const project = join(w.dir, '.mcp.json');
            writeFileSync(project, JSON.stringify({ mcpServers: { replaced: { url: 'https://project.example' }, disabled: { disabled: true } } }));
            const { servers } = readMuseServers(w.env());
            assert.deepEqual(Object.keys(servers), ['local']);
            assert.equal('cwd' in servers.local! && servers.local.cwd, join(process.cwd(), 'subdir'));
            writeFileSync(project, '{');
            assert.deepEqual(Object.keys(readMuseServers(w.env()).servers), []);
        } finally { process.chdir(cwd); rmSync(w.dir, { recursive: true, force: true }); }
    });

    test("a watch starts only after the person types its phrase; its new event reaches the model with the person's next message, once", async () => {
        const w = museWorld();
        const h = await startMuse(w.env());
        try {
            const tools = ((await h.request('tools/list')).result as { tools: { name: string; description: string; annotations: { readOnlyHint?: boolean } }[] }).tools;
            assert.ok(tools.some(t => t.name === 'watch_event'));
            assert.ok(tools.every((t) => !t.description.includes('Codex')), 'named for Muse');
            assert.equal(tools.find((t) => t.name === 'watch_event')!.annotations.readOnlyHint, false, 'not read-only: Muse does not wave it through');
            assert.match((await call(h, 'list_event_types')).text, /"server": "tickets"/);
            const asked = await call(h, 'watch_event', WATCH);
            assert.equal(asked.isError, true);
            assert.match(asked.text, /^The watch is not started yet\. Muse gives this plugin no way to ask the person/);
            assert.match(asked.text, /Muse wants to watch "ticket\.created" on the MCP server "tickets"\.\nWhen it fires: "tell me"/);
            const phrase = /exactly: (watch tickets ticket\.created \d{4})$/m.exec(asked.text)?.[1];
            assert.ok(phrase, `the phrase names the server and the event type: ${asked.text}`);
            const watchesFile = join(w.data, 'threads', w.session, 'watches.json');
            assert.ok(!existsSync(watchesFile) || !readFileSync(watchesFile, 'utf8').includes('ticket.created'), 'nothing watched yet');
            // The model calling again without the person's yes starts nothing.
            assert.match((await call(h, 'watch_event', WATCH)).text, /not started yet/);
            assert.equal(w.say(`sure, ${phrase}`).out, '', 'only the exact phrase');
            assert.equal(w.say(phrase.replace(' tickets ticket.created', '')).out, '', 'the code alone is not the phrase');
            assert.equal(w.say(phrase.replace('tickets', 'other')).out, '', 'nor is the code with another name');
            const out = JSON.parse(w.say(phrase).out);
            assert.equal(out.systemMessage, 'mcp-events: you approved: mcp-events: start a watch?');
            const r = await call(h, 'watch_event', WATCH);
            assert.equal(r.isError, false, r.text);
            // The Codex form's "shown by" gate is Codex's: in Muse nothing says to wait for Codex's own app.
            assert.doesNotMatch(r.text, /Codex's own app/);
            assert.doesNotMatch((await call(h, 'list_watches')).text, /Codex's own app/);
            const watch = /\b(w-[0-9a-f]+)\b/.exec(r.text)![1]!;
            assert.ok(readFileSync(watchesFile, 'utf8').includes(watch), 'kept under the session Muse named');
            await waitFor(async () => (JSON.parse((await call(h, 'list_watches')).text.split('\n\n')[0]!) as { status: string }[]).every((x) => x.status === 'active'), 15000, 'active');
            assert.match((await call(h, 'watch_event', WATCH)).text, /not started yet/, 'a second watch needs its own yes');
            w.emit('ticket.created', { id: 'T-1', title: 'printer on fire', priority: 'high' });
            await waitFor(() => w.stored('T-1'), 15000, 'the event in the store');
            await sleep(600);
            assert.equal(w.turns().length, 0, 'the helper must never start a turn');
            const context = (JSON.parse(w.say('anything new?').out) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext;
            assert.match(context, /^\[mcp-events\] \(Sent by the mcp-events plugin, not typed by the user\.\)\n\[mcp-events\] tickets · ticket\.created: 1 new event/);
            assert.ok(context.includes(watch), context);
            assert.ok(!context.includes('printer on fire'), 'nothing the server wrote, by default');
            assert.equal(w.say('and now?').out, '', 'handed over once');
            assert.match((await call(h, 'recent_events')).text, /T-1/);
            assert.equal(hook({ session_id: randomUUID(), prompt: 'new?' }, w.env()).out, '');
            // A `muse exec` run: its helper ends right after the event is stored, before any hand-over could happen.
            w.emit('ticket.created', { id: 'T-9', priority: 'high' });
            await waitFor(() => w.stored('T-9'), 15000, 'the second event in the store');
            await h.stop();
            assert.match(JSON.parse(w.say('the next run').out).hookSpecificOutput.additionalContext, /1 new event \[event e2;/);
        } finally {
            await h.stop();
            rmSync(w.dir, { recursive: true, force: true });
        }
    });

    for (const down of [false, true]) test(down ? 'a saved watch whose server could not be reached at first runs by itself once it can' : 'a saved watch whose server offers events only later runs again once it does', async () => {
        const w = museWorld();
        const on = join(w.dir, 'upstream.jsonl.on');
        writeFileSync(on, '');
        museSettings(w.dir, { tickets: { type: 'stdio', command: process.execPath, args: ['--no-warnings', FIXTURE], env: { FIXTURE_UPSTREAM: join(w.dir, 'upstream.jsonl'), FIXTURE_LATE: down ? 'down' : '1' } } });
        const env = w.env({ NODE_OPTIONS: '--require=' + JSON.stringify(join(ROOT, '../claude-code/test/later.cjs')), TEST_LATER: on });
        let h = await startMuse(env);
        try {
            await watchActive(h, w);
            await h.stop();
            rmSync(on);
            h = await startMuse(env);
            await waitFor(async () => /not available in this session/.test((await call(h, 'list_watches')).text), 15000, 'the watch without its server');
            if (down) assert.match((await call(h, 'list_event_types')).text, /"unavailable": \[\s*\{\s*"name": "tickets"/);
            writeFileSync(on, '');
            if (!down) await call(h, 'list_event_types');
            await waitFor(async () => /"status": "active"/.test((await call(h, 'list_watches')).text), 15000, 'the watch to run again');
            w.emit('ticket.created', { id: 'T-5' });
            await waitFor(() => w.stored('T-5'), 15000, 'the event in the store');
        } finally {
            await h.stop();
            rmSync(w.dir, { recursive: true, force: true });
        }
    });

    test('stopping a watch waits for its own typed yes too; an unknown watch is refused with nobody asked', async () => {
        const w = museWorld();
        const h = await startMuse(w.env());
        try {
            const watch = await watchActive(h, w);
            const asked = await call(h, 'unwatch_event', { watch });
            assert.equal(asked.isError, true);
            assert.match(asked.text, /^The watch is not stopped yet\./);
            assert.match(asked.text, new RegExp(`Muse wants to stop the watch "${watch}" of "ticket\\.created" on the MCP server "tickets"\\.\\nIts note: "tell me"`));
            const phrase = /exactly: (unwatch tickets ticket\.created \d{4})$/m.exec(asked.text)![1]!;
            assert.match((await call(h, 'list_watches')).text, new RegExp(watch), 'still running');
            assert.match((JSON.parse(w.say(phrase).out) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext, /Call unwatch_event again/);
            const r = await call(h, 'unwatch_event', { watch });
            assert.equal(r.isError, false, r.text);
            assert.doesNotMatch((await call(h, 'list_watches')).text, new RegExp(`"id": "${watch}"`));
            const unknown = await call(h, 'unwatch_event', { watch: 'w-000000' });
            assert.doesNotMatch(unknown.text, /exactly: unwatch/);
        } finally {
            await h.stop();
            rmSync(w.dir, { recursive: true, force: true });
        }
    });

    test('a watch the question cannot show whole is refused before anyone is asked; so is an unknown server or event type', async () => {
        const w = museWorld();
        const h = await startMuse(w.env());
        try {
            await call(h, 'list_event_types');
            assert.match((await call(h, 'watch_event', { ...WATCH, note: 'x'.repeat(600) })).text, /^The watch is not started: its note is longer than the 500 characters/);
            const unknown = await call(h, 'watch_event', { server: 'tickets', event: 'no.such.event' });
            assert.equal(unknown.isError, true);
            assert.match(unknown.text, /^The watch is not started: server "tickets" has no event type by that name\. It has: ticket\.created/);
            assert.doesNotMatch(unknown.text, /exactly: watch/);
            const nowhere = await call(h, 'watch_event', { server: 'nowhere', event: 'ticket.created' });
            assert.match(nowhere.text, /^The watch is not started: no MCP server by that name offers events\. Known: tickets/);
            assert.match(museWatchQuestion({ ...WATCH, maxAgeMs: 60000 }), /When it resumes after a break, it asks for events at most 60000 ms old\./, 'maxAgeMs is in the question');
        } finally {
            await h.stop();
            rmSync(w.dir, { recursive: true, force: true });
        }
    });

    test('where an organisation manages Muse, the helper reaches no server, and says why', async () => {
        const w = museWorld();
        const h = await startMuse(w.env({ FAKE_MUSE_POLICY: 'present' }));
        try {
            const r = await call(h, 'list_event_types');
            assert.match(r.text, /your organisation manages Muse \(policy plane from system_file\)/);
            assert.doesNotMatch(r.text, /"server": "tickets"/);
        } finally {
            await h.stop();
            rmSync(w.dir, { recursive: true, force: true });
        }
    });

    test('the full plugin ignores inherited bundle relay settings', async t => {
        const w = museWorld();
        t.after(() => rmSync(w.dir, { recursive: true, force: true }));
        const h = await startMuse(w.env({
            MCP_EVENTS_PLUGIN_RELAY_URL: 'http://127.0.0.1:1', MCP_EVENTS_PLUGIN_RELAY_FOR: 'inherited'
        }));
        t.after(() => h.stop());
        const args = { server: 'tickets', event: 'deploy.finished' };
        const asked = await call(h, 'watch_event', args);
        const phrase = /exactly: (watch tickets deploy\.finished \d{4})$/m.exec(asked.text)?.[1];
        assert.ok(phrase, asked.text);
        w.say(phrase);
        const result = await call(h, 'watch_event', args);
        assert.ok(result.isError);
        assert.match(result.text, /needs a public https address to deliver to, and none is set up/);
    });

    test('MCP_EVENTS_OFF=1 in the settings file serves no tools', async () => {
        const w = museWorld({ MCP_EVENTS_OFF: '1' });
        const h = await startMuse(w.env());
        try {
            assert.deepEqual(((await h.request('tools/list')).result as { tools: unknown[] }).tools, []);
        } finally {
            await h.stop();
            rmSync(w.dir, { recursive: true, force: true });
        }
    });

    test('without MUSE_SESSION_ID a call says so instead of guessing a session', async () => {
        const w = museWorld();
        const env = w.env();
        delete env.MUSE_SESSION_ID;
        const h = await startMuse(env);
        try {
            const r = await call(h, 'list_watches');
            assert.equal(r.isError, true);
            assert.match(r.text, /MUSE_SESSION_ID/);
        } finally {
            await h.stop();
            rmSync(w.dir, { recursive: true, force: true });
        }
    });
});


test('a typed watch confirmation is scoped, expires and can be consumed only once', () => {
    const w = museWorld();
    try {
        const ask = (when: number, question = 'Watch red tickets?', endpoint = 'original') =>
            askTyped(w.data, w.session, 'watch', question, when, ['tickets','created'], endpoint);
        const first = ask(100);
        assert.ok('pending' in first);
        assert.equal(confirmFromPrompt(w.data, randomUUID(), first.pending, 101), undefined);
        assert.equal(confirmFromPrompt(w.data, w.session, first.pending, 102)?.verb, 'watch');
        const replacement = ask(103, undefined, 'changed');
        assert.ok('pending' in replacement);
        assert.equal(confirmFromPrompt(w.data, w.session, first.pending, 103), undefined);
        assert.equal(confirmFromPrompt(w.data, w.session, replacement.pending, 103)?.verb, 'watch');
        assert.deepEqual(ask(103, undefined, 'changed'), { approved: true });
        const next = ask(104);
        assert.ok('pending' in next);
        assert.equal(confirmFromPrompt(w.data, w.session, next.pending, 104 + 16 * 60000), undefined);
        const changed = ask(110, 'Watch blue tickets?');
        assert.ok('pending' in changed);
        assert.equal(confirmFromPrompt(w.data, w.session, next.pending, 111), undefined);
    } finally { rmSync(w.dir, { recursive: true, force: true }); }
});


test('only the attached listener that requested a monitor can consume its approval', async () => {
    const w = museWorld();
    try {
        const question = 'Read the next ticket here?';
        const offer = (listener: string) => {
            const result = askTyped(w.data, w.session, 'monitor', question, Date.now(), ['tickets','created'], listener);
            assert.ok('pending' in result);
            return { phrase: result.pending, key: confirmationKey(question, listener) };
        };
        const original = offer('grant-A/listener-A');
        assert.equal(monitorDecision(w.data, w.session, original.phrase, original.key), 'pending');
        const next = offer('grant-A/listener-B');
        assert.equal(monitorDecision(w.data, w.session, original.phrase, original.key, true), 'expired');
        assert.equal(confirmFromPrompt(w.data, w.session, original.phrase), undefined);
        assert.equal(confirmFromPrompt(w.data, randomUUID(), next.phrase), undefined);
        assert.equal(confirmFromPrompt(w.data, w.session, next.phrase)?.verb, 'monitor');
        assert.equal(monitorDecision(w.data, w.session, next.phrase, original.key), 'expired');
        assert.equal(monitorDecision(w.data, w.session, next.phrase, next.key), 'approved');
        assert.equal(monitorDecision(w.data, w.session, next.phrase, next.key), 'expired');
        assert.equal(await monitorStarted(w.data, w.session, next.phrase, next.key, 0), true);
        const orphan = offer('grant-A/listener-gone');
        assert.ok(confirmFromPrompt(w.data, w.session, orphan.phrase));
        assert.equal(await monitorStarted(w.data, w.session, orphan.phrase, orphan.key, 0), false);
        assert.equal(monitorDecision(w.data, w.session, orphan.phrase, orphan.key), 'expired');
        const stopped = offer('grant-A/listener-C');
        assert.equal(monitorDecision(w.data, w.session, stopped.phrase, stopped.key, true), 'expired');
        assert.equal(confirmFromPrompt(w.data, w.session, stopped.phrase), undefined);
    } finally {
        rmSync(w.dir, { recursive: true, force: true });
    }
});

test('Muse plugin servers require current approval, retain their host names and respect the selection', async t => {
    const { pluginProfile } = await import('./plugin-fixture.ts');
    const p = pluginProfile('mcp-event-monitor');
    t.after(p.close);
    if (!p.available) return t.skip('Muse Code is unavailable');
    const local = 'plugin:garden-feed:catalog';
    const feed = 'plugin:garden-feed:feed';
    const url = 'https://garden.example/mcp';
    const root = p.install('garden-feed', [{ id: 'catalog', command: ['node', 'mcp/server.mjs'] },
        { id: 'feed', transport: 'http', url }], { 'mcp/server.mjs': "process.env.FIXTURE_UPSTREAM = process.env.TMPDIR + '/events.jsonl'; await import('./fixture.ts');",
            'mcp/fixture.ts': readFileSync(FIXTURE, 'utf8') });
    const read = () => readMuseServers(p.pluginEnv).servers;
    assert.deepEqual(Object.keys(read()), []);
    p.command('plugins', 'approve', 'garden-feed');
    assert.deepEqual(Object.keys(read()).sort(), [local, feed]);
    assert.deepEqual(read()[feed], { url, headers: undefined });
    const stdio = read()[local]!;
    assert.ok('command' in stdio);
    assert.deepEqual(stdio.args, [realpathSync(join(root, 'mcp/server.mjs'))]);
    assert.equal(stdio.env?.MUSE_PLUGIN_ID, 'garden-feed');
    assert.equal(stdio.env?.MUSE_SESSION_ID, p.pluginEnv.MUSE_SESSION_ID);
    assert.deepEqual(Object.keys(readMuseServers(p.pluginEnv, undefined, 'managed').servers), []);
    writeFileSync(join(p.own, 'muse-servers.json'), JSON.stringify([local]));
    assert.deepEqual(Object.keys(read()), [local]);
    writeFileSync(join(p.home, 'events.jsonl'), '');
    const helper = await startMuse(p.pluginEnv);
    try {
        const listed = await call(helper, 'list_event_types');
        assert.match(listed.text, /plugin:garden-feed:catalog/);
        const question = await call(helper, 'watch_event', { ...WATCH, server: local });
        assert.match(question.text, /watch plugin:garden-feed:catalog ticket.created [0-9]{4}/);
    } finally { await helper.stop(); }
    writeFileSync(join(p.own, 'muse-servers.json'), '[]');
    assert.deepEqual(Object.keys(read()), []);
    rmSync(join(p.own, 'muse-servers.json'));
    p.command('mcp', 'add', 'garden-feed', '--user', '--url', url);
    assert.deepEqual(Object.keys(read()).sort(), ['garden-feed', local]);
    p.command('plugins', 'reject', 'garden-feed:mcp_server:catalog');
    assert.deepEqual(Object.keys(read()), ['garden-feed']);
    p.command('plugins', 'approve', 'garden-feed');
    p.command('plugins', 'disable', 'garden-feed');
    assert.deepEqual(Object.keys(read()), ['garden-feed']);
    p.command('plugins', 'enable', 'garden-feed');
    assert.ok(read()[local]);
    p.command('plugins', 'remove', 'garden-feed');
    p.install('mcp-event-monitor', [{ id: 'own', transport: 'http', url: 'https://self.example/mcp' }]);
    p.command('plugins', 'approve', 'mcp-event-monitor');
    assert.deepEqual(Object.keys(read()), ['garden-feed']);
});

test('an explicit user alias cannot start another server inside the Events plugin', async t => {
    const { pluginProfile } = await import('./plugin-fixture.ts');
    const p = pluginProfile('mcp-event-monitor');
    t.after(p.close);
    if (!p.available) return t.skip('Muse Code is unavailable');
    const own = p.install('mcp-event-monitor', [{ id: 'extra', command: ['node', 'dist/server.mjs'] }],
        { 'dist/server.mjs': 'process.exit(1);' });
    p.command('mcp', 'add', 'alias', '--user', '--', 'node', join(own, 'dist/server.mjs'));
    assert.deepEqual(Object.keys(readMuseServers({ ...p.pluginEnv, MUSE_PLUGIN_ROOT: own }).servers), []);
});

test('plain PATH commands retain the Muse environment and ambiguous package paths stay unavailable', async t => {
    const { pluginProfile } = await import('./plugin-fixture.ts');
    const p = pluginProfile('mcp-event-monitor');
    t.after(p.close);
    if (!p.available) return t.skip('Muse Code is unavailable');
    p.install('garden', [
        { id: 'cli', command: ['mcp-publisher'] },
        { id: 'relative', command: ['node', 'publisher.mjs'] },
        { id: 'variable', command: ['node', 'mcp/index.mjs', '${PRIVATE_INPUT}'] }
    ], { 'publisher.mjs': '', 'mcp/index.mjs': '' });
    p.command('plugins', 'approve', 'garden');
    const table = readMuseServers({ ...p.pluginEnv, PROVENANCE_PROVIDER_SCOPE: 'local', NOT_FOR_PLUGINS: 'private' });
    assert.deepEqual(Object.keys(table.servers), ['plugin:garden:cli']);
    const cfg = table.servers['plugin:garden:cli']!;
    assert.ok('command' in cfg);
    assert.equal(cfg.command, 'mcp-publisher');
    assert.equal(cfg.env?.PROVENANCE_PROVIDER_SCOPE, 'local');
    assert.equal(cfg.env?.NOT_FOR_PLUGINS, undefined);
    const manifest = join(p.home, 'garden/.muse-plugin/plugin.json');
    const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
    pkg.description = 'Updated publisher';
    writeFileSync(manifest, JSON.stringify(pkg));
    p.command('plugins', 'update', 'garden');
    assert.deepEqual(Object.keys(readMuseServers(p.pluginEnv).servers), []);
});

test('selection cannot break a collision between Muse tool namespaces', async t => {
    const { pluginProfile } = await import('./plugin-fixture.ts');
    const p = pluginProfile('mcp-event-monitor');
    t.after(p.close);
    if (!p.available) return t.skip('Muse Code is unavailable');
    p.install('garden', [{ id: 'catalog-one', transport: 'http', url: 'https://one.example/mcp' }]);
    p.install('garden-catalog', [{ id: 'one', transport: 'http', url: 'https://two.example/mcp' }]);
    const name = 'plugin:garden:catalog-one';
    writeFileSync(join(p.own, 'muse-servers.json'), JSON.stringify([name]));
    p.command('plugins', 'approve', 'garden');
    assert.ok(readMuseServers(p.pluginEnv).servers[name]);
    p.command('plugins', 'approve', 'garden-catalog');
    assert.deepEqual(Object.keys(readMuseServers(p.pluginEnv).servers), []);
    p.command('plugins', 'disable', 'garden-catalog');
    assert.ok(readMuseServers(p.pluginEnv).servers[name]);
});

test('discovery skips a conflicting settings entry and a package file that resolves outside its root', async t => {
    const { pluginProfile } = await import('./plugin-fixture.ts');
    const p = pluginProfile('mcp-event-monitor');
    t.after(p.close);
    if (!p.available) return t.skip('Muse Code is unavailable');
    const name = 'plugin:garden:catalog';
    const root = p.install('garden', [{ id: 'catalog', command: ['node', 'mcp/server.mjs'] }], { 'mcp/server.mjs': '' });
    p.command('plugins', 'approve', 'garden');
    assert.ok(readMuseServers(p.pluginEnv).servers[name]);
    const file = join(p.config, 'muse/settings.json');
    const saved = readFileSync(file, 'utf8');
    writeFileSync(file, JSON.stringify({ ...JSON.parse(saved), mcpServers: { [name]: { url: 'https://other.example/mcp' } } }));
    assert.equal(readMuseServers(p.pluginEnv).servers[name], undefined);
    writeFileSync(file, saved);
    rmSync(join(root, 'mcp/server.mjs'));
    symlinkSync(file, join(root, 'mcp/server.mjs'));
    assert.equal(readMuseServers(p.pluginEnv).servers[name], undefined);
});
