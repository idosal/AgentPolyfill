import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Helper } from '../../../events/codex/test/harness.ts';
import { TasksConnection } from '../../core/src/connection.ts';
import { Handles } from '../src/bundle-store.ts';
import { createdTask } from '../src/status.ts';
import { copies } from './copy-fixture.ts';

const publisher = fileURLToPath(new URL('../../codex/test/fixture-tasks-server.mjs', import.meta.url));

test('a job created finished, failed or waiting is read before its handle is kept', async t => {
    const wire = new TasksConnection('jobs', { command: process.execPath, args: [publisher], env: { FIXTURE_SEED: '1' } }, { name: 'test', version: '1' });
    t.after(() => wire.close());
    await wire.connect(10000);
    const start = async (tool: string) => {
        const outcome = await wire.callTool(tool, { text: 'seed' });
        assert.equal(outcome.kind, 'task', JSON.stringify(outcome));
        return createdTask(wire, (outcome as Extract<typeof outcome, { kind: 'task' }>).task);
    };
    const done = await start('slow');
    assert.equal(done.status, 'completed');
    assert.deepEqual(done.result?.content, [{ type: 'text', text: 'done: seed' }]);
    assert.equal((await start('fail')).error?.code, -32603);
    assert.deepEqual(Object.keys((await start('ask')).inputRequests ?? {}), ['k1']);
});

test('a job whose first read fails stays followed instead of ending with no result', async () => {
    const seed = { taskId: 'a', status: 'completed', createdAt: '2026-12-01T00:00:00Z', lastUpdatedAt: '2026-12-01T00:00:00Z', ttlMs: null } as const;
    for (const getTask of [async () => { throw new Error('offline'); }, async () => ({ invalid: 'no result' }), async () => ({ ...seed, createdAt: '2026-12-02T00:00:00Z', result: {} })])
        assert.equal((await createdTask({ getTask } as unknown as TasksConnection, seed)).status, 'working');
});

const MINUTE = 60000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;

/** A publisher over HTTP whose jobs run until told, and one of the two adapters with a clock the test moves. */
async function follower(t: TestContext, form: 'connector' | 'bundled') {
    const dir = mkdtempSync(join(tmpdir(), 'task-handles-'));
    const job = { status: 'working', ttlMs: null as number | null };
    const createdAt = new Date().toISOString();
    const publisher = createServer(async (req, res) => {
        let body = '';
        for await (const chunk of req) body += chunk;
        const { id, method, params } = JSON.parse(body || '{}');
        if (id === undefined) return res.writeHead(202).end();
        const task = { taskId: params?.taskId ?? randomUUID(), createdAt, lastUpdatedAt: createdAt, pollIntervalMs: 1, ...job };
        const result = method === 'server/discover' ? { supportedVersions: ['2026-07-28'], capabilities: { tools: {}, extensions: { 'io.modelcontextprotocol/tasks': {} } }, ttlMs: 0, cacheScope: 'private' }
            : method === 'tools/list' ? { tools: [{ name: 'report', inputSchema: { type: 'object' } }], ttlMs: 0, cacheScope: 'private' }
            : method === 'tools/call' ? { ...task, resultType: 'task' }
            : method === 'tasks/get' ? { ...task, ...(job.status === 'completed' && { result: { content: [{ type: 'text', text: 'THE REPORT' }] } }) } : undefined;
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id,
            ...(result ? { result: { resultType: 'complete', ...result } } : { error: { code: -32601, message: 'Method not found' } }) }));
    });
    publisher.listen(0, '127.0.0.1');
    await once(publisher, 'listening');
    t.after(() => { publisher.closeAllConnections(); publisher.close(); rmSync(dir, { recursive: true, force: true }); });
    const url = `http://127.0.0.1:${(publisher.address() as AddressInfo).port}/mcp`;
    const clock = join(dir, 'clock');
    writeFileSync(clock, '0');
    writeFileSync(clock + '.cjs', `const { readFileSync } = require('node:fs'), now = Date.now; Date.now = () => now() + Number(readFileSync(${JSON.stringify(clock)}, 'utf8'));`);
    const moved = { NODE_OPTIONS: '--no-warnings --require=' + JSON.stringify(clock + '.cjs') };
    let h: Helper;
    if (form === 'connector') {
        writeFileSync(join(dir, 'sources.json'), JSON.stringify({ sources: { feed: url }, tools: { feed: ['report'] } }));
        h = new Helper({ PATH: process.env.PATH!, HOME: dir, ...moved }, fileURLToPath(new URL('../plugin/dist/server.mjs', import.meta.url)), ['--config', join(dir, 'sources.json')]);
        t.after(() => h.stop());
    } else {
        const { install, start } = copies(t);
        await install('garden', { url });
        h = start('garden', moved);
    }
    const request = async (method: string, params = {}) => (await h.request(method, params)).result as { tools: { name: string; description: string }[]; content: { text: string }[] };
    const call = async (name: string, args: object) => (await request('tools/call', { name, arguments: args })).content[0]!.text;
    const later = (ms: number) => writeFileSync(clock, String(ms));
    const start = () => call('run_task', { source: 'feed', tool: 'report', arguments: {} });
    return { job, later, start, tools: async () => (await request('tools/list')).tools,
        check: (handle: string) => call('check_task', { handle }), handle: async () => JSON.parse(await start()).handle as string };
}

for (const form of ['connector', 'bundled'] as const) {
    test(`a job with no time limit is followed for a week after the last answer about it (${form})`, async t => {
        const { job, later, tools, check, handle } = await follower(t, form);
        assert.match((await tools()).find(tool => tool.name === 'run_task')!.description, /time limit[^.]*7 days after the last check/);
        const kept = await handle(), forgotten = await handle();
        later(6 * DAY);
        assert.match(await check(kept), /"working"/);
        job.status = 'completed';
        later(7 * DAY + HOUR);
        assert.match(await check(forgotten), /Unknown or expired handle/);
        assert.match(await check(kept), /THE REPORT/);
        later(7 * DAY + HOUR + 11 * MINUTE);
        assert.match(await check(kept), /Unknown or expired handle/);
    });

    test(`a job's handle follows the time limit its server gives, also when that changes (${form})`, async t => {
        const { job, later, check, handle } = await follower(t, form);
        job.ttlMs = 3 * HOUR;
        const kept = await handle(), ended = await handle();
        later(2 * HOUR);
        job.ttlMs = 5 * HOUR;
        assert.match(await check(kept), /"working"/);
        later(4 * HOUR);
        assert.match(await check(ended), /Unknown or expired handle/);
        // The result came with the answer, whatever is left of the limit.
        Object.assign(job, { status: 'completed', ttlMs: HOUR });
        assert.match(await check(kept), /THE REPORT/);
    });
}

test('64 handles are kept, and one not checked for an hour gives way to a new job (connector)', async t => {
    const { later, check, start, handle } = await follower(t, 'connector');
    const handles = [];
    for (let i = 0; i < 64; i++) handles.push(await handle());
    later(50 * MINUTE);
    assert.match(await start(), /limit/);
    assert.match(await check(handles[0]!), /"working"/);
    later(70 * MINUTE);
    assert.match(await start(), /"working"/);
    assert.match(await check(handles[0]!), /"working"/);
    assert.match(await check(handles[1]!), /Unknown or expired handle/);
    assert.match(await check(handles[2]!), /"working"/);
});

test('64 handles are kept for a session, and one not checked for an hour gives way to a new job (bundled)', t => {
    const dir = mkdtempSync(join(tmpdir(), 'task-handles-'));
    const real = Date.now;
    let ahead = 0;
    t.mock.method(Date, 'now', () => real() + ahead);
    const store = new Handles(dir, 'one'), other = new Handles(dir, 'other');
    t.after(() => { store.close(); other.close(); rmSync(dir, { recursive: true, force: true }); });
    const save = (to: Handles, id: string, seen = Date.now()) => to.save(id, { publisher: 'p', fingerprint: 'f', next: 0, seen, expires: seen + 7 * DAY,
        state: { taskId: id, status: 'working', createdAt: new Date(seen).toISOString(), lastUpdatedAt: new Date(seen).toISOString(), ttlMs: null } });
    const start = (to: Handles) => {
        const id = to.reserve();
        if (id) save(to, id);
        return id;
    };
    const elsewhere = start(other)!;
    const handles = Array.from({ length: 64 }, () => { ahead++; return start(store)!; });
    assert.ok(handles.every(Boolean));
    ahead = 50 * MINUTE;
    assert.equal(start(store), undefined);
    save(store, handles[0]!);
    ahead = 70 * MINUTE;
    assert.ok(start(store));
    assert.deepEqual([elsewhere, handles[0]!, handles[1]!, handles[2]!].map((id, i) => (i ? store : other).exists(id)), [true, true, false, true]);
    // Sessions come and go: the ones no longer checked share a limit of their own.
    store.db.exec('BEGIN');
    for (let i = 0; i < 1010; i++) {
        const session = Object.assign(Object.create(Handles.prototype), { db: store.db, session: 'gone' + i }) as Handles;
        save(session, session.reserve()!, Date.now() - 2 * HOUR + i);
    }
    store.db.exec('COMMIT');
    store.prune();
    assert.equal(store.db.prepare("SELECT count(*) AS kept FROM handles WHERE session LIKE 'gone%'").get()!.kept, 1000 - 62 - 1);
    assert.ok(store.exists(handles[2]!) && store.exists(handles[0]!));
});
