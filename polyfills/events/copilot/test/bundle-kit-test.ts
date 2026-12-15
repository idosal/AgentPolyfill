import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { buildSync } from 'esbuild';
import { inventory } from '../src/bundle-kit/bundle.ts';
import { ownerKey } from '../src/choice.ts';
import { eventsFamily } from '../src/events-family.ts';
import type { InstalledPlugin } from '../src/plugin-servers.ts';
import { files } from './fixtures/files.ts';
import { Extension, newSession, ROOT, waitFor, world } from './harness.ts';
// @ts-expect-error Shared fixture runs directly in Node.
import { plugin, read, write } from './bundle-fixture.mjs';

function buildModule(contents: string) {
    return buildSync({ stdin: { contents, resolveDir: ROOT }, write: false, bundle: true, format: 'esm',
        platform: 'node', target: 'node22', external: ['@github/copilot-sdk/extension'] }).outputFiles[0]!.contents;
}

const bundle = buildModule(`
    import { joinSession } from '@github/copilot-sdk/extension';
    import { filesBundle } from './test/fixtures/files.ts';
    export const { run, inspect } = filesBundle(import.meta.url, joinSession);
`);
const choice = buildModule(`
    import { runChoice } from './src/bundle-kit/index.ts';
    import { files } from './test/fixtures/files.ts';
    await runChoice(files, import.meta.url);
`);

function rig(t: TestContext) {
    const w = world(), listing = join(w.dir, 'plugins.json');
    const children: Extension[] = [];
    const stop = async () => { for (const child of children.splice(0)) await child.stop(); };
    t.after(stop);

    function owner(name: string, version: string) {
        const p: InstalledPlugin = plugin(w.dir, name, { folder: eventsFamily.names.copy });
        const folder = join(p.rootPath!, files.names.copy);
        write(join(folder, 'release.json'), { extension: files.marker, host: 'copilot', version });
        writeFileSync(join(folder, 'bundle.mjs'), bundle);
        writeFileSync(join(folder, 'choice.mjs'), choice);
        const ext = join(p.rootPath!, 'extensions', name + '-files');
        write(join(ext, 'files.json'), { folder: files.names.copy });
        mkdirSync(ext + '-inventory');
        for (const [suffix, method] of [['', 'run'], ['-inventory', 'inspect']]) {
            const loader = "import { " + method + " } from '../../lib/files/bundle.mjs';\n";
            const action = method === 'run' ? 'if (!await run()) process.exit(0);'
                : 'const pending = await inspect(); if (pending) await pending.finished; process.exit(0);';
            writeFileSync(join(ext + suffix, 'extension.mjs'), loader + action);
        }
        const table = join(p.rootPath!, '.mcp.json');
        const { mcpServers } = read(table);
        for (const family of [eventsFamily, files]) {
            mcpServers[name + '-' + family.key] = {
                command: 'node', args: ['${PLUGIN_ROOT}/' + family.names.copy + '/bundle.mjs', '--bundled'],
                ...(family === files && { env: { DATA: '${PLUGIN_DATA}' } })
            };
        }
        write(table, { mcpServers });
        return p;
    }

    const alpha = owner('alpha', '1.2.0'), beta = owner('beta', '1.10.0');
    write(listing, [alpha, beta]);
    const configured = [alpha, beta].flatMap(p => Object.keys(read(join(p.rootPath!, '.mcp.json')).mcpServers)
        .map(name => ({ name, source: 'plugin', sourcePlugin: p.name, sourcePluginVersion: p.version, enabled: true })));
    const launch = (p: InstalledPlugin, family = files, id = newSession(), extra: NodeJS.ProcessEnv = {}) => {
        const env = w.env(id, { FAKE_COPILOT_PLUGINS: listing, FAKE_PROMPT_MODE: '1', ...extra, FAKE_COPILOT_CONFIGURED:
            JSON.stringify([...configured, { name: 'tickets', enabled: true, source: 'user' }]) });
        const entry = join(p.rootPath!, 'extensions', p.name + '-' + family.key);
        const service = new Extension(env, w.cwd, join(entry, 'extension.mjs'));
        const inspector = new Extension(env, w.cwd, join(entry + '-inventory', 'extension.mjs'));
        children.push(service, inspector);
        return { service, inspector };
    };
    const setChoice = (p: InstalledPlugin, family: typeof files, answer: string) => execFileSync(process.execPath,
        [join(p.rootPath!, family.names.copy, 'choice.mjs'), answer], { encoding: 'utf8', env: w.env('choice', {
            TEST_ROWS: listing, NODE_OPTIONS: '--require=' + JSON.stringify(join(ROOT, 'test/fake-sdk/installed.cjs'))
        }) }).trim();
    return { w, alpha, beta, listing, launch, setChoice, stop };
}

async function quiet(child: Extension) {
    await waitFor(() => child.child.exitCode === 0, 9000, 'copy to exit');
    assert.deepEqual(child.published, []);
}

test('a family reads its pointer, release marker, settings default and enabled full installation', t => {
    const { w, alpha } = rig(t);
    const members = (...extra: InstalledPlugin[]) => inventory(files, [alpha, ...extra], w.copilotHome);
    assert.deepEqual(members().map(m => [m.owner, m.folder, m.version, m.ask, m.permitted]), [
        ['alpha', realpathSync(join(alpha.rootPath!, files.names.copy)), '1.2.0', true, false]
    ]);
    assert.equal(members({ ...alpha, name: 'mcp-events' }).length, 1);
    assert.equal(members({ ...alpha, name: 'mcp-files', enabled: false }).length, 1);
    assert.deepEqual(members({ ...alpha, name: 'mcp-files' }), []);
    write(join(alpha.rootPath!, files.names.copy, 'release.json'), { extension: 'events', host: 'copilot', version: '9.0.0' });
    assert.deepEqual(members(), []);
    assert.equal(inventory(eventsFamily, [alpha], w.copilotHome).length, 1);
});

test('the family asks in Copilot and its saved answer, CLI, off aliases and full installation apply only to it', async t => {
    const { w, alpha, listing, launch, setChoice, stop } = rig(t);
    write(listing, [alpha]);
    const key = ownerKey('alpha', 'marketplace:local');
    const answer = join(w.copilotHome, files.names.choices, key);
    const id = newSession(), lock = join(w.copilotHome, 'session-state', id, 'inuse.' + process.pid + '.lock');
    mkdirSync(join(lock, '..'), { recursive: true });
    writeFileSync(lock, String(process.pid));
    write(join(w.copilotHome, 'open-sessions-state.json'), { [id]: { schemaVersion: 1,
        openedAt: new Date(Math.ceil(statSync(lock).birthtimeMs) + 1).toISOString() } });
    const first = launch(alpha, files, id, { FAKE_UI: 'no' });
    await quiet(first.inspector);
    assert.deepEqual(first.inspector.asked.map(q => [q.message, q.options]), [['Turn on Files for alpha?', ['Not now', 'Turn on']]]);
    assert.match(first.inspector.notices.join(' '), /Files for alpha is off.*lib\/files\/choice.mjs/);
    assert.equal(readFileSync(answer, 'utf8'), 'off');
    await quiet(first.service);
    assert.equal(inventory(eventsFamily, [alpha], w.copilotHome)[0]?.permitted, true);
    assert.equal(setChoice(alpha, files, 'reset'), 'The Files answer for alpha was reset. Restart each open Copilot session.');
    assert.equal(existsSync(answer), false);
    const grant = launch(alpha, files, id, { FAKE_UI: 'yes' });
    await quiet(grant.inspector);
    assert.equal(grant.inspector.reload, true);
    assert.equal(readFileSync(answer, 'utf8'), 'on');
    await stop();
    assert.match(setChoice(alpha, eventsFamily, 'off'), /Events for alpha is off/);
    write(listing, [alpha, { ...alpha, name: 'mcp-events' }]);
    const live = launch(alpha, files, newSession(), { MCP_EVENTS_OFF: '1' });
    await waitFor(() => live.service.published.length > 0);
    assert.deepEqual(live.service.published.map(t => t.name), ['alpha_files_list']);
    await stop();
    for (const off of [files.off, ...files.offAliases!]) {
        const copy = launch(alpha, files, newSession(), { [off]: '1' });
        await quiet(copy.service); await quiet(copy.inspector);
    }
    write(listing, [alpha, { ...alpha, name: 'mcp-files' }]);
    const full = launch(alpha);
    await quiet(full.service); await quiet(full.inspector);
});

test('co-located families serve the owner declarations and use separate state and live claims', async t => {
    const { w, alpha, listing, launch, setChoice } = rig(t);
    write(listing, [alpha]);
    setChoice(alpha, files, 'on');
    const id = newSession(), eventCopy = launch(alpha, eventsFamily, id), fileCopy = launch(alpha, files, id);
    await waitFor(() => fileCopy.service.published.length && eventCopy.service.published.length);
    const fileResult = await fileCopy.service.call('alpha_files_list');
    assert.equal(fileResult.isError, false);
    const key = ownerKey('alpha', 'marketplace:local');
    const fileState = join(w.copilotHome, files.names.state, key);
    assert.deepEqual(JSON.parse(fileResult.text), [{ name: 'alpha', id: key, root: realpathSync(alpha.rootPath!), stateFolder: fileState,
        servers: ['alpha-server'] }]);
    const eventResult = await eventCopy.service.call('alpha_events_list_event_types');
    assert.equal(eventResult.isError, false);
    assert.match(eventResult.text, /alpha-server.*ticket.created/s);
    assert.doesNotMatch(eventResult.text, /alpha-files|alpha-events|beta-server|tickets:/);
    assert.ok(existsSync(fileState));
    assert.ok(existsSync(join(w.state, eventsFamily.names.state, key, 'mcp-events.log')));
    for (const family of [files, eventsFamily]) {
        const dir = join(w.copilotHome, family.names.claims);
        const records = readdirSync(dir).flatMap(group => read(join(dir, group, 'claims.json')));
        assert.ok(records.some(row => row.owner === 'owner:alpha' && row.holder === 'alpha'));
    }
    setChoice(alpha, files, 'off');
    assert.deepEqual(JSON.parse((await fileCopy.service.call('alpha_files_list')).text)[0].servers, []);
    assert.equal((await eventCopy.service.call('alpha_events_list_event_types')).isError, false);
});

test('two Files copies combine by newest version then owner name, and respect separate service', async t => {
    const { alpha, beta, launch, stop, setChoice } = rig(t);
    for (const p of [alpha, beta]) setChoice(p, files, 'on');
    for (const leader of [beta, alpha]) {
        if (leader === alpha) write(join(alpha.rootPath!, files.names.copy, 'release.json'), { extension: files.marker, host: 'copilot', version: '1.10.0' });
        const id = newSession();
        const follower = launch(leader === alpha ? beta : alpha, files, id);
        const elected = launch(leader, files, id);
        await waitFor(() => elected.service.published.length);
        const owners = JSON.parse((await elected.service.call(leader.name + '_files_list')).text);
        assert.deepEqual(owners.map((row: { servers: string[] }) => row.servers).sort(), [['alpha-server'], ['beta-server']]);
        assert.deepEqual((await follower.service.joined).tools, []);
        await stop();
    }
    write(join(beta.rootPath!, files.names.copy, 'bundle.json'), { combine: false });
    const id = newSession();
    for (const p of [alpha, beta]) {
        const single = launch(p, files, id);
        await waitFor(() => single.service.published.length);
        const owners = JSON.parse((await single.service.call(p.name + '_files_list')).text);
        assert.deepEqual(owners.map((row: { name: string }) => row.name), [p.name]);
    }
});

test('private directory checks preserve rejected folders and symlink targets', { skip: process.platform === 'win32' }, async t => {
    const { chmodSync, symlinkSync } = await import('node:fs');
    const { privateDirectory } = await import('../src/session-inventory.ts');
    const w = world();
    const target = join(w.dir, 'target'), link = join(w.dir, 'link');
    mkdirSync(target); chmodSync(target, 0o755); symlinkSync(target, link);
    assert.throws(() => privateDirectory(link), /symbolic link/);
    assert.equal(statSync(target).mode & 0o777, 0o755);
    for (const mode of [0o775, 0o757]) {
        chmodSync(target, mode);
        assert.throws(() => privateDirectory(target), /another user can write/);
        assert.equal(statSync(target).mode & 0o777, mode);
    }
    chmodSync(target, 0o755);
    const uid = t.mock.method(process as NodeJS.Process & { getuid(): number }, 'getuid', () => statSync(target).uid + 1);
    assert.throws(() => privateDirectory(target), /another user/);
    assert.equal(statSync(target).mode & 0o777, 0o755);
    uid.mock.restore();
    if (process.platform === 'darwin') {
        execFileSync('/bin/chmod', ['+a', 'everyone allow list', target]);
        t.after(() => execFileSync('/bin/chmod', ['-N', target]));
        assert.throws(() => privateDirectory(target), /access control list/);
        assert.equal(statSync(target).mode & 0o777, 0o755);
    }
});

test('an invalid or missing inventory reply reports the handoff file', async () => {
    const { requestInventory } = await import('../src/session-inventory.ts');
    const w = world();
    for (const value of ['private parser input', '{}', undefined]) {
        const dir = join(w.copilotHome, newSession());
        mkdirSync(dir, { mode: 0o700 });
        const reading = requestInventory(dir);
        if (value !== undefined) {
            const [request] = readdirSync(dir);
            writeFileSync(join(dir, request!, 'plugins.json'), value);
        }
        await assert.rejects(reading, { message: 'Events could not read the plugins.json inventory reply in events-start, so open the Copilot session log.' });
    }
});
