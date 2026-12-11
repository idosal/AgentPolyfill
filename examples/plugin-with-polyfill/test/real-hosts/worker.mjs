import { copyFileSync, cpSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { here, repo, owner, manifest, fixture, command, tree, write, json } from './common.mjs';

const [host, root, bin] = process.argv.slice(2);
const plugin = join(root, 'source', owner), market = join(root, 'market'), installed = join(market, owner);
const row = { host, setup: [], listed: [], takeover: 'unchecked', restored: 'unchecked', errors: [] };
const c = { host, root, bin, plugin, market, installed, home: process.env.HOME, families: [],
    problem(message) { row.errors.push(message); },
    note(message) { console.log(`${host}: ${message}`); },
    validate(fn) { try { fn(); } catch (e) { c.problem('validation: ' + e.message); } },
    unique(kind, ids) {
        const seen = new Set();
        for (const id of ids) { if (seen.has(id)) c.problem(`${c.phase}: duplicate ${kind} ${id}`); seen.add(id); }
    },
    family(family, actual, expected) {
        c.seen.add(family);
        console.log(`${host} ${c.phase} ${family}: ${actual.length ? actual.join(', ') : '(none)'}`);
        if (c.phase === 'bundled' && actual.length) row.listed.push(family);
        if (JSON.stringify([...actual].sort()) !== JSON.stringify([...expected].sort())) {
            c.problem(`${c.phase} ${family}: expected [${expected}], listed [${actual}]`);
        }
    },
    full(family, actual, expected) {
        c.fullSeen = true;
        console.log(`${host} full ${family}: ${actual.join(', ') || '(none)'}`);
        if (!expected.length || JSON.stringify([...actual].sort()) !== JSON.stringify([...expected].sort())) c.problem(`full ${family}: expected [${expected}], listed [${actual}]`);
    },
};
const setup = (...args) => command(process.execPath, [join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs'), '--from', repo, '--plugin', plugin, '--host', host, ...args]);
function publisher() {
    const dir = ['hermes', 'muse'].includes(host) ? join(plugin, 'mcp') : plugin;
    mkdirSync(dir, { recursive: true });
    copyFileSync(fixture, join(dir, 'feed.mjs'));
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
            put('mcp/mcp.json', { $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json', mcpServers: { feed: { ...server, type: 'stdio' } } }); break;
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
        for (const full of [false, true]) {
            c.phase = full ? 'takeover' : 'bundled';
            c.seen = new Set();
            try { await adapter.inspect(c, full); } catch (e) { c.problem(c.phase + ': ' + e.message); }
            for (const family of c.families) if (!c.seen.has(family)) {
                console.log(`${host} ${c.phase} ${family}: inventory unavailable`);
                c.problem(`${c.phase}: no inventory for ${family}`);
            }
            if (full && !c.fullSeen) c.problem('full plugin inventory unavailable');
        }
        row.takeover = adapter.takeover + (row.errors.some(e => e.startsWith('takeover') || e.startsWith('full ')) ? ' (check failed)' : '');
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
