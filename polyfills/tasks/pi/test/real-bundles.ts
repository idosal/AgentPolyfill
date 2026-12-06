// Ask real Pi for its loaded tools through a local command, before any model turn.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Pi, PI_BIN, temp, waitFor } from '../../../events/pi/test/pi-rpc.ts';

const adapter = fileURLToPath(new URL('..', import.meta.url));
const repo = join(adapter, '../../..');

test('Pi loads both installed copies, and full Tasks takes over its seven tools', async t => {
    const root = realpathSync(temp('pi-tasks-real-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const agentDir = join(root, 'agent'), plugin = join(root, 'acme');
    mkdirSync(agentDir);
    mkdirSync(plugin);
    writeFileSync(join(plugin, 'package.json'), JSON.stringify({ name: 'acme', version: '1.0.0', type: 'module', pi: { extensions: ['./server.js'] } }));
    writeFileSync(join(plugin, 'server.js'), 'export default pi => pi.registerMcpServer("jobs", {command: "unused", enabled: false});');
    for (const family of ['events', 'tasks']) {
        execFileSync(process.execPath, [join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs'), '--from', repo, '--plugin', plugin, '--host', 'pi', family]);
    }
    writeFileSync(join(agentDir, 'settings.json'), JSON.stringify({ packages: [plugin] }));
    const report = join(root, 'inventory.json'), probe = join(root, 'inspect.mjs');
    writeFileSync(probe, `import { writeFileSync } from 'node:fs';
        export default pi => pi.registerCommand('inventory', { handler() {
            writeFileSync(${JSON.stringify(report)}, JSON.stringify(pi.getAllTools()
                .filter(t => t.exposure !== 'hidden').map(t => [t.name, t.sourceInfo.path])));
        } });`);
    const full = join(adapter, 'extension');
    for (const mode of ['bundled', 'full', 'off']) {
        const pi = new Pi({ piBin: PI_BIN, agentDir, cwd: root, extensions: mode === 'full' ? [probe, full] : [probe],
            env: { HOME: root, XDG_CONFIG_HOME: root, XDG_DATA_HOME: root, XDG_CACHE_HOME: root, PI_OFFLINE: '1',
                MCP_TASKS_OFF: mode === 'off' ? '1' : '0', MCP_EVENTS_OFF: '0', MCP_EVENTS_STATE: join(agentDir, 'mcp-events'),
                MCP_TASKS_STATE: join(agentDir, 'mcp-tasks'), NODE_DISABLE_COMPILE_CACHE: '1' },
        });
        try {
            await pi.ready();
            pi.send({ type: 'prompt', id: 'inventory', message: '/inventory' });
            await waitFor(() => pi.records.some(r => r.type === 'response' && r.id === 'inventory' && r.success));
            const inventory = JSON.parse(readFileSync(report, 'utf8')) as [string, string][];
            const at = (path: string) => inventory.filter(([, source]) => source === path).map(([name]) => name).sort();
            const tasks = ['cancel_task', 'get_task', 'get_task_result', 'list_task_servers', 'list_tasks', 'provide_task_input', 'start_task'];
            const events = ['get_event', 'list_event_types', 'list_watches', 'recent_events', 'unwatch_event', 'watch_event'];
            assert.deepEqual(at(join(plugin, 'vendor/tasks/bundled.js')), mode === 'bundled' ? tasks.map(n => 'tasks_acme_' + n) : []);
            assert.deepEqual(at(join(full, 'dist/index.js')), mode === 'full' ? tasks : []);
            assert.deepEqual(at(join(plugin, 'vendor/events/bundled.js')), events.map(n => 'events_acme_' + n));
            assert.deepEqual(pi.ui, []);
            assert.equal(existsSync(pi.brainLog), false, 'no model call');
            rmSync(report);
        } finally { await pi.stop(); rmSync(dirname(pi.brainLog), { recursive: true, force: true }); }
    }
});
