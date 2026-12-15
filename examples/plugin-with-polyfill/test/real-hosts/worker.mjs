import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { here, repo, owner, manifest, fixture, command, tree, write, json } from './common.mjs';

const [host, root, bin] = process.argv.slice(2);
const plugin = join(root, 'source', owner), market = join(root, 'market'), installed = join(market, owner);
const metrics = {};
const starts = join(root, 'fixture-starts');
const requests = join(root, 'fixture-requests');
const lines = file => existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
function counters() {
    const calls = lines(requests).map(line => JSON.parse(line));
    return { publisherProcesses: lines(starts).length, toolExecutions: calls.filter(c => c.method === 'tools/call').length };
}
const row = { host, metrics, setup: [], listed: [], takeover: 'unchecked', recovered: 'unchecked', restored: 'unchecked', errors: [] };
const c = { host, root, bin, plugin, market, installed, home: process.env.HOME, families: [],
    measure(values) { Object.assign(metrics[c.phase], values); },
    problem(message) { row.errors.push(message); },
    note(message) { console.log(`${host}: ${message}`); },
    validate(fn) { try { fn(); } catch (e) { c.problem('validation: ' + e.message); } },
    schemas(tools) { metrics[c.phase].schemaBytes = Buffer.byteLength(JSON.stringify(tools)); },
    unique(kind, ids) {
        const seen = new Set();
        for (const id of ids) {
            if (seen.has(id)) {
                if (c.phase) metrics[c.phase].duplicateRegistrations++;
                c.problem(`${c.phase}: duplicate ${kind} ${id}`);
            }
            seen.add(id);
        }
    },
    family(family, actual, expected) {
        c.seen.add(family);
        metrics[c.phase].registered += actual.length;
        metrics[c.phase].identifierBytes += Buffer.byteLength(JSON.stringify(actual));
        console.log(`${host} ${c.phase} ${family}: ${actual.length ? actual.join(', ') : '(none)'}`);
        if (c.phase === 'bundled' && actual.length) row.listed.push(family);
        if (JSON.stringify([...actual].sort()) !== JSON.stringify([...expected].sort())) {
            c.problem(`${c.phase} ${family}: expected [${expected}], listed [${actual}]`);
        }
    },
    full(family, actual, expected) {
        c.fullSeen = true;
        metrics[c.phase].registered += actual.length;
        metrics[c.phase].identifierBytes += Buffer.byteLength(JSON.stringify(actual));
        console.log(`${host} full ${family}: ${actual.join(', ') || '(none)'}`);
        if (!expected.length || JSON.stringify([...actual].sort()) !== JSON.stringify([...expected].sort())) c.problem(`full ${family}: expected [${expected}], listed [${actual}]`);
    },
};
const setup = (...args) => command(process.execPath, [join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs'), '--from', repo, '--plugin', plugin, '--host', host, ...args]);
function publisher() {
    const dir = ['hermes', 'muse'].includes(host) ? join(plugin, 'mcp') : plugin;
    mkdirSync(dir, { recursive: true });
    // Instrument only the disposable publisher. Keep the trace outside the
    // installation so that removal can still be checked byte for byte.
    copyFileSync(fixture, join(dir, 'upstream.mjs'));
    write(join(dir, 'feed.mjs'), [
        "import { appendFileSync } from 'node:fs';",
        "appendFileSync(" + JSON.stringify(starts) + ", process.pid + '\\n');",
        'process.env.FIXTURE_LOG = ' + JSON.stringify(requests) + ';',
        "await import('./upstream.mjs');",
    ].join('\n'));
    const put = (path, data) => write(join(plugin, path), data);
    const server = { command: process.execPath, args: ['${PLUGIN_ROOT}/feed.mjs'] };
    switch (host) {
        case 'claude-code':
            put('.claude-plugin/plugin.json', manifest);
            put('.mcp.json', { mcpServers: { feed: { ...server, args: ['${CLAUDE_PLUGIN_ROOT}/feed.mjs'] } } }); break;
        case 'codex':
            put('.codex-plugin/plugin.json', { ...manifest, mcpServers: './.mcp.json' });
            put('.mcp.json', { mcpServers: { feed: { ...server, args: ['./feed.mjs'], cwd: '.' } } }); break;
        case 'copilot':
            put('plugin.json', manifest);
            put('.mcp.json', { mcpServers: { feed: { ...server, type: 'local', tools: ['*'] } } }); break;
        case 'antigravity':
            put('plugin.json', manifest); put('mcp_config.json', { mcpServers: { feed: server } }); break;
        case 'muse':
            put('.muse-plugin/plugin.json', { schemaVersion: 1, ...manifest, compat: { source: 'native', manifestDir: '.muse-plugin' },
                capabilities: { mcpServers: [{ id: 'feed', transport: 'stdio', command: ['node', 'mcp/feed.mjs'] }] } }); break;
        case 'hermes':
            put('mcp/plugin.json', { $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json', ...manifest });
            put('mcp/mcp.json', { $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json', mcpServers: { feed: { ...server, command: 'node', type: 'stdio' } } }); break;
        case 'pi':
            put('package.json', { ...manifest, type: 'module', pi: { extensions: ['./own.mjs'] } });
            put('own.mjs', `import { fileURLToPath } from 'node:url';\nexport default pi => pi.registerMcpServer('feed', { command: process.execPath, args: [fileURLToPath(new URL('./feed.mjs', import.meta.url))], exposure: 'direct' });\n`); break;
        case 'opencode':
            put('package.json', { ...manifest, type: 'module', exports: { '.': './own.mjs', './tui': './terminal.mjs' } });
            copyFileSync(join(here, 'opencode-plugin.mjs'), join(plugin, 'own.mjs'));
            copyFileSync(join(here, 'opencode-terminal.mjs'), join(plugin, 'terminal.mjs')); break;
    }
}
try {
    if ([plugin, market, starts, requests].some(path => existsSync(path))) throw Error('Expected a fresh host profile');
    const adapter = await import('./' + host + '.mjs');
    publisher();
    const list = /^\s*Can bundle: ([^\n]+)\.$/m.exec(setup('--list'));
    if (!list || list[1] === 'none') throw Error('No bundleable families on the Can bundle line');
    c.families = list[1].split(', ');
    c.unique('family', c.families);
    const before = tree(plugin);
    try {
        const flags = [];
        const lists = c.families.map(f => json(join(repo, 'polyfills', f, host, 'bundle-manifest.json')).settings?.lists ?? {});
        if (lists.some(l => l.origins)) flags.push('--origin', 'http://127.0.0.1:9');
        if (lists.some(l => l.registries)) flags.push('--registry', 'http://127.0.0.1:9/registry');
        setup(...c.families, ...flags);
        row.setup = c.families;
        // Host-generated files and package manager caches belong to the installation.
        cpSync(plugin, installed, { recursive: true });
        await adapter.prepare(c);
        for (const phase of ['bundled', 'takeover', 'recovery']) {
            const full = phase === 'takeover';
            c.phase = phase;
            const before = counters();
            const previousErrors = row.errors.length;
            const clock = performance.now();
            const measurement = metrics[c.phase] = { registered: 0, identifierBytes: 0, duplicateRegistrations: 0 };
            c.seen = new Set();
            try {
                if (phase === 'recovery') await adapter.restore(c);
                await adapter.inspect(c, full);
            } catch (e) { c.problem(c.phase + ': ' + e.message); }
            measurement.inventoryMs = Math.round(performance.now() - clock);
            const after = counters();
            for (const key of Object.keys(before)) measurement[key] = after[key] - before[key];
            if (measurement.toolExecutions) c.problem(c.phase + ': inventory executed a publisher tool');
            for (const family of c.families) if (!c.seen.has(family)) {
                console.log(`${host} ${c.phase} ${family}: inventory unavailable`);
                c.problem(`${c.phase}: no inventory for ${family}`);
            }
            if (full && !c.fullSeen) c.problem('full plugin inventory unavailable');
            if (full) row.takeover = adapter.takeover + (row.errors.length === previousErrors ? '' : ' (check failed)');
            if (phase === 'recovery') {
                if (measurement.registered !== metrics.bundled.registered)
                    c.problem('recovery: changed tool count after removing the full plugin');
                row.recovered = row.errors.length === previousErrors && row.takeover === adapter.takeover ? 'yes' : 'no';
            }
        }
    } finally {
        try {
            setup('--remove', 'all');
            const after = tree(plugin);
            const diff = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(k => before[k] !== after[k]);
            row.restored = diff.length ? 'no' : 'yes';
            if (diff.length) c.problem('removal changed: ' + diff.join(', '));
        } catch (e) { row.restored = 'no'; c.problem('removal: ' + e.message); }
    }
} catch (e) { c.problem(e.message); }
write(join(root, 'result.json'), row);
