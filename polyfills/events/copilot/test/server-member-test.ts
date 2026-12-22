import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, realpathSync, statSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { buildSync } from 'esbuild';
import { askServerOwner, inventory } from '../src/bundle-kit/index.ts';
import { choice } from '../src/bundle-kit/choice.ts';
import { files } from './fixtures/files.ts';
import { ROOT, newSession, world } from './harness.ts';

const family = { ...files, copyKind: 'server' } as const;
const write = (path: string, value: unknown) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, JSON.stringify(value)); };

function rig() {
    const w = world(), home = w.copilotHome;
    const root = realpathSync(w.cwd), folder = join(root, 'custom copy'), key = 'alpha-files';
    const row = { name: 'alpha', version: '2.0.0', marketplace: 'market', enabled: true, rootPath: root };
    const manifest = { name: row.name, version: row.version };
    const entry = { type: 'local', command: 'node', args: ['${PLUGIN_ROOT}/custom copy/server.mjs', '--bundled'] };
    const release = { extension: files.marker, host: 'copilot', version: '1.0.3' };
    const config = join(root, '.mcp.json');
    write(join(root, 'plugin.json'), manifest);
    write(config, { mcpServers: { [key]: entry } });
    write(join(folder, 'release.json'), release);
    for (const name of ['server.mjs', 'choice.mjs']) writeFileSync(join(folder, name), '');
    const listing = () => inventory(family, [row], home);
    return { w, home, root, folder, key, row, manifest, entry, config, release, listing };
}

for (const shape of ['default', 'github', 'inline', 'reference', 'portable']) {
    test('server membership reads the ' + shape + ' declaration from the installed owner', () => {
        const { root, folder, key, entry, manifest, config, listing } = rig();
        rmSync(config);
        const map = { [key]: entry };
        const plugin = join(root, 'plugin.json');
        if (shape === 'default') { write(plugin, { ...manifest, mcpServers: './.mcp.json' }); write(config, { mcpServers: map }); }
        if (shape === 'github') write(join(root, '.github/mcp.json'), map);
        if (shape === 'inline') write(plugin, { ...manifest, mcpServers: map });
        if (shape === 'reference') {
            write(plugin, { ...manifest, mcpServers: './config/servers.json' });
            const file = join(root, 'config/servers.json');
            mkdirSync(dirname(file));
            writeFileSync(file, '\uFEFF' + JSON.stringify(map));
        }
        if (shape === 'portable') {
            const schema = 'https://agent-plugins.org/schemas/1.1.0/';
            write(plugin, { ...manifest, $schema: schema + 'plugin.schema.json' });
            write(join(root, 'mcp.json'), { $schema: schema + 'mcp.schema.json', mcpServers: map });
        }
        assert.deepEqual(listing().map(m => [m.owner, m.origin, m.folder, m.version, m.ask, m.permitted]),
            [['alpha', 'marketplace:market', folder, '1.0.3', true, false]]);
    });
}

test('server membership reads the entry a plugin shares with Claude Code', () => {
    const { folder, key, config, listing } = rig();
    for (const variable of ['CLAUDE_PLUGIN_ROOT', 'COPILOT_PLUGIN_ROOT']) {
        write(config, { mcpServers: { [key]: { command: 'node', args: ['${' + variable + '}/custom copy/server.mjs', '--bundled'], tools: ['*'] } } });
        assert.deepEqual(listing().map(m => m.folder), [folder]);
    }
});

for (const scenario of ['no declaration', 'two declarations', 'duplicate JSON key', 'shadowed server', 'outside path',
    'escaping symlink', 'missing --bundled', 'wrong command', 'wrong marker', 'wrong host', 'missing choice', 'wrong plugin version']) {
    test('server membership rejects ' + scenario, () => {
        const { root, folder, key, entry, manifest, config, release, listing } = rig();
        const server = (patch: object) => write(config, { [key]: { ...entry, ...patch } });
        switch (scenario) {
            case 'no declaration': rmSync(config); break;
            case 'two declarations': write(join(root, 'plugin.json'), { ...manifest, mcpServers: { [key]: entry } }); break;
            case 'duplicate JSON key': writeFileSync(config, '{"alpha-files":{},"alpha-\\u0066iles":' + JSON.stringify(entry) + '}'); break;
            case 'shadowed server': write(join(root, '.github/mcp.json'), { [key]: entry }); write(config, {}); break;
            case 'outside path': server({ args: ['${PLUGIN_ROOT}/../custom copy/server.mjs', '--bundled'] }); break;
            case 'escaping symlink':
                rmSync(join(folder, 'server.mjs'));
                writeFileSync(join(root, '..', 'server.mjs'), '');
                symlinkSync(join(root, '..', 'server.mjs'), join(folder, 'server.mjs'));
                break;
            case 'missing --bundled': server({ args: entry.args.slice(0, 1) }); break;
            case 'wrong command': server({ command: 'other' }); break;
            case 'wrong marker': write(join(folder, 'release.json'), { ...release, extension: 'events' }); break;
            case 'wrong host': write(join(folder, 'release.json'), { ...release, host: 'codex' }); break;
            case 'missing choice': rmSync(join(folder, 'choice.mjs')); break;
            case 'wrong plugin version': write(join(root, 'plugin.json'), { ...manifest, version: '9' }); break;
        }
        assert.deepEqual(listing(), []);
    });
}

function terminal(t: TestContext, home: string) {
    const id = newSession(), previous = process.env.COPILOT_AGENT_SESSION_ID;
    process.env.COPILOT_AGENT_SESSION_ID = id;
    t.after(() => {
        if (previous === undefined) delete process.env.COPILOT_AGENT_SESSION_ID;
        else process.env.COPILOT_AGENT_SESSION_ID = previous;
    });
    const lock = join(home, 'session-state', id, 'inuse.' + process.ppid + '.lock');
    mkdirSync(dirname(lock), { recursive: true });
    writeFileSync(lock, String(process.ppid));
    write(join(home, 'open-sessions-state.json'), { [id]: { schemaVersion: 1,
        openedAt: new Date(Math.ceil(statSync(lock).birthtimeMs) + 1).toISOString() } });
}

for (const [answer, state] of [['Turn on', 'on'], ['Not now', 'off']]) {
    test('the supplied question keeps ' + answer + ' and is asked once', async t => {
        const { home, listing } = rig();
        terminal(t, home);
        const owner = listing()[0]!;
        const asked: unknown[] = [], notices: string[] = [];
        const ask = () => askServerOwner({ family, home, owner, current: () => true,
            select: async (message, options) => { asked.push([message, options]); return answer; },
            tell: text => { notices.push(text); } });
        await Promise.all([ask(), ask()]);
        await ask();
        assert.deepEqual(asked, [['Turn on Files for alpha?', ['Not now', 'Turn on']]]);
        assert.equal(choice(family, home, owner.key), state);
        assert.equal(listing()[0]?.permitted, state === 'on');
        assert.equal(notices.length, 1);
        assert.match(notices[0]!, /choice\.mjs/);
    });
}

test('an unavailable question leaves the choice pending and reports the settings command once', async t => {
    const { home, listing } = rig();
    const owner = listing()[0]!, notices: string[] = [];
    const options = { family, home, owner, current: () => true, tell: (text: string) => { notices.push(text); } };
    let asked = 0;
    await askServerOwner({ ...options, select: async () => { asked++; return 'Turn on'; } });
    assert.equal(asked, 0);
    terminal(t, home);
    await askServerOwner(options);
    await askServerOwner({ ...options, select: async () => { throw Error('no form'); } });
    assert.equal(choice(family, home, owner.key), undefined);
    assert.equal(listing()[0]?.permitted, false);
    assert.equal(notices.length, 1);
    assert.match(notices[0]!, /is off because Copilot could not show the question.*choice\.mjs.*on$/);
});

test('runChoice identifies an installed server copy for on, off and reset', () => {
    const { w, row, home, folder, listing } = rig();
    const owner = listing()[0]!, script = join(folder, 'choice.mjs'), rows = join(w.dir, 'rows.json');
    const contents = "import { runChoice } from './src/bundle-kit/index.ts'; import { files } from './test/fixtures/files.ts'; await runChoice({...files, copyKind:'server'}, import.meta.url);";
    writeFileSync(script, buildSync({ stdin: { contents, resolveDir: ROOT }, write: false, bundle: true,
        format: 'esm', platform: 'node', target: 'node22' }).outputFiles[0]!.contents);
    write(rows, [row]);
    const run = (...args: string[]) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8',
        env: w.env('choice', { TEST_ROWS: rows, NODE_OPTIONS: '--require=' + JSON.stringify(join(ROOT, 'test/fake-sdk/installed.cjs')) }) });
    for (const answer of ['on', 'off', 'reset']) {
        const result = run(answer);
        assert.equal(result.status, 0, result.stderr);
        assert.equal(choice(family, home, owner.key), answer === 'reset' ? undefined : answer);
    }
    assert.match(run('other', 'on').stderr, /No installed Files copy matches/);
    write(rows, []);
    assert.match(run('on').stderr, /No installed plugin carries Files/);
});
