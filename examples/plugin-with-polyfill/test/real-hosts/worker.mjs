import assert from 'node:assert/strict';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { here, repo, owner as defaultOwner, manifest, fixture, command, tree, write, json, sharing } from './common.mjs';

const [host, root, bin, mode] = process.argv.slice(2);
const clockTest = mode === '--clock' ? await import('./clock.mjs') : undefined;
const auto = !!clockTest || mode === '--auto';
const shared = mode === '--shared';
const owner = clockTest ? 'minute-clock' : defaultOwner;
const plugin = join(root, 'source', owner), market = join(root, 'market'), installed = join(market, owner);
const metrics = {};
const starts = join(root, 'fixture-starts');
const requests = join(root, 'fixture-requests');
const lines = file => existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
function counters() {
    const calls = lines(requests).map(line => JSON.parse(line));
    return { publisherProcesses: lines(starts).length, toolExecutions: calls.filter(c => c.method === 'tools/call').length };
}
const row = { host, metrics, setup: [], listed: [], takeover: auto ? '—' : 'unchecked', recovered: auto ? '—' : 'unchecked', restored: 'unchecked', errors: [] };
const c = { host, owner, clock: !!clockTest, root, bin, plugin, market, installed, home: process.env.HOME, families: [], auto,
    expect(label, text, pattern) {
        assert.equal(typeof text, 'string', label + ' did not return text');
        assert.doesNotMatch(text, /refresh_view/, label + ' exposed an app-only tool');
        assert.match(text, pattern, label + ' returned ' + text.slice(0, 650));
        c.note(label + ' verified: ' + text.slice(0, 220));
        (metrics[c.phase].verified ??= []).push(label);
    },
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
let installer = join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs');
const assets = existsSync(join(root, 'assets')) ? ['--assets', join(root, 'assets')] : [];
const setup = (...args) => command(process.execPath, [installer, ...args, ...assets, '--from', repo, '--plugin', plugin, '--host', host]);
const setupAll = (...args) => command(process.execPath, [installer, ...args, ...assets, '--from', repo, '--plugin', plugin, '--host', sharing.join(',')]);
function pack(dir) {
    const [archive] = JSON.parse(command('npm', ['pack', '--offline', '--ignore-scripts', '--json', '--pack-destination', root], { cwd: dir }));
    return join(root, archive.filename);
}
function automatic() {
    // Install the actual npm tarball outside the publisher. The host gets only the publisher.
    const cli = join(root, 'author');
    write(join(cli, 'package.json'), { private: true });
    command('npm', ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', pack(join(here, '../..'))], { cwd: cli });
    installer = join(cli, 'node_modules/.bin/agentpolyfill');
    const npmPlugin = ['pi', 'opencode'].includes(host);
    const flags = npmPlugin ? ['--probe-config', 'dev.json'] : [];
    const explicit = ['copilot', 'antigravity', 'opencode'].includes(host) ? ['--host', host] : [];
    const output = command('npm', ['exec', '--offline', '--', 'agentpolyfill', 'add', '--auto', ...flags, ...assets,
        '--from', repo, '--plugin', plugin, ...explicit], { cwd: cli });
    const [report] = JSON.parse(command(process.execPath, [installer, 'doctor', '--json', '--plugin', plugin, '--host', host]));
    assert.deepEqual(report.bundles.map(b => b.form).sort(), [...c.families].sort(), output);
    for (const b of report.bundles) {
        assert.equal(b.files, 'ok', b.form);
        assert.equal(b.discovery, 'automatic', b.form);
    }
    if (!clockTest) {
        assert.equal(counters().publisherProcesses, 0, 'choosing the bundles started the publisher');
    }
    setup('check');
    assert.match(setup('update', '--auto', '--check', ...flags), /Everything matches/);
    if (!clockTest) {
        assert.equal(counters().publisherProcesses, 0, 'a check started the publisher');
        // Asking the publisher starts it once and changes nothing its code already said.
        assert.match(setup('update', '--auto', '--probe', '--check', ...flags), /Everything matches/);
        assert.equal(counters().publisherProcesses, 1, 'expected exactly one publisher probe');
        const methods = lines(requests).map(line => JSON.parse(line).method);
        assert.deepEqual(methods, ['pi', 'claude-code'].includes(host) ? ['server/discover', 'tools/list'] : ['server/discover']);
    }
    if (npmPlugin) {
        // A directory install can hide missing vendor files in the published tarball.
        mkdirSync(installed, { recursive: true });
        command('tar', ['-xzf', pack(plugin), '--strip-components=1', '-C', installed]);
        assert.ok(!existsSync(join(installed, 'dev.json')));
    } else cpSync(plugin, installed, { recursive: true });
    if (['hermes', 'opencode'].includes(host)) {
        // These hosts install Git URLs. Use a local, disposable publisher
        // repository. Keep the source tree free of test commits and metadata.
        const git = (...args) => command('git', args, { cwd: installed, env: {
            ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_ALLOW_PROTOCOL: 'file',
        } });
        git('init', '-q', '-b', 'main');
        git('add', '--force', '.');
        git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Local publisher');
    }
}
function publisher() {
    const dir = ['hermes', 'muse'].includes(host) ? join(plugin, 'mcp') : plugin;
    mkdirSync(dir, { recursive: true });
    // Instrument only the disposable publisher. Keep the trace outside the
    // installation so that removal can still be checked byte for byte.
    copyFileSync(auto ? join(here, 'publisher.mjs') : fixture, join(dir, 'upstream.mjs'));
    write(join(dir, 'feed.mjs'), [
        "import { appendFileSync } from 'node:fs';",
        "appendFileSync(" + JSON.stringify(starts) + ", process.pid + '\\n');",
        'process.env.FIXTURE_LOG = ' + JSON.stringify(requests) + ';',
        "await import('./upstream.mjs');",
    ].join('\n'));
    const put = (path, data) => write(join(plugin, path), data);
    if (auto && ['pi', 'opencode'].includes(host)) {
        put('dev.json', { mcpServers: { feed: { command: 'node', args: ['feed.mjs'] } } });
        put('.npmignore', 'dev.json\n');
    }
    if (shared) {
        for (const file of ['.claude-plugin/plugin.json', '.codex-plugin/plugin.json', 'plugin.json']) put(file, manifest);
        // Claude Code and Copilot CLI both fill this variable in.
        return put('.mcp.json', { mcpServers: { feed: { command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/feed.mjs'], cwd: '.' } } });
    }
    const server = { command: 'node', args: ['${PLUGIN_ROOT}/feed.mjs'] };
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
            put('own.mjs', `import { fileURLToPath } from 'node:url';\nexport default pi => pi.registerMcpServer('feed', { command: 'node', args: [fileURLToPath(new URL('./feed.mjs', import.meta.url))], exposure: 'direct' });\n`); break;
        case 'opencode':
            put('package.json', { ...manifest, type: 'module', exports: { '.': './own.mjs', './tui': './terminal.mjs' } });
            copyFileSync(join(here, 'opencode-plugin.mjs'), join(plugin, 'own.mjs'));
            copyFileSync(join(here, 'opencode-terminal.mjs'), join(plugin, 'terminal.mjs')); break;
    }
}
try {
    if ([plugin, market, starts, requests].some(path => existsSync(path))) throw Error('Expected a fresh host profile');
    const adapter = await import('./' + host + '.mjs');
    if (clockTest) clockTest.publish(c);
    else publisher();
    const list = /^\s*Can bundle: ([^\n]+)\.$/m.exec(setup('--list'));
    if (!list || list[1] === 'none') throw Error('No bundleable families on the Can bundle line');
    c.families = list[1].split(', ').filter(f => !auto || !['ard', 'server-cards'].includes(f));
    if (clockTest) {
        assert.ok(c.families.includes('events'));
        c.families = ['events'];
    }
    c.unique('family', c.families);
    const before = tree(plugin);
    try {
        const flags = [];
        const lists = c.families.map(f => json(join(repo, 'polyfills', f, host, 'bundle-manifest.json')).settings?.lists ?? {});
        if (lists.some(l => l.origins)) flags.push('--origin', 'http://127.0.0.1:9');
        if (lists.some(l => l.registries)) flags.push('--registry', 'http://127.0.0.1:9/registry');
        if (auto) automatic();
        else {
            if (shared) {
                // Between a new Apps version and its release, Claude Code has no Apps copy to carry.
                const released = json(join(repo, 'polyfills/apps/claude-code/bundle-manifest.json')).files.every(f => !f.url || f.sha256);
                setupAll('events', ...(released ? ['apps'] : []), 'skills', 'tasks', 'server-cards', 'ard', 'files', '--origin', 'http://127.0.0.1:9', '--registry', 'http://127.0.0.1:9/registry');
            }
            else setup(...c.families, ...flags);
            cpSync(plugin, installed, { recursive: true });
        }
        row.setup = c.families;
        await adapter.prepare(c);
        for (const phase of auto ? ['bundled'] : ['bundled', 'takeover', 'recovery']) {
            const full = phase === 'takeover';
            c.phase = phase;
            const before = counters();
            const previousErrors = row.errors.length;
            const clock = performance.now();
            const measurement = metrics[c.phase] = { registered: 0, identifierBytes: 0, duplicateRegistrations: 0 };
            c.seen = new Set();
            try {
                if (phase === 'recovery') await adapter.restore(c);
                if (clockTest) await clockTest.inspect(c);
                else await adapter.inspect(c, full);
            } catch (e) { c.problem(c.phase + ': ' + e.message); }
            if (clockTest) measurement.sessionMs = Math.round(performance.now() - clock);
            else {
                measurement.inventoryMs = Math.round(performance.now() - clock);
                const after = counters();
                for (const key of Object.keys(before)) measurement[key] = after[key] - before[key];
                if (measurement.toolExecutions) c.problem(c.phase + ': inventory executed a publisher tool');
            }
            if (auto && lines(requests).some(line => JSON.parse(line).method === 'resources/read')) c.problem('unapproved resource read');
            if (auto && host === 'pi' && !lines(requests).some(line => {
                const entry = JSON.parse(line);
                return entry.method === 'initialize' && entry.ui?.mimeTypes?.includes('text/html;profile=mcp-app');
            })) c.problem('Pi did not negotiate the Apps capability with the publisher');
            if (auto && !measurement.verified?.length) c.problem('no publisher result verified');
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
            (shared ? setupAll : setup)('remove', 'all');
            const after = tree(plugin);
            const diff = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(k => before[k] !== after[k]);
            row.restored = diff.length ? 'no' : 'yes';
            if (diff.length) c.problem('removal changed: ' + diff.join(', '));
        } catch (e) { row.restored = 'no'; c.problem('removal: ' + e.message); }
    }
} catch (e) { c.problem(e.message); }
write(join(root, 'result.json'), row);
