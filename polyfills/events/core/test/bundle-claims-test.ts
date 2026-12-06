import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { createClaimStore } from '../src/bundle/index.ts';

const posix = { skip: !process.getuid };
const entry = new URL('../src/bundle/index.ts', import.meta.url).href;

test('claim errors use the family label and default to Events', () => {
    for (const label of [undefined, 'Skills']) {
        const prefix = label ?? 'Events';
        const options = { label, directory: '.', holder: 'copy', hostPid: process.pid };
        assert.throws(() => createClaimStore({ ...options, session: '' }),
            { message: prefix + ' needs a nonempty identifier.' });
        assert.throws(() => createClaimStore({ ...options, session: 'session' }),
            { message: prefix + ' needs an absolute, private POSIX claims directory.' });
    }
});

function fixture(t: TestContext) {
    const root = mkdtempSync(join(tmpdir(), 'bundle-claims-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const directory = join(root, 'claims');
    const store = (holder: string, session = 'session', hostPid = process.pid) =>
        createClaimStore({ directory, session, hostPid, holder });
    return { directory, store };
}

function host(t: TestContext) {
    const child = spawn(process.execPath, ['-e', 'process.stdin.resume()'], { stdio: ['pipe', 'ignore', 'ignore'] });
    const closed = once(child, 'close');
    t.after(async () => { child.kill(); await closed; });
    return { pid: child.pid!, stop: async () => { child.kill(); await closed; } };
}

// Both callers announce readiness before either receives the list of owners.
function contender(t: TestContext, directory: string, holder: string) {
    const child = spawn(process.execPath, ['--input-type=module', '-e', `
        import { createClaimStore } from ${JSON.stringify(entry)};
        const [directory, holder, pid] = process.argv.slice(1);
        const store = createClaimStore({ directory, session: 'session', holder, hostPid: Number(pid) });
        process.once('message', async owners => {
            process.send(await store.takeMany(owners), () => process.disconnect());
        });
        process.send('ready');
    `, directory, holder, String(process.pid)], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    const closed = once(child, 'close');
    t.after(async () => { child.kill(); await closed; });
    const receive = () => Promise.race([
        once(child, 'message').then(([message]) => message),
        closed.then(([code]) => { throw Error('Contender exited before replying: ' + code); })
    ]);
    const ready = receive();
    return { ready, async take(owners: string[]): Promise<string[]> {
        const reply = receive();
        child.send(owners);
        return await reply;
    } };
}

for (const stale of [false, true]) {
    test('one process wins a batch on ' + (stale ? 'stale' : 'vacant') + ' claims', posix, async t => {
        const { directory, store } = fixture(t);
        const owners = ['sea', 'air', 'land'];
        if (stale) {
            const previous = host(t);
            assert.deepEqual(await store('old', 'session', previous.pid).takeMany(owners), owners);
            await previous.stop();
        }
        const contenders = ['first', 'second', 'third'].map(id => contender(t, directory, id));
        await Promise.all(contenders.map(c => c.ready));
        const results = await Promise.all(contenders.map(c => c.take(owners)));
        assert.deepEqual(results.filter(r => r.length), [owners]);
        const winner = ['first', 'second', 'third'][results.findIndex(r => r.length)];
        const observer = store('observer');
        for (const owner of owners) assert.deepEqual(await observer.read(owner), { holder: winner, pid: process.pid });
    });
}

test('only the acquiring store can release, including across equal holder names', posix, async t => {
    const { directory, store } = fixture(t);
    const a = store('copy'), b = store('copy');
    assert.equal(lstatSync(directory).mode & 0o077, 0);
    assert.equal(await a.take('sea'), true);
    assert.equal(await a.take('sea'), false);
    assert.deepEqual(await b.takeMany(['sea', 'air', 'air']), ['air']);
    assert.equal(await b.release('sea'), false);
    assert.equal(await a.release('sea'), true);
    assert.equal(await a.read('sea'), undefined);
    assert.equal(await b.take('sea'), true);
    assert.equal(await a.release('sea'), false);
    assert.equal(await b.release('sea'), true);
    assert.equal(await b.release('air'), true);
});

test('session keys and owner names are opaque and sweep visits only its session', posix, async t => {
    const { directory, store } = fixture(t);
    const previous = host(t);
    const owner = '../__proto__';
    const a = store('first', '../one'), b = store('second', '../two');
    assert.deepEqual(await store('old', '../one', previous.pid).takeMany([owner, 'lost']), [owner, 'lost']);
    assert.deepEqual(await store('old', '../two', previous.pid).takeMany([owner]), [owner]);
    assert.equal(await a.take('live'), true);
    await previous.stop();
    assert.equal(await a.read(owner), undefined);
    assert.equal(await a.sweep(), 2);
    assert.equal(await a.sweep(), 0);
    assert.equal(await b.sweep(), 1);
    assert.deepEqual(await a.read('live'), { holder: 'first', pid: process.pid });
    assert.equal(await a.take(owner), true);
    assert.equal(await b.take(owner), true);
    assert.equal(await b.release(owner), true);
    assert.deepEqual(await a.read(owner), { holder: 'first', pid: process.pid });
    assert.deepEqual(readdirSync(join(directory, '..')), ['claims']);
});

test('a reused host PID loses the old claim and its release cannot touch the successor',
    { skip: !['darwin', 'linux'].includes(process.platform) }, async t => {
        const { directory, store } = fixture(t);
        const old = store('old'), next = store('next');
        assert.equal(await old.take('sea'), true);
        const [session] = readdirSync(directory);
        const file = join(directory, session!, 'claims.json');
        const records = JSON.parse(readFileSync(file, 'utf8'));
        assert.match(records[0].start, /^[0-9a-f]+$/);
        records[0].start = '0'.repeat(records[0].start.length);
        writeFileSync(file, JSON.stringify(records));
        assert.equal(await next.read('sea'), undefined);
        assert.equal(await next.take('sea'), true);
        assert.equal(await old.release('sea'), false);
        assert.deepEqual(await next.read('sea'), { holder: 'next', pid: process.pid });
    });

test('wait returns the live holder or times out without taking the claim', posix, async t => {
    const { store } = fixture(t);
    const leader = store('leader'), follower = store('follower');
    const previous = host(t);
    const departed = store('old', 'session', previous.pid);
    assert.equal(await departed.take('sea'), true);
    await previous.stop();
    const start = performance.now();
    assert.equal(await follower.wait('sea', 60), undefined);
    const elapsed = performance.now() - start;
    assert.ok(elapsed >= 50 && elapsed < 1_000, 'elapsed ' + elapsed);
    assert.equal(await departed.take('air'), false);
    const waiting = follower.wait('sea', 1_000);
    await new Promise(resolve => setTimeout(resolve, 35));
    assert.equal(await leader.take('sea'), true);
    assert.deepEqual(await waiting, { holder: 'leader', pid: process.pid });
    await assert.rejects(follower.wait('sea', Infinity), /timeout/i);
});

test('a crashed writer leaves the published batch intact and its staging files can be swept', posix, async t => {
    const { directory, store } = fixture(t);
    const current = store('active');
    assert.equal(await current.take('sea'), true);
    const writer = host(t);
    const sessionDir = join(directory, readdirSync(directory)[0]!);
    const marker = writer.pid + '.unknown.' + randomUUID();
    const lock = join(sessionDir, 'writer');
    const stage = join(sessionDir, 'stage-' + marker);
    for (const dir of [lock, stage]) {
        mkdirSync(dir, { mode: 0o700 });
        writeFileSync(join(dir, marker), '[', { mode: 0o600 });
    }
    await writer.stop();
    assert.deepEqual(await current.read('sea'), { holder: 'active', pid: process.pid });
    assert.equal(await current.sweep(), 0);
    assert.deepEqual(readdirSync(sessionDir), ['claims.json']);
    assert.deepEqual(await current.takeMany(['sea', 'air']), ['air']);
});

test('the store rejects shared directories, links and a later loss of privacy', posix, async t => {
    const { directory, store } = fixture(t);
    mkdirSync(directory, { mode: 0o700 });
    chmodSync(directory, 0o750);
    assert.throws(() => store('copy'), /private/i);
    chmodSync(directory, 0o700);
    const a = store('copy');
    const link = join(directory, '..', 'link');
    symlinkSync(directory, link);
    assert.throws(() => createClaimStore({ directory: link, session: 's', hostPid: process.pid, holder: 'c' }), /private/i);
    chmodSync(directory, 0o755);
    await assert.rejects(a.take('sea'), /private/i);
    await assert.rejects(a.read('sea'), /private/i);
    for (const label of [undefined, 'Skills']) {
        assert.throws(() => createClaimStore({ directory, session: 's', hostPid: process.pid, holder: 'c', label }),
            { message: (label ?? 'Events') + ' needs a private claims directory.' });
    }
});

test('a macOS ACL cannot grant access through an owner-only mode', { skip: process.platform !== 'darwin' }, t => {
    const { directory, store } = fixture(t);
    mkdirSync(directory, { mode: 0o700 });
    execFileSync('/bin/chmod', ['+a', 'everyone allow list', directory]);
    assert.throws(() => store('copy'), /private/i);
    for (const label of [undefined, 'Skills']) {
        assert.throws(() => createClaimStore({ directory, session: 's', hostPid: process.pid, holder: 'c', label }),
            { message: (label ?? 'Events') + ' needs a private claims directory without an ACL.' });
    }
});
