import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { MOD } from './harness.ts';

function fixture(t: TestContext, versions: Record<string, string>, reportedAt: Record<string, number | null> = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'events-claims-'));
    t.after(() => rmSync(dir, { force: true, recursive: true }));
    const rows = Object.entries(versions).map(([name, version]) => {
        const root = join(dir, name);
        const bundle = join(root, 'lib', name, 'events');
        mkdirSync(join(root, '.claude-plugin'), { recursive: true });
        writeFileSync(join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name }));
        cpSync(join(MOD, 'dist'), join(bundle, 'dist'), { recursive: true });
        cpSync(join(MOD, 'hooks'), join(bundle, 'hooks'), { recursive: true });
        writeFileSync(join(bundle, 'dist/package.json'), JSON.stringify({ name: 'mcp-events-claude-code', version, type: 'module' }));
        return { id: name + '@local', enabled: true, root, bundle };
    });
    const stores = join(dir, 'plugins/store');
    mkdirSync(stores, { recursive: true });
    const loadedAt = Date.now();
    const preferences = new Map<string, Record<string, { folder: string; at: number }>>();
    function report(session = 'session', pid = process.pid) {
        for (const row of rows) {
            const publisher = row.id.split('@')[0]!;
            if (reportedAt[publisher] === null) continue;
            const key = `mcp-events/bundle/${publisher}/loaded/${pid}/${session}`;
            const stored = preferences.get(row.id) ?? {};
            if (Object.hasOwn(stored, key)) continue;
            stored[key] = { folder: row.bundle, at: reportedAt[publisher] ?? Date.now() };
            preferences.set(row.id, stored);
            const hash = createHash('sha256').update(row.id).digest('hex').slice(0, 12);
            const file = join(stores, row.id.replace('@', '_') + '-' + hash + '.json');
            writeFileSync(file, JSON.stringify(stored));
        }
    }
    function run(name: string, session = 'session', visible = rows, action = 'start', pid = process.pid,
        options: { instance?: string; retry?: boolean } = {}) {
        report(session, pid);
        const owner = rows.find(r => r.id === name + '@local')!;
        const env = { ...process.env, CLAUDE_CONFIG_DIR: dir, CLAUDE_CODE_SESSION_ID: session, CLAUDE_PID: String(pid), CLAUDE_PLUGIN_DATA: join(dir, 'plugins/data', name + '-local') };
        const child = spawn(process.execPath, [join(MOD, 'dist/claims.js')], { env, stdio: 'pipe' });
        let stdout = '', stderr = '';
        child.stdout.on('data', b => stdout += b);
        child.stderr.on('data', b => stderr += b);
        child.stdin.on('error', () => {});
        child.stdin.end(JSON.stringify({ action, name, root: owner.root, bundle: owner.bundle, loadedAt, interactive: true, ...options,
            rows: visible.map(r => ({ id: r.id, enabled: r.enabled, root: r.root })) }));
        return once(child, 'close').then(([code]) => {
            assert.equal(code, 0, stderr);
            return JSON.parse(stdout).members.map((x: { name: string }) => x.name).sort() as string[];
        });
    }
    return { dir, rows, run, report };
}

for (const [versions, winner] of [
    [{ wind: '0.10.0', sea: '0.10.0' }, 'sea'],
    [{ wind: '0.11.0', sea: '0.10.1' }, 'wind'],
    [{ wind: '0.10.0', sea: '0.10.0', air: '0.10.0' }, 'air'],
    [{ wind: '1.0.0-rc.10', sea: '1.0.0-rc.2', air: '1.0.0-beta' }, 'wind'],
    [{ wind: '1.2.0', sea: '1.10.0', air: '1.9.0' }, 'sea']
] as [Record<string, string>, string][]) {
    test('only ' + winner + ' serves ' + JSON.stringify(versions), async t => {
        const { run } = fixture(t, versions);
        await Promise.all(Object.keys(versions).map(async name => assert.deepEqual(await run(name), name === winner ? Object.keys(versions).sort() : [])));
    });
}

test('private and unanswered owners stay outside the claimed group', async t => {
    const { rows, run } = fixture(t, { a: '1.0.0', b: '1.0.0', c: '1.0.0' });
    writeFileSync(join(rows[1]!.bundle, 'bundle.json'), '{"combine":false}');
    writeFileSync(join(rows[2]!.bundle, 'bundle.json'), '{"ask":true}');
    assert.deepEqual(await run('a'), ['a']);
    assert.deepEqual(await run('b'), ['b']);
});

test('a saved off excludes a default peer even with a current loaded entry', async t => {
    const { dir, report, run } = fixture(t, { a: '1.0.0', b: '1.0.0' });
    report();
    const file = join(dir, 'plugins/store', readdirSync(join(dir, 'plugins/store')).find(f => f.startsWith('b_'))!);
    const settings = JSON.parse(readFileSync(file, 'utf8'));
    writeFileSync(file, JSON.stringify({ ...settings, 'mcp-events/bundle/b': false }));
    assert.deepEqual(await run('a'), ['a']);
});

test('an example copy cannot admit a peer whose loaded copy asks for consent', async t => {
    const { rows, run } = fixture(t, { a: '1.0.0', b: '1.0.0' });
    const peer = rows[1]!;
    const loaded = join(peer.root, '.private/events');
    cpSync(peer.bundle, loaded, { recursive: true });
    writeFileSync(join(loaded, 'bundle.json'), '{"ask":true}');
    mkdirSync(join(peer.root, 'hooks'), { recursive: true });
    writeFileSync(join(peer.root, 'hooks/hooks.json'), '{"modules":["../.private/events/hooks/bundled.ts"]}');
    peer.bundle = loaded;
    assert.deepEqual(await run('a'), ['a']);
});

test('a peer needs a loaded entry from this host even if its folder contains a single copy', async t => {
    const { run } = fixture(t, { a: '1.0.0', b: '1.0.0', c: '1.0.0' }, { b: null, c: Date.now() - 60_000 });
    assert.deepEqual(await run('a'), ['a']);
});

test('after a clear a peer can identify its loaded copy while the new allocation starts', async t => {
    const reportedAt: Record<string, number | null> = { b: null };
    const { run, rows, report } = fixture(t, { a: '1.0.0', b: '1.0.0' }, reportedAt);
    const allocation = run('a', 'new-session', rows, 'resume');
    const timer = setTimeout(() => {
        delete reportedAt.b;
        report('new-session');
    }, 200);
    t.after(() => clearTimeout(timer));
    assert.deepEqual(await allocation, ['a', 'b']);
});

test('a later allocation recovers unattached claims while the host stays alive', async t => {
    const { dir, rows, run } = fixture(t, { a: '1.0.0', b: '1.0.0' });
    await run('a'); // The allocation result never reaches the hook.
    assert.deepEqual(await run('b'), []);
    const folder = join(dir, 'plugins/events-claims');
    for (const file of readdirSync(folder).filter(n => n.endsWith('.claim.json'))) {
        const past = new Date(Date.now() - 30_000);
        utimesSync(join(folder, file), past, past);
    }
    assert.deepEqual(await run('b'), ['b']);
    assert.deepEqual(await run('a', 'session', rows), ['a']);
});

test('only the same hook instance can recover its pending allocation immediately', async t => {
    const { rows, run } = fixture(t, { a: '1.0.0', b: '1.0.0' });
    const start = (instance: string, retry: boolean) => run('a', 'session', rows, 'start', process.pid, { instance, retry });
    assert.deepEqual(await start('first', false), ['a', 'b']);
    assert.deepEqual(await start('other', true), []);
    assert.deepEqual(await start('first', true), ['a', 'b']);
});

test('the attachment deadline preserves an attached worker and a solo reservation', async t => {
    const { dir, rows, run } = fixture(t, { a: '1.0.0', b: '1.0.0' });
    await run('b', 'session', rows, 'reserve');
    assert.deepEqual(await run('a'), ['a']);
    const folder = join(dir, 'plugins/events-claims');
    for (const file of readdirSync(folder).filter(n => n.endsWith('.json'))) {
        const path = join(folder, file);
        if (file.endsWith('.claim.json')) {
            const record = JSON.parse(readFileSync(path, 'utf8'));
            writeFileSync(path, JSON.stringify({ ...record, worker: process.pid, workerBirth: record.birth }));
        }
        const past = new Date(Date.now() - 30_000);
        utimesSync(path, past, past);
    }
    assert.deepEqual(await run('a'), []);
    assert.deepEqual(await run('b'), ['b']);
});

test('one incomplete inventory still covers every owner exactly once in either order', async t => {
    const { rows, run } = fixture(t, { a: '1.0.0', b: '1.0.0' });
    assert.deepEqual(await run('a', 'omitted', [rows[0]!]), ['a']);
    assert.deepEqual(await run('b', 'omitted'), ['b']);
    assert.deepEqual(await run('b', 'early', [rows[1]!]), ['b']);
    assert.deepEqual(await run('a', 'early'), ['a']);
    assert.deepEqual(await run('a', 'late'), ['a', 'b']);
    assert.deepEqual(await run('b', 'late', [rows[1]!]), []);
});

test('simultaneous sessions, stale replacement and session end', async t => {
    const { rows, run, dir } = fixture(t, { a: '1.0.0', b: '1.0.0' });
    const holder = spawn(process.execPath, ['-e', 'setInterval(()=>{}, 1000)']);
    t.after(() => { holder.kill(); });
    assert.deepEqual(await run('a', 'resume', rows, 'start', holder.pid!), ['a', 'b']);
    assert.deepEqual(await run('a', 'other'), ['a', 'b']);
    const done = once(holder, 'close');
    holder.kill();
    await done;
    const won = await Promise.all([run('b', 'resume', [rows[1]!]), run('a', 'resume')]);
    assert.deepEqual(won.flat().sort(), ['a', 'b']);
    for (const name of ['a', 'b']) for (const session of ['resume', 'other']) await run(name, session, rows, 'end');
    const claims = join(dir, 'plugins', 'events-claims');
    assert.deepEqual(readdirSync(claims).filter(file => file.endsWith('.json')).map(file => readFileSync(join(claims, file), 'utf8')), []);
});

test('a reused process ID cannot keep a previous session claim', { skip: process.platform === 'win32' }, async t => {
    const { run, dir } = fixture(t, { a: '1.0.0' });
    assert.deepEqual(await run('a'), ['a']);
    const folder = join(dir, 'plugins/events-claims');
    const path = join(folder, readdirSync(folder).find(n => n.endsWith('.claim.json'))!);
    const old = JSON.parse(readFileSync(path, 'utf8'));
    writeFileSync(path, JSON.stringify({ ...old, birth: 'earlier-process' }));
    assert.deepEqual(await run('a'), ['a']);
});

test('a second worker cannot attach with another copy’s identity', async t => {
    const { run, dir } = fixture(t, { a: '1.0.0' });
    await run('a');
    const child = spawn(process.execPath, [join(MOD, 'dist/helper.js'), '--owner', 'a', join(dir, 'a'), 'other', 'wrong'], {
        env: { ...process.env, CLAUDE_PLUGIN_DATA: join(dir, 'plugins/data/a-local'), CLAUDE_CONFIG_DIR: dir, CLAUDE_PID: String(process.pid), CLAUDE_CODE_SESSION_ID: 'session' }
    });
    let out = '';
    child.stdout.on('data', x => out += x);
    assert.notEqual((await once(child, 'close'))[0], 0);
    assert.equal(out, '');
});

test('the direct owner helper also needs the session claim', async t => {
    const { run, dir } = fixture(t, { a: '1.0.0' });
    await run('a');
    const child = spawn(process.execPath, [join(MOD, 'dist/helper.js'), '--owner', 'a', join(dir, 'a')], {
        env: { ...process.env, CLAUDE_CONFIG_DIR: dir, CLAUDE_PLUGIN_DATA: join(dir, 'data'), CLAUDE_CODE_SESSION_ID: 'session' }
    });
    let out = '';
    child.stdout.on('data', chunk => { out += chunk; child.kill(); });
    await once(child, 'close');
    assert.equal(out, '');
});

test('the internal claims command gives one actionable line outside Claude Code or with invalid input', t => {
    const { dir } = fixture(t, {});
    const script = join(MOD, 'dist/claims.js');
    const env = { ...process.env, CLAUDE_CONFIG_DIR: dir, CLAUDE_PID: String(process.pid), CLAUDE_PLUGIN_DATA: dir, CLAUDE_CODE_SESSION_ID: 'test' };
    const hint = 'This helper needs a request from Claude Code. At the Claude Code prompt, type /<plugin>-events using your plugin’s name.';
    function parseError(input: string) {
        try { JSON.parse(input); } catch (error) { return (error as Error).message.replace(/[\r\n]+/g, ' '); }
        assert.fail('expected invalid JSON');
    }
    for (const [args, input, session, expected] of [
        [[], '', '', hint], [['off'], '', 'test', hint], [[], '', 'test', parseError('')],
        [[], '{', 'test', parseError('{')], [[], 'bad\ninput', 'test', parseError('bad\ninput')],
        [[], JSON.stringify({ action: 'invalid', name: 'ships', root: dir, bundle: dir, rows: [] }), 'test', 'Invalid request.']
    ] as const) {
        const result = spawnSync(process.execPath, [script, ...args], { cwd: dir, env: { ...env, CLAUDE_CODE_SESSION_ID: session }, input, encoding: 'utf8' });
        assert.equal(result.status, 1);
        assert.equal(result.stdout, '');
        assert.equal(result.stderr, expected + '\n');
    }
});
