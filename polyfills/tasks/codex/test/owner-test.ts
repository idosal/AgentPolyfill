import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs, { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { claimSessionOwner, withStoreLock } from '../../core/src/owner.ts';
import { TaskStore } from '../../core/src/store.ts';

const ownerModule = new URL('../../core/src/owner.ts', import.meta.url).href;

function worker(dir: string, source: string) {
    const child = spawn(process.execPath, ['--input-type=module', '-e', source, dir, ownerModule], {
        cwd: dir, env: {}, stdio: ['ignore', 'pipe', 'pipe']
    });
    let output = '';
    let errors = '';
    child.stdout.on('data', (chunk: Buffer) => { output += chunk; });
    child.stderr.on('data', (chunk: Buffer) => { errors += chunk; });
    const exit = new Promise<void>((resolve, reject) => {
        child.once('error', reject);
        child.once('close', (code, signal) => {
            if (code === 0 || signal === 'SIGKILL') resolve();
            else reject(new Error(`Owner worker exited with ${code}: ${errors}`));
        });
    });
    return { child, exit, result: () => output.trim(), async started() {
        if (!output) await Promise.race([
            new Promise((resolve) => child.stdout.once('data', resolve)),
            exit
        ]);
        return output.trim();
    } };
}

const acquire = `
    const { claimSessionOwner } = await import(process.argv[2]);
    const release = claimSessionOwner(process.argv[1]);
    console.log(release ? 'owner' : 'waiting');
    if (release) setInterval(() => {}, 1000);
`;

test('a crashed owner and simultaneous contenders leave exactly one live session owner', { timeout: 15_000 }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tasks-owner-'));
    const workers: ReturnType<typeof worker>[] = [];
    try {
        const crashed = worker(dir, acquire);
        workers.push(crashed);
        assert.equal(await crashed.started(), 'owner');
        assert.equal(claimSessionOwner(dir), undefined);
        crashed.child.kill('SIGKILL');
        await crashed.exit;
        const contenders = Array.from({ length: 5 }, () => worker(dir, acquire));
        workers.push(...contenders);
        const results = await Promise.all(contenders.map((contender) => contender.started()));
        assert.deepEqual(results.sort(), ['owner', 'waiting', 'waiting', 'waiting', 'waiting']);
        assert.equal(readdirSync(join(dir, 'owner.v2')).length, 1);
    } finally {
        for (const contender of workers) contender.child.kill('SIGKILL');
        await Promise.allSettled(workers.map((contender) => contender.exit));
        rmSync(dir, { recursive: true, force: true });
    }
});

test('takeover recovers an empty lock directory without touching task state', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tasks-owner-'));
    try {
        mkdirSync(join(dir, 'owner.v2'));
        writeFileSync(join(dir, 'tasks.json'), '{"tasks":[]}');
        const release = claimSessionOwner(dir);
        assert.ok(release);
        assert.equal(readFileSync(join(dir, 'tasks.json'), 'utf8'), '{"tasks":[]}');
        assert.equal(claimSessionOwner(dir), undefined);
        release();
        const successor = claimSessionOwner(dir);
        assert.ok(successor);
        release();
        assert.equal(claimSessionOwner(dir), undefined);
        successor();
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('migration observes a live legacy PID and leaves an unidentified legacy reclaim in place', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tasks-owner-'));
    try {
        const owner = join(dir, 'owner.pid');
        mkdirSync(owner + '.reclaim');
        writeFileSync(owner, String(process.pid));
        assert.equal(claimSessionOwner(dir), undefined);
        assert.equal(readFileSync(owner, 'utf8'), String(process.pid));
        rmSync(owner + '.reclaim', { recursive: true });
        assert.equal(claimSessionOwner(dir), undefined);
        assert.equal(readFileSync(owner, 'utf8'), String(process.pid));
        rmSync(owner);
        const release = claimSessionOwner(dir);
        assert.ok(release);
        assert.throws(() => writeFileSync(owner, String(process.pid), { flag: 'wx' }), { code: 'EEXIST' });
        release();
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a window that keeps missing the lock waits for it, and a missing folder does not hold it up', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tasks-store-'));
    const lock = join(dir, 'store.v1');
    const rename = fs.renameSync;
    let misses = 0;
    // Another window wins the lock and lets go of it before this one looks, twenty times.
    fs.renameSync = (from, to) => {
        if (to === lock && misses < 20) {
            misses++;
            throw Object.assign(new Error('taken'), { code: 'ENOTEMPTY' });
        }
        rename(from, to);
    };
    syncBuiltinESMExports();
    try {
        assert.equal(withStoreLock(dir, () => readdirSync(lock).length), 1);
        assert.equal(misses, 20);
        const began = Date.now();
        assert.equal(withStoreLock(join(dir, 'missing'), () => 'ran'), 'ran');
        assert.ok(Date.now() - began < 1000);
        assert.deepEqual(readdirSync(dir), []);
    } finally {
        fs.renameSync = rename;
        syncBuiltinESMExports();
        rmSync(dir, { recursive: true, force: true });
    }
});

test('windows that write one session at the same time keep every change', { timeout: 30_000 }, async () => {
    const base = mkdtempSync(join(tmpdir(), 'tasks-store-'));
    const workers: ReturnType<typeof worker>[] = [];
    try {
        const storeModule = new URL('../../core/src/store.ts', import.meta.url).href;
        const store = new TaskStore(base, 'session');
        const count = 40;
        for (let n = 0; n < 4; n++) workers.push(worker(base, `
            const { TaskStore } = await import(${JSON.stringify(storeModule)});
            const store = new TaskStore(process.argv[1], 'session');
            console.log('ready');
            await new Promise(r => setTimeout(r, 300));
            const at = new Date().toISOString();
            for (let i = 0; i < ${count}; i++) {
                const id = 't-' + ((${n} + 1) * 65536 + i).toString(16).padStart(6, '0');
                store.reload();
                store.add({ id, server: 'jobs', tool: 'slow', args: {}, taskId: id, status: 'working', outcome: 'open', createdAt: at, lastUpdatedAt: at, startedAt: at, ttlMs: null, seenKeys: [], answeredKeys: [] });
                store.reload();
                store.update(id, t => { t.announce = 'finished'; });
                store.reload();
                store.update(id, t => { t.announce = undefined; t.announced = 'finished'; });
            }
        `));
        await Promise.all(workers.map(w => w.exit));
        store.reload();
        assert.equal(store.all().length, 4 * count);
        assert.equal(store.all().filter(t => t.announced === 'finished' && !t.announce).length, 4 * count);
        assert.deepEqual(readdirSync(store.dir), ['tasks.json']);
    } finally {
        for (const w of workers) w.child.kill('SIGKILL');
        await Promise.allSettled(workers.map(w => w.exit));
        rmSync(base, { recursive: true, force: true });
    }
});
