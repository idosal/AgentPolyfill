// Pi answers a local slash command with its tool inventory. No turn reaches a model.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Pi, temp, waitFor } from '../../../events/pi/test/pi-rpc.ts';

const adapter = fileURLToPath(new URL('..', import.meta.url));
const repo = join(adapter, '../../..');
const setup = join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs');
const full = join(adapter, 'extension');
const piBin = process.env.PI_TEST_CLI ?? join(adapter, 'node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js');

test('real Pi lists the installed Files and Events tools, including when full Files takes over', async t => {
    const root = realpathSync(temp('pi-files-real-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const agentDir = join(root, 'agent'), pkg = join(root, 'plugin');
    mkdirSync(agentDir);
    mkdirSync(pkg);
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: 'acme', version: '1.0.0', type: 'module', pi: { extensions: ['./own.js'] } }));
    writeFileSync(join(pkg, 'own.js'), 'export default pi => pi.registerMcpServer("shop", { command: "unused", enabled: false })');
    for (const family of ['events', 'files']) execFileSync(process.execPath, [setup, '--from', repo, '--plugin', pkg, '--host', 'pi', family]);
    writeFileSync(join(agentDir, 'settings.json'), JSON.stringify({ packages: [pkg] }));

    const report = join(root, 'inventory.json'), probe = join(root, 'inventory.mjs');
    writeFileSync(probe, `import { writeFileSync } from 'node:fs';
        export default pi => pi.registerCommand('bundle-inventory', { handler: () => {
            const visible = pi.getAllTools().filter(t => t.exposure !== 'hidden');
            writeFileSync(${JSON.stringify(report)}, JSON.stringify(visible.map(t => ({ name: t.name, path: t.sourceInfo.path }))));
        } });`);
    for (const standalone of [false, true]) {
        const pi = new Pi({ piBin, agentDir, cwd: root, extensions: standalone ? [probe, full] : [probe],
            env: {
                HOME: root, XDG_CONFIG_HOME: root, XDG_DATA_HOME: root, XDG_CACHE_HOME: root,
                MCP_EVENTS_STATE: join(agentDir, 'mcp-events'), MCP_FILES_OFF: '0', MCP_EVENTS_OFF: '0',
                NODE_DISABLE_COMPILE_CACHE: '1', PI_OFFLINE: '1'
            }
        });
        try {
            await pi.ready();
            pi.send({ type: 'prompt', id: 'inventory', message: '/bundle-inventory' });
            await waitFor(() => pi.records.some(r => r.type === 'response' && r.id === 'inventory' && r.success), 15000, 'Pi inventory command');
            const inventory = JSON.parse(readFileSync(report, 'utf8')) as { name: string; path: string }[];
            const at = (path: string) => inventory.filter(t => t.path === path).map(t => t.name).sort();
            const files = ['call_file_tool', 'describe_file_tool', 'list_file_servers'];
            assert.deepEqual(at(join(pkg, 'vendor/files/bundled.js')), standalone ? [] : files.map(n => 'files_acme_' + n));
            assert.deepEqual(at(join(full, 'dist/index.js')), standalone ? files : []);
            assert.deepEqual(at(join(pkg, 'vendor/events/bundled.js')), ['get_event', 'list_event_types', 'list_watches', 'recent_events', 'unwatch_event', 'watch_event'].map(n => 'events_acme_' + n));
            assert.deepEqual(pi.ui, []);
            assert.ok(!existsSync(pi.brainLog), 'no model calls');
            rmSync(report);
        } finally {
            await pi.stop();
            rmSync(dirname(pi.brainLog), { recursive: true, force: true });
        }
    }
});
