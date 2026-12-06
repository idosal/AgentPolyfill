import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { type TestContext } from 'node:test';
import { Helper } from '../../codex/test/harness.ts';
import { bundleProfile } from './bundle-profile.ts';
import { files } from './files-copy.ts';

const { buildSync } = createRequire(new URL('../../../skills/codex/package.json', import.meta.url))('esbuild');
const sources = (tools) => tools.find(tool => tool.name === 'prepare_watch')?.inputSchema.properties.source.enum;

function fixture(t: TestContext) {
    const p = bundleProfile();
    const helpers: Helper[] = [];
    t.after(async () => {
        for (const h of helpers) if (h.child.exitCode === null && !h.child.signalCode) await h.stop();
        await p.close();
    });
    function install(owner: string, version = '1.0.0', settings?: object, native = false) {
        p.install(owner);
        const row = p.rows.get(owner);
        const folder = join(row.record.cache_path, files.names.copy);
        mkdirSync(folder, { recursive: true });
        if (settings) writeFileSync(join(folder, 'bundle.json'), JSON.stringify(settings));
        const bundle = buildSync({
            stdin: {
                contents: `import { startFiles } from './files-copy.ts'; await startFiles(import.meta.url, ${JSON.stringify(version)}, ${native});`,
                resolveDir: dirname(fileURLToPath(import.meta.url))
            },
            bundle: true, platform: 'node', target: 'node22', format: 'esm', write: false, metafile: true
        });
        assert.ok(!Object.keys(bundle.metafile.inputs).some(path => path.includes('node_modules/')));
        writeFileSync(join(folder, files.marker), bundle.outputFiles[0].contents);
        writeFileSync(join(folder, 'files-prompt.mjs'), `import './${files.marker}';\n`);
        const flag = '--files=' + version;
        function declare(kind: string, cap) {
            const path = cap.command.find(arg => arg.endsWith('.mjs'));
            const list = kind === 'hook' ? 'hooks' : 'mcp_servers';
            row.plugin.capabilities[list].push({ ...cap, source_relative_path: path, source_path: join(row.record.cache_path, path) });
            const stable_id = ['plugin', owner, kind, cap.id].join(':');
            const digest = row.record.package_sha256;
            p.approvals[stable_id] = { enabled: true, trusted_definition_hash: digest };
            row.runtime_capabilities.push({ status: 'trusted_enabled', candidate: {
                stable_id, kind, plugin_id: owner, capability_id: cap.id, source_digest: digest, definition_hash: digest
            } });
        }
        declare('mcp_server', { id: 'files-copy', transport: 'stdio', command: ['node', files.names.copy + '/' + files.marker, flag] });
        declare('hook', { id: 'files-copy-prompt', event: 'UserPromptSubmit', command: [
            'node', '--disable-warning=ExperimentalWarning', files.names.copy + '/files-prompt.mjs', flag, '--prompt'
        ] });
        p.save();
        return folder;
    }
    const state = (owner: string) => join(p.data(owner), files.names.data);
    const flag = (owner: string) => p.rows.get(owner).plugin.capabilities.mcp_servers.find(cap => cap.id === 'files-copy').command[2];
    function say(owner: string, prompt: string) {
        const env = p.env(owner);
        const r = spawnSync(process.execPath, [join(env.MUSE_PLUGIN_ROOT, files.names.copy, 'files-prompt.mjs'), flag(owner), '--prompt'], {
            env, encoding: 'utf8', timeout: 10000, input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: p.session, prompt })
        });
        assert.equal(r.status, 0, r.stderr);
        return r.stdout ? JSON.parse(r.stdout) : undefined;
    }
    function connect(owner: string, extra: Record<string, string> = {}) {
        const env = { ...p.env(owner), ...extra };
        const h = new Helper(env, join(env.MUSE_PLUGIN_ROOT, files.names.copy, files.marker), [flag(owner)]);
        helpers.push(h);
        return h;
    }
    async function listed(owner: string, extra: Record<string, string> = {}) {
        const h = connect(owner, extra);
        const tools = (await h.request('tools/list')).result.tools;
        if (tools.length) await h.stop();
        return tools.map(tool => tool.name);
    }
    return { p, install, say, connect, listed, state };
}

test('both families serve the same owner from separate state and session claims', async t => {
    const { p, install, connect, state } = fixture(t);
    const folder = install('alpha', '2.10.0', { ask: false });
    p.terminal(false);
    const events = await p.connect('alpha');
    assert.deepEqual(sources((await events.request('tools/list')).result.tools), ['plugin:alpha:feed']);
    const other = connect('alpha');
    assert.deepEqual((await other.request('tools/list')).result.tools.map(tool => tool.name), ['list_files']);
    const response = await other.call('list_files', {}, p.session);
    const [scope] = JSON.parse(response.text);
    assert.deepEqual(scope, {
        id: 'alpha', owner: 'alpha', root: p.env('alpha').MUSE_PLUGIN_ROOT, folder: realpathSync(folder), state: state('alpha'),
        dataDir: p.data('alpha'), servers: { 'plugin:alpha:feed': { url: 'https://alpha.invalid/mcp' } }, ask: false
    });
    assert.equal((await other.call('unlisted', {}, p.session)).isError, true);
    const otherClaims = join(dirname(p.claimsDir), files.names.claims);
    for (const dir of [p.claimsDir, otherClaims]) {
        const [session] = readdirSync(dir);
        const [record] = JSON.parse(readFileSync(join(dir, session, 'claims.json'), 'utf8'));
        assert.equal(record.owner, 'alpha');
        assert.equal(record.pid, dir === p.claimsDir ? events.child.pid : other.child.pid);
    }
    for (const base of [join(p.data('alpha'), 'mcp-events'), state('alpha')])
        assert.ok(existsSync(join(base, 'bundle-service', p.session, 'lock.sqlite')));
});

test('the approved marker, full plugin and global off keys belong to the serving family', async t => {
    const { p, install, listed, state } = fixture(t);
    const folder = install('alpha', '3.1.0', { ask: false });
    const row = p.rows.get('alpha');
    const cap = row.plugin.capabilities.mcp_servers.find(cap => cap.id === 'files-copy');
    const original = { ...cap };
    Object.assign(cap, { command: ['node', 'lib/files/other-bundle.mjs', '--files=3.1.0'],
        source_relative_path: 'lib/files/other-bundle.mjs', source_path: join(folder, 'other-bundle.mjs') });
    writeFileSync(cap.source_path, '');
    p.save();
    assert.deepEqual(await listed('alpha'), []);
    Object.assign(cap, original);
    p.rows.set('mcp-event-monitor', { record: { id: 'mcp-event-monitor', enabled: true } });
    p.save();
    assert.deepEqual(await listed('alpha', { MCP_EVENTS_OFF: '1' }), ['list_files']);
    p.rows.set('mcp-files', { record: { id: 'mcp-files', enabled: true } });
    p.save();
    assert.deepEqual(await listed('alpha'), []);
    p.rows.get('mcp-files').record.enabled = false;
    p.rows.delete('mcp-event-monitor');
    p.save();
    for (const key of [files.off, ...files.offAliases!]) {
        assert.deepEqual(await listed('alpha', { [key]: '1' }), []);
        for (const base of [p.data('mcp-files'), state('alpha')]) {
            mkdirSync(base, { recursive: true });
            writeFileSync(join(base, 'settings.json'), JSON.stringify({ [key]: '1' }));
            assert.deepEqual(await listed('alpha'), []);
            assert.deepEqual(sources(await p.start('alpha', { MUSE_SESSION_ID: randomUUID(), [key]: '1' })), ['plugin:alpha:feed']);
            writeFileSync(join(base, 'settings.json'), '{}');
        }
    }
    assert.deepEqual(await listed('alpha'), ['list_files']);
});

test('typed choices, ask defaults, help and the saved answer follow the family and the owner', async t => {
    const { p, install, say, listed, state } = fixture(t);
    install('alpha');
    const choice = join(state('alpha'), 'bundle-choice');
    p.terminal(false);
    assert.equal(say('alpha', 'turn on files for alpha'), undefined);
    assert.equal(existsSync(choice), false);
    p.terminal(true);
    assert.match(say('alpha', 'files help').reason, /Turn on Files for alpha/);
    assert.equal(existsSync(choice), false);
    assert.match(say('alpha', 'hello').systemMessage, /turn off files for alpha/);
    assert.equal(say('alpha', 'hello'), undefined);
    assert.deepEqual(await listed('alpha'), []);
    assert.match(say('alpha', 'skip files for alpha').reason, /Files for alpha is off/);
    assert.match(say('alpha', 'Turn ON files for Alpha.').reason, /Files for alpha is on/);
    assert.deepEqual(await listed('alpha'), ['list_files']);
    assert.equal(say('alpha', 'turn off events for alpha'), undefined);
    p.say('alpha', 'turn off events for alpha');
    assert.deepEqual(await p.start('alpha'), []);
    assert.deepEqual(await listed('alpha'), ['list_files']);
    assert.equal(readFileSync(choice, 'utf8'), 'on');
    p.say('alpha', 'turn on events for alpha');
    assert.match(say('alpha', 'turn off files for alpha').reason, /Files for alpha is off/);
    assert.deepEqual(await listed('alpha'), []);
    assert.deepEqual(sources(await p.start('alpha')), ['plugin:alpha:feed']);
    say('alpha', 'turn on files for alpha');
    p.terminal(false);
    assert.deepEqual(await listed('alpha'), []);
});

test('Files combines by semantic version then owner ID and leaves separate and refused owners out', async t => {
    const { p, install, connect, say, listed } = fixture(t);
    install('charlie', '2.10.0', { ask: false });
    install('alpha', '2.9.0', { ask: false });
    install('bravo', '2.10.0', { ask: false });
    install('solo', '3.0.0', { ask: false, combine: false });
    install('off', '4.0.0', { ask: false });
    const decoy = install('decoy', '5.0.0', { ask: false });
    const launcher = p.rows.get('decoy').plugin.capabilities.mcp_servers.find(cap => cap.id === 'files-copy');
    launcher.command[1] = files.names.copy + '/other-bundle.mjs';
    launcher.source_relative_path = launcher.command[1];
    launcher.source_path = join(decoy, 'other-bundle.mjs');
    writeFileSync(launcher.source_path, '');
    p.save();
    p.terminal(true);
    say('off', 'turn off files for off');
    const leader = connect('bravo');
    const scopes = async (h: Helper) => JSON.parse((await h.call('list_files', {}, p.session)).text);
    assert.deepEqual((await scopes(leader)).map(m => m.owner).sort(), ['alpha', 'bravo', 'charlie']);
    assert.deepEqual(await listed('alpha'), []);
    assert.deepEqual(await listed('charlie'), []);
    assert.deepEqual(await listed('off'), []);
    assert.deepEqual((await scopes(connect('solo'))).map(m => m.owner), ['solo']);
});

test('a lone family uses the Muse decline phrase and requires its approved preference hook', async t => {
    const { p, install, say, listed } = fixture(t);
    install('alpha');
    const caps = p.rows.get('alpha').plugin.capabilities;
    caps.mcp_servers = caps.mcp_servers.filter(cap => cap.id !== 'events-copy');
    p.save();
    p.terminal(true);
    assert.match(say('alpha', 'hello').systemMessage, /"not now for alpha"/);
    assert.match(say('alpha', 'not now for alpha').reason, /Files for alpha is off/);
    say('alpha', 'turn on files for alpha');
    assert.deepEqual(await listed('alpha'), ['list_files']);
    p.approvals['plugin:alpha:hook:files-copy-prompt'] = { enabled: false };
    p.save();
    assert.deepEqual(await listed('alpha'), []);
    assert.equal(say('alpha', 'turn off files for alpha'), undefined);
});

test('a family can keep its own MCP initialization and tool result content', async t => {
    const { p, install, connect } = fixture(t);
    install('alpha', '2.0.0', { ask: false }, true);
    const h = connect('alpha');
    const capabilities = { experimental: { downloads: {} } };
    await h.request('initialize', { protocolVersion: '2025-06-18', capabilities });
    assert.deepEqual((await h.request('tools/list')).result.tools.map(tool => tool.name), ['list_files']);
    const result = await h.request('tools/call', { name: 'list_files', arguments: {} });
    assert.deepEqual(result.result.content, [{ type: 'text', text: 'Files' }, { type: 'text', text: JSON.stringify(capabilities) }]);
    await h.stop();
    assert.equal(existsSync(join(p.data('alpha'), files.names.data, 'bundle-service', p.session, 'holder.json')), false);
});
