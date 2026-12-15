// The installed folder (extension/) is what Pi loads: its bundle is built from
// src/ and committed, so it must match a fresh build, and its manifest must name it.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { EXTENSION, FIXTURE } from './world.ts';
import { PI_BIN, Pi, temp, waitFor } from './pi-rpc.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

test('both committed entry points match a fresh build', t => {
    const out = temp('bundle-');
    t.after(() => rmSync(out, { recursive: true, force: true }));
    execFileSync(process.execPath, [join(ROOT, 'build.mjs'), out], { cwd: ROOT, stdio: 'ignore' });
    for (const file of ['index.js', 'bundled.js']) assert.ok(readFileSync(join(out, file)).equals(readFileSync(join(ROOT, 'extension', 'dist', file))), 'the committed bundle is stale: run npm run build');
});

test('the extension\'s manifest names the bundle, and the bundle imports nothing but Node and Pi', () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'extension', 'package.json'), 'utf8')) as { pi?: { extensions?: string[] }; keywords?: string[]; dependencies?: unknown };
    assert.deepEqual(manifest.pi?.extensions, ['./dist/index.js']);
    assert.ok(manifest.keywords?.includes('pi-package'));
    assert.equal(manifest.dependencies, undefined, 'nothing to install');
    const bundle = readFileSync(join(ROOT, 'extension', 'dist', 'index.js'), 'utf8');
    const imports = [...bundle.matchAll(/(?:from|import)\s*["']([^"']+)["']/g)].map((m) => m[1]!);
    assert.ok(imports.length > 0);
    for (const i of imports) assert.ok(i.startsWith('node:') || i.startsWith('@earendil-works/'), i);
});

test('two manifest-built Pi packages serve their own servers and resume a watch under the next serving copy', { timeout: 100_000 }, async t => {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'bundle-manifest.json'), 'utf8'));
    const pkg = JSON.parse(readFileSync(join(ROOT, 'extension/package.json'), 'utf8'));
    assert.deepEqual([manifest.extension, manifest.host, manifest.version], ['events', 'pi', pkg.version]);
    assert.ok(manifest.files.some((f: { to: string }) => f.to === 'LICENSE'));
    assert.ok(manifest.files.some((f: { to: string }) => f.to === 'THIRD_PARTY_LICENSES.txt'));
    const root = realpathSync(temp('pi-events-packages-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const agent = join(root, 'agent');
    mkdirSync(agent);
    assert.equal(execFileSync(process.execPath, [PI_BIN, '--version'], {
        cwd: root, env: { ...process.env, HOME: root, USERPROFILE: root, PI_CODING_AGENT_DIR: agent, NODE_DISABLE_COMPILE_CACHE: '1' }, encoding: 'utf8',
    }).trim(), '1.6.0');
    const upstream = join(root, 'upstream.jsonl');
    writeFileSync(upstream, '');
    function pack(name: string, folder: string) {
        const dir = join(root, name);
        const owner = { name, version: '1.0.0', type: 'module', pi: { extensions: ['./register.js'] } };
        for (const file of manifest.files) {
            const target = join(dir, folder, file.to);
            mkdirSync(dirname(target), { recursive: true });
            copyFileSync(join(ROOT, file.from), target);
        }
        for (const op of manifest.entry.json) {
            assert.equal(op.file, 'package.json');
            const list = op.path.reduce((obj: any, key: string) => obj[key], owner);
            list.push(op.append.replaceAll('{folder}', folder).replaceAll('{owner}', name));
        }
        writeFileSync(join(dir, 'package.json'), JSON.stringify(owner));
        copyFileSync(FIXTURE, join(dir, 'server.ts'));
        const config = { command: process.execPath, args: ['--no-warnings', join(dir, 'server.ts')], env: { FIXTURE_UPSTREAM: upstream, FIXTURE_HEARTBEAT_MS: '600' } };
        writeFileSync(join(dir, 'register.js'), 'export default pi => pi.registerMcpServer(' + JSON.stringify(name + '_tickets') + ',' + JSON.stringify(config) + ')');
        return dir;
    }
    const alpha = pack('alpha', manifest.folder), beta = pack('beta', 'some/other/place');
    assert.match(readFileSync(join(alpha, manifest.folder, 'README.md'), 'utf8'), /Events from AgentPolyfill/);
    const settings = (packages: string[]) => writeFileSync(join(agent, 'settings.json'), JSON.stringify({ packages }));
    settings([beta, alpha]);
    const rules = [
        { when: '^catalog (alpha|beta)$', call: { name: 'events_alpha_list_event_types', args: { plugin: '$1' } } },
        { when: '^watch beta$', call: { name: 'events_alpha_watch_event', args: { plugin: 'beta', server: 'beta_tickets', event: 'ticket.created' } } },
        { when: '^old event$', call: { name: 'events_beta_get_event', args: { id: 'e1' } } },
        { when: '^full catalog$', call: { name: 'list_event_types', args: {} } },
    ];
    const probe = join(root, 'inventory.js'), report = join(root, 'tools.json');
    writeFileSync(probe, `import { writeFileSync } from 'node:fs';
        import full from ${JSON.stringify(EXTENSION)};
        export default pi => {
          pi.registerCommand('enable-full-events', { handler: () => full(pi) });
          pi.on('before_agent_start', () => {
            writeFileSync(${JSON.stringify(report)}, JSON.stringify(pi.getAllTools().filter(t => t.name.startsWith('events_') && t.exposure !== 'hidden')));
          });
        };`);
    const toolsFrom = (path: string) => {
        const tools = JSON.parse(readFileSync(report, 'utf8')) as { sourceInfo: { path: string } }[];
        assert.equal(tools.length, 6);
        assert.ok(tools.every(t => t.sourceInfo.path === path));
    };
    const options = { extensions: [probe], agentDir: agent, cwd: root, rules, sessionDir: join(root, 'sessions'), args: ['--session-id', 'bundle-resume'], env: { MCP_EVENTS_BATCH_MS: '50', MCP_EVENTS_WAKE_GAP_S: '0' } };
    const first = new Pi({ ...options, answer: q => q.method === 'confirm' });
    function emit(id: string) {
        appendFileSync(upstream, JSON.stringify({ eventId: id, name: 'ticket.created', timestamp: new Date().toISOString(), data: { id } }) + '\n');
    }
    try {
        await first.ready();
        await first.prompt('catalog alpha');
        toolsFrom(join(alpha, manifest.folder, 'bundled.js'));
        assert.match(first.toolResults('events_alpha_list_event_types')[0]!.text, /alpha_tickets/);
        await first.prompt('catalog beta');
        const catalog = first.toolResults('events_alpha_list_event_types').at(-1)!.text;
        assert.match(catalog, /beta[\s\S]*beta_tickets[\s\S]*ticket\.created/);
        assert.doesNotMatch(catalog, /alpha_tickets/);
        assert.equal(first.ui.length, 0);
        for (const answer of ['Not now', 'Turn on']) {
            first.answer = () => answer;
            first.send({ type: 'prompt', id: answer, message: 'events preference beta' });
            await waitFor(() => first.records.some(r => r.type === 'response' && r.id === answer && r.success));
            await first.prompt('catalog beta');
            const result = first.toolResults('events_alpha_list_event_types').at(-1)!;
            assert.equal(result.isError, answer === 'Not now');
            if (answer === 'Turn on') assert.match(result.text, /beta_tickets/);
        }
        first.answer = q => q.method === 'confirm';
        await first.prompt('watch beta');
        assert.equal(first.ui.length, 3);
        assert.match(first.ui[2]!.message!, /beta_tickets/);
        assert.ok(first.toolResults('events_alpha_watch_event').some(x => !x.isError));
        emit('before-change');
        await waitFor(() => first.messages('custom').some(m => /beta[\s\S]*new event/.test(String(m.content))), 20000, 'owner wake');
        await waitFor(() => first.records.filter(r => r.type === 'agent_settled').length >= 4);
    } finally { await first.stop(); }
    // The remaining bundle resumes the watch before the standalone plugin adopts it.
    settings([beta]);
    emit('after-change');
    const second = new Pi(options);
    try {
        await second.ready();
        await waitFor(() => second.messages('custom').some(m => /beta[\s\S]*1 new event/.test(String(m.content))), 25000, 'resumed owner wake');
        await second.prompt('old event');
        assert.match(second.toolResults('events_beta_get_event')[0]!.text, /beta[\s\S]*before-change/);
        toolsFrom(join(beta, 'some/other/place/bundled.js'));
        assert.equal(second.ui.length, 0);

        second.send({ type: 'prompt', id: 'takeover', message: '/enable-full-events' });
        await waitFor(() => second.records.some(r => r.type === 'response' && r.id === 'takeover' && r.success));
        await second.prompt('full catalog');
        assert.deepEqual(JSON.parse(readFileSync(report, 'utf8')), []);
        assert.match(second.toolResults('list_event_types').at(-1)!.text, /beta_tickets[\s\S]*ticket\.created/);
        emit('after-takeover');
        await waitFor(() => second.messages('custom').some(m =>
            m.customType === 'mcp-events' && /1 new event/.test(String(m.content))), 25000, 'standalone owner wake');
    } finally { await second.stop(); }

    writeFileSync(join(alpha, manifest.folder, 'bundle.json'), '{"ask":true}');
    settings([beta, alpha]);
    const third = new Pi({ ...options, sessionDir: undefined, args: [], answer: () => 'Not now' });
    try {
        await third.ready();
        await waitFor(() => third.ui.length === 1);
        assert.equal(third.ui[0]!.method, 'select');
        assert.deepEqual(third.ui[0]!.options, ['Not now', 'Turn on']);
        await third.prompt('inventory');
        toolsFrom(join(beta, 'some/other/place/bundled.js'));
        third.answer = () => 'Turn on';
        third.send({ type: 'prompt', id: 'preference', message: 'events preference alpha' });
        await waitFor(() => third.records.some(r => r.type === 'response' && r.id === 'preference' && r.success));
        await third.prompt('catalog beta');
        toolsFrom(join(alpha, manifest.folder, 'bundled.js'));
        assert.match(third.toolResults('events_alpha_list_event_types').at(-1)!.text, /beta_tickets/);
        assert.equal(third.ui.length, 2);
    } finally { await third.stop(); }

    writeFileSync(join(beta, 'some/other/place/bundle.json'), '{"ask":true}');
    for (const mode of ['full', 'off']) {
        const pi = new Pi({ ...options, sessionDir: undefined, args: [], extensions: mode === 'full' ? [probe, EXTENSION] : [probe],
            env: { ...options.env, MCP_EVENTS_OFF: mode === 'off' ? '1' : '0' } });
        try {
            await pi.ready();
            await pi.prompt('inventory');
            assert.deepEqual(JSON.parse(readFileSync(report, 'utf8')), []);
            assert.equal(pi.ui.length, 0);
        } finally { await pi.stop(); }
    }
});
