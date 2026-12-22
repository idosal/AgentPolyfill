import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { TasksConnection } from '../../core/src/connection.ts';
import { createdTask } from '../src/status.ts';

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
