import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
// @ts-expect-error Shared fixture also runs directly in Node.
import { plugin } from './bundle-fixture.mjs';
import { ROOT, world } from './harness.ts';
import { localLock } from '../src/bundle-lock.ts';
import { choiceCommand } from '../src/choice-command.ts';
import { ownerKey } from '../src/choice.ts';
import { inventory } from '../src/bundle.ts';

test('the settings command uses Copilot’s installed copies, including same-named and disabled installs', () => {
    const w = world(), alpha = plugin(w.dir, 'alpha', { folder: "someone's copy" });
    const beta = { ...plugin(w.dir, 'beta'), marketplace: '', directSourceId: 'abcd', enabled: false };
    const twin = { ...plugin(join(w.dir, 'second'), 'alpha'), marketplace: 'second' };
    const bare = plugin(w.dir, 'bare', { bundle: false });
    const script = realpathSync(join(alpha.rootPath, "someone's copy", 'choice.mjs'));
    const dist = join(ROOT, 'dist', 'choice.mjs');
    const rows = join(w.dir, 'inventory.json');
    const env = { ...w.env('unused'), NODE_OPTIONS: '--require=' + JSON.stringify(join(ROOT, 'test/fake-sdk/installed.cjs')), TEST_ROWS: rows };
    const run = (file: string, ...args: string[]) => spawnSync(process.execPath, [file, ...args], { cwd: w.cwd, env, encoding: 'utf8' });
    const fail = (args: string[], why: RegExp, file = dist) => {
        const r = run(file, ...args);
        assert.notEqual(r.status, 0);
        assert.equal(r.stdout, '');
        assert.match(r.stderr, why);
        assert.equal(r.stderr.trim().split('\n').length, 1, r.stderr);
        return r.stderr;
    };
    const state = (owner: string, origin: string) => join(w.copilotHome, 'events-choices', ownerKey(owner, origin));
    writeFileSync(rows, JSON.stringify([alpha, beta, bare, twin]));
    for (const args of [[], ['alpha'], ['alpha', 'maybe'], ['alpha', 'marketplace:local', 'on', 'extra']]) fail(args, /on.*off.*reset/i);
    for (const args of [['on'], ['bare', 'on'], ['alpha', 'marketplace:missing', 'on'], ['missing', 'on'], ['alpha', 'on']]) {
        const message = fail(args, /run/i);
        for (const origin of ['marketplace:local', 'marketplace:second']) assert.ok(message.includes(origin));
        assert.ok(!message.includes('bare'));
    }
    assert.equal(existsSync(join(w.copilotHome, 'events-choices')), false);
    const changed = run(script, 'alpha', 'off');
    assert.equal(changed.status, 0);
    assert.equal(changed.stdout.trim(), 'Events for alpha is off. Restart each open Copilot session.');
    assert.equal(changed.stderr, '');
    assert.equal(existsSync(state('alpha', 'marketplace:second')), false);
    const command = choiceCommand(join(alpha.rootPath, "someone's copy"), 'alpha', 'marketplace:local', 'off');
    if (process.platform !== 'win32') {
        const shell = spawnSync('sh', ['-c', command], { cwd: w.cwd, env, encoding: 'utf8' });
        assert.equal(shell.status, 0, shell.stderr);
    }
    assert.equal(readFileSync(state('alpha', 'marketplace:local'), 'utf8'), 'off');
    assert.equal(inventory([alpha], w.copilotHome)[0]!.permitted, false);
    assert.equal(run(dist, 'beta', 'on').status, 0);
    assert.equal(readFileSync(state('beta', 'direct:abcd'), 'utf8'), 'on');
    assert.equal(run(dist, 'alpha', 'marketplace:local', 'reset').status, 0);
    assert.equal(existsSync(state('alpha', 'marketplace:local')), false);
    assert.equal(inventory([alpha], w.copilotHome)[0]!.permitted, true);
    const unlock = localLock(w.copilotHome, 'owner choices', ownerKey('alpha', 'marketplace:local'));
    assert.ok(unlock);
    try { fail(['alpha', 'marketplace:local', 'on'], /Close the open Events question, then run/); }
    finally { unlock(); }
    rmSync(join(w.copilotHome, 'events-choices'), { recursive: true });
    writeFileSync(join(w.copilotHome, 'events-choices'), 'not a directory');
    fail(['off'], /Could not save the answer.*run/, script);
    rmSync(join(w.copilotHome, 'events-choices'));
    const unsupported = spawnSync(process.execPath, [script, 'off'], { env: { ...env, TEST_NO_SQLITE: '1' }, encoding: 'utf8' });
    assert.equal(unsupported.status, 1);
    assert.match(unsupported.stderr.trim(), /^Use Node 22.13 or newer with SQLite, then run [^\n]+$/);
    writeFileSync(rows, JSON.stringify([bare]));
    fail(['off'], /install/i, script);
    writeFileSync(rows, JSON.stringify([alpha]));
    rmSync(join(alpha.rootPath, 'extensions/alpha-events/events.json'));
    fail(['alpha', 'marketplace:local', 'on'], /install/i, script);
    rmSync(rows);
    fail(['alpha', 'on'], /Copilot.*run/i);
});

test('an unreadable mount registry gets its own one-line settings error', () => {
    const w = world(), alpha = plugin(w.dir, 'alpha');
    const script = realpathSync(join(alpha.rootPath, 'nested/arbitrary copy', 'choice.mjs'));
    const rows = join(w.dir, 'installed.json');
    writeFileSync(rows, JSON.stringify([alpha]));
    writeFileSync(join(w.copilotHome, 'events-mounts'), 'unusable');
    const env = w.env('unused', { NODE_OPTIONS: '--require=' + JSON.stringify(join(ROOT, 'test/fake-sdk/installed.cjs')), TEST_ROWS: rows });
    const result = spawnSync(process.execPath, [script, 'off'], { cwd: w.cwd, env, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, 'Could not read Events mounts. Check permissions on events-mounts in your Copilot home, then run ' + choiceCommand(dirname(script), 'off') + '\n');
});

test('Windows resolves the first native executable or npm shim on PATH without a shell', async () => {
    const { copilotCommand } = await import('../src/copilot-command.ts');
    const w = world();
    const prefix = join(w.dir, 'npm & tools');
    const native = join(w.dir, 'native');
    const local = join(w.dir, 'project', 'node_modules');
    mkdirSync(native);
    writeFileSync(join(native, 'copilot.exe'), '');
    for (const [bin, modules] of [[prefix, join(prefix, 'node_modules')], [join(local, '.bin'), local]] as const) {
        const pkg = join(modules, '@github', 'copilot');
        mkdirSync(bin, { recursive: true });
        mkdirSync(pkg, { recursive: true });
        writeFileSync(join(bin, 'copilot.cmd'), '@exit /b 1');
        writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: '@github/copilot', bin: { copilot: 'npm-loader.js' } }));
        const loader = join(pkg, 'npm-loader.js');
        writeFileSync(loader, '');
        assert.deepEqual(copilotCommand('win32', bin + ';' + native), [process.execPath, loader]);
        assert.deepEqual(copilotCommand('win32', native + ';' + bin), [join(native, 'copilot.exe')]);
    }
});
