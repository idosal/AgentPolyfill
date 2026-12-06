import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { deferred, owner, runtime, setEnv, setup } from '../../../events/pi/test/bundle-fixture.ts';
import { ORDERS, serveFiles } from '../../codex/test/fixture-files-server.mjs';
import { registerFiles } from '../src/bundled.ts';

const adapter = fileURLToPath(new URL('..', import.meta.url));
type Runtime = ReturnType<typeof runtime>;
function pack(root: string, name: string, version = '0.1.0', settings?: object) {
    const events = owner(root, name);
    const pkg = join(root, name), dir = join(pkg, 'vendor/files');
    mkdirSync(dir, { recursive: true });
    const file = join(pkg, 'package.json');
    const manifest = JSON.parse(readFileSync(file, 'utf8'));
    manifest.pi.extensions.push('./vendor/files/bundled.js');
    writeFileSync(file, JSON.stringify(manifest));
    const entry = join(dir, 'bundled.js');
    writeFileSync(entry, '');
    writeFileSync(join(dir, 'version.json'), JSON.stringify({ name: 'mcp-files-pi', version }));
    if (settings) writeFileSync(join(dir, 'bundle.json'), JSON.stringify(settings));
    return { entry, events, server: join(pkg, 'server.js') };
}
function register(r: Runtime, label: string, entry: string) {
    const api: ExtensionAPI = r.api(label);
    registerFiles(api, entry);
    return api;
}
function names(r: Runtime, label: string) {
    return r.registrations.get(label)!.filter(t => t.exposure !== 'hidden').map(t => t.name);
}
const suffixes = ['list_file_servers', 'describe_file_tool', 'call_file_tool'];
const toolsFor = (prefix: string) => suffixes.map(name => prefix + '_' + name);
function call(r: Runtime, label: string, name: string, args = {}, ctx: object = r.ctx) {
    const tool = r.registrations.get(label)!.find(t => t.name === name && t.exposure !== 'hidden');
    assert.ok(tool, name);
    return tool.execute('id', args, undefined, undefined, ctx);
}
async function catalog(r: Runtime, label: string, name: string) {
    const result = await call(r, label, name);
    return result.content.map((b: { text: string }) => b.text).join('\n');
}
function stateKey(root: string, name: string) {
    return createHash('sha256').update(name + '\0' + realpathSync(join(root, name))).digest('hex');
}

test('the manifest ships the built copy, its marker and both licenses at the package version', () => {
    const json = (path: string) => JSON.parse(readFileSync(join(adapter, path), 'utf8'));
    const manifest = json('bundle-manifest.json');
    assert.deepEqual([manifest.host, manifest.extension, manifest.folder, manifest.version], ['pi', 'files', 'vendor/files', json('package.json').version]);
    assert.deepEqual(manifest.entry.json, [{ file: 'package.json', path: ['pi', 'extensions'], append: './{folder}/bundled.js' }]);
    assert.deepEqual(json('bundle/version.json'), { name: 'mcp-files-pi', version: manifest.version });
    assert.deepEqual(manifest.files.map((f: { to: string }) => f.to).sort(), ['LICENSE', 'README.md', 'THIRD_PARTY_LICENSES.txt', 'bundled.js', 'version.json']);
    for (const file of manifest.files) assert.equal(createHash('sha256').update(readFileSync(join(adapter, file.from))).digest('hex'), file.sha256);
    execFileSync(process.execPath, [join(adapter, 'build.mjs'), '--check']);
});

test('Events and Files each list only owner declarations and their preferences are independent', async t => {
    const root = setup(t), r = runtime(root), alpha = pack(root, 'alpha'), other = pack(root, 'other');
    setEnv(t, 'MCP_FILES_SKIP', 'filtered');
    writeFileSync(join(root, 'mcp.json'), JSON.stringify({ mcpServers: { shadowed: { command: 'personal' } } }));
    register(r, 'files', alpha.entry);
    copyFileSync(join(adapter, '../../events/pi/extension/dist/bundled.js'), alpha.events);
    const events = await import(pathToFileURL(alpha.events).href);
    events.default(r.api('events'));
    const rows: { name: string; extensionPath: string; config: object }[] = [['owned', alpha.server], ['shadowed', alpha.server], ['foreign', other.server], ['eventsCopy', alpha.events], ['filesCopy', alpha.entry]]
        .map(([name, extensionPath]) => ({ name, extensionPath, config: { command: 'unused', enabled: false } }));
    const filesRows = rows.concat(['filtered', 'protocol', 'shell'].map(name => ({ name, extensionPath: alpha.server,
        config: { command: 'unused', ...(name === 'protocol' && { protocol: 'invalid' }), ...(name === 'shell' && { env: { TOKEN: '!false' } }) } })));
    r.seen.set('events', rows);
    r.seen.set('files', filesRows);
    await r.start();
    try {
        assert.deepEqual(names(r, 'files'), toolsFor('files_alpha'));
        assert.equal(names(r, 'events').length, 6);
        assert.equal(r.questions.length, 0);
        for (const [label, tool] of [['events', 'events_alpha_list_event_types'], ['files', 'files_alpha_list_file_servers']]) {
            const text = await catalog(r, label, tool);
            assert.match(text, /owned/);
            assert.doesNotMatch(text, /shadowed|foreign|eventsCopy|filesCopy|personal/);
            if (label === 'files') {
                assert.match(text, /filtered: left alone: excluded/);
                assert.match(text, /protocol: left alone: Pi does not accept/);
                assert.match(text, /shell: left alone:.*could not be resolved/);
            }
        }
        r.ctx.ui.select = async () => 'Not now';
        assert.deepEqual(await r.fire('input', { source: 'rpc', text: 'files preference alpha' }), { action: 'handled' });
        assert.deepEqual(names(r, 'files'), []);
        assert.equal(names(r, 'events').length, 6);
        assert.equal(readFileSync(join(root, 'mcp-files-pi-choices', stateKey(root, 'alpha'), 'choice'), 'utf8'), 'off\n');
    } finally { await r.stop(); }
});

for (const [betaVersion, leader] of [['1.10.0', 'beta'], ['1.2.0', 'alpha']]) {
    test('the elected ' + leader + ' serves both owners and a separate copy serves alone', async t => {
        const root = setup(t), r = runtime(root);
        for (const [name, version] of [['beta', betaVersion], ['solo', '3.0.0'], ['alpha', '1.2.0']]) {
            const p = pack(root, name, version, { combine: name !== 'solo' });
            register(r, name, p.entry);
            r.seen.set(name, [{ name: name + '_declared', extensionPath: p.server, config: { command: 'unused', enabled: false } }]);
        }
        await r.start();
        try {
            assert.deepEqual(names(r, leader), toolsFor('files_' + leader));
            assert.deepEqual(names(r, leader === 'beta' ? 'alpha' : 'beta'), []);
            assert.deepEqual(names(r, 'solo'), toolsFor('files_solo'));
            const combined = await catalog(r, leader, 'files_' + leader + '_list_file_servers');
            assert.match(combined, /alpha_declared/);
            assert.match(combined, /beta_declared/);
            assert.doesNotMatch(combined, /solo_declared/);
            const solo = await catalog(r, 'solo', 'files_solo_list_file_servers');
            assert.match(solo, /solo_declared/);
            assert.doesNotMatch(solo, /alpha_declared|beta_declared/);
            assert.deepEqual(r.questions, []);
        } finally { await r.stop(); }
    });
}

for (const answer of ['Not now', 'Turn on']) {
    test('ask saves ' + answer + ' and the decision still applies with ask off', async t => {
        const root = setup(t), p = pack(root, 'alpha', '1.0.0', { ask: true });
        const peer = pack(root, 'peer', '0.1.0');
        const start = async () => {
            const r = runtime(root, true, answer);
            register(r, 'alpha', p.entry);
            register(r, 'peer', peer.entry);
            r.seen.set('alpha', [{ name: 'alpha_shop', config: { command: 'unused', enabled: false }, extensionPath: p.server }]);
            await r.start();
            return r;
        };
        for (const ask of [true, false]) {
            if (!ask) writeFileSync(join(dirname(p.entry), 'bundle.json'), '{}');
            const r = await start();
            try {
                assert.equal(r.questions.length, ask ? 1 : 0);
                if (ask) assert.deepEqual(r.questions[0]!.options, ['Not now', 'Turn on']);
                const leader = answer === 'Turn on' ? 'alpha' : 'peer';
                const text = await catalog(r, leader, 'files_' + leader + '_list_file_servers');
                assert.equal(text.includes('alpha_shop'), answer === 'Turn on');
                assert.equal(names(r, 'alpha').length, answer === 'Turn on' ? 3 : 0);
            } finally { await r.stop(); }
        }
    });
}

test('global off, unattended ask, and a loaded full Files package suppress the copy', async t => {
    const root = setup(t), p = pack(root, 'alpha', '1.0.0', { ask: true });
    for (const mode of ['full', 'unattended', 'off']) {
        const r = runtime(root, mode !== 'unattended');
        if (mode === 'off') setEnv(t, 'MCP_FILES_OFF', '1');
        const api = register(r, 'files', p.entry);
        if (mode === 'full') t.mock.method(api, 'getAllTools', () => [{ name: 'list_file_servers', sourceInfo: { path: join(adapter, 'extension/dist/index.js') } }]);
        await r.start();
        try {
            assert.deepEqual(names(r, 'files'), []);
            assert.deepEqual(r.questions, []);
            assert.ok(!existsSync(join(root, 'mcp-files-pi')));
        } finally { await r.stop(); }
    }
});

test('a peer transfer uses Pi tool visibility, asks each time and writes only to the declaring owner', async t => {
    const root = setup(t), r = runtime(root), alpha = pack(root, 'alpha'), beta = pack(root, 'beta');
    const server = await serveFiles();
    t.after(() => { server.close(); });
    setEnv(t, 'MCP_FILES_DIR', join(root, 'full-downloads'));
    const api = register(r, 'alpha', alpha.entry);
    register(r, 'beta', beta.entry);
    r.seen.set('beta', [{ name: 'shop', config: { url: server.url }, extensionPath: beta.server }]);
    const builtin = { name: 'mcp__shop__export_orders', sourceInfo: { path: 'builtin:mcp' }, namespace: { aliases: ['shop'] } };
    t.mock.method(api, 'getAllTools', () => [builtin]);
    const ctx = { ...r.ctx, ui: { ...r.ctx.ui }, tools: [builtin] };
    const transfer = () => call(r, 'alpha', 'files_alpha_call_file_tool', { server: 'shop', tool: 'export_orders', arguments: { note: 'October' } }, ctx);
    await r.start();
    try {
        ctx.tools = [];
        assert.match((await transfer()).content[0].text, /doesn't let Pi use/);
        assert.deepEqual(r.questions, []);
        ctx.tools = [builtin];
        const scope = join(root, 'mcp-files-pi/bundled', stateKey(root, 'beta'));
        for (const choice of ['Do not call it', 'Call it and save its files']) {
            ctx.ui.select = async (title, options) => {
                assert.match(title, /Call export_orders on the MCP server "shop"/);
                assert.match(title, /October/);
                assert.ok(title.includes(join(scope, 'downloads')));
                assert.ok(title.includes('the Files copy in beta'));
                assert.deepEqual(options, ['Do not call it', 'Call it and save its files']);
                return choice;
            };
            const result = await transfer();
            if (choice === 'Do not call it') {
                assert.match(result.content[0].text, /The user chose not to call the tool/);
                assert.equal(server.calls().length, 0);
            } else {
                const path = /- saved: "([^"]+)"/.exec(result.content[0].text)?.[1];
                assert.ok(path?.startsWith(join(scope, 'downloads') + '/'));
                assert.equal(readFileSync(path!, 'utf8'), ORDERS);
                assert.equal(server.calls().length, 1);
            }
        }
        assert.ok(!existsSync(join(root, 'full-downloads')));
        assert.ok(!existsSync(join(root, 'mcp-files-pi/bundled', stateKey(root, 'alpha'), 'downloads')));
        ctx.ui.select = async () => {
            writeFileSync(join(root, 'mcp.json'), JSON.stringify({ mcpServers: { shop: { command: 'personal' } } }));
            return 'Call it and save its files';
        };
        assert.match((await transfer()).content[0].text, /changed while the question was open/);
        assert.equal(server.calls().length, 1);
        assert.doesNotMatch(await catalog(r, 'alpha', 'files_alpha_list_file_servers'), /shop/);

        writeFileSync(join(root, 'mcp.json'), '{}');
        const asked = deferred<AbortSignal>();
        ctx.ui.select = async (_title, _options, options) => {
            const signal = options!.signal!;
            asked.resolve(signal);
            await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
            return 'Call it and save its files';
        };
        const pending = transfer();
        const signal = await asked.promise;
        r.ctx.ui.select = async () => 'Not now';
        await r.fire('input', { source: 'rpc', text: 'files preference beta' });
        assert.ok(signal.aborted);
        assert.match((await pending).content[0].text, /cancelled/);
        assert.equal(server.calls().length, 1);
    } finally { await r.stop(); }
});
