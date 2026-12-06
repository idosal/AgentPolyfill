// The plugin's launcher, before it starts a connector: half-filled Tasks settings keep Tasks off.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const launcher = fileURLToPath(new URL('../bin/agentpolyfill-grok.mjs', import.meta.url));
const tasks = (env) => spawnSync(process.execPath, [launcher, 'tasks'], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8', timeout: 10_000, input: '' });

test('Tasks with only a publisher, or only a job, stays off', () => {
    for (const env of [{ TASKS_PUBLISHER: 'https://jobs.example.com/mcp' }, { TASKS_TOOL: 'run_report', TASKS_PUBLISHER: '${TASKS_PUBLISHER}' }]) {
        const r = tasks(env);
        assert.equal(r.status, 1, r.stderr);
        assert.match(r.stderr, /Tasks is off: set both TASKS_PUBLISHER and TASKS_TOOL/);
    }
});
