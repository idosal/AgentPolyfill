import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('setup pins static secret uploads to the saved deployment and clears credentials when switching', (t) => {
    const root = mkdtempSync(join(tmpdir(), 'muse-setup-test-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const bin = join(root, 'node_modules', '.bin');
    const setup = join(root, 'scripts', 'setup.mjs');
    const preload = join(root, 'fetch.mjs');
    const stateFile = join(root, 'state.json');
    const callsFile = join(root, 'secrets.jsonl');
    const oldUrl = 'https://mcp-events-muse.old-account.workers.dev';
    const newUrl = 'https://mcp-events-muse.new-account.workers.dev';
    mkdirSync(bin, { recursive: true });
    mkdirSync(join(root, 'scripts'));
    copyFileSync(new URL('../scripts/setup.mjs', import.meta.url), setup);
    writeFileSync(join(bin, 'pbcopy'), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
    writeFileSync(stateFile, JSON.stringify({
        url: oldUrl,
        readerKey: 'r'.repeat(64),
        adminKey: 'a'.repeat(64),
        servers: { old: { url: 'https://old-upstream.example/mcp', bearer: 'old-fixture-token' } }
    }));
    writeFileSync(join(bin, 'wrangler'), `#!/usr/bin/env node
const { appendFileSync, readFileSync } = require('node:fs');
const args = process.argv.slice(2);
if (args[0] === 'deploy') {
    console.log(process.env.MUSE_TEST_NEW_URL);
} else if (args[0] === 'deployments') {
    console.log(JSON.stringify({ versions: [{ version_id: process.env.MUSE_TEST_WRANGLER_VERSION }] }));
} else if (args[0] === 'secret') {
    appendFileSync(process.env.MUSE_TEST_SECRETS, JSON.stringify({ args, value: readFileSync(0, 'utf8').trim() }) + '\\n');
}`, { mode: 0o700 });
    writeFileSync(preload, `
import { readFileSync } from 'node:fs';
globalThis.fetch = async (url, options) => {
    const target = new URL(url);
    const state = JSON.parse(readFileSync(process.env.MUSE_EVENTS_WORKER_FILE, 'utf8'));
    if (target.origin !== state.url) throw Error('Unexpected Worker URL');
    const auth = new Headers(options.headers).get('authorization');
    if (target.pathname === '/healthz') return Response.json({ ok: true, off: false });
    if (target.pathname === '/admin/servers' && auth === 'Bearer ' + state.adminKey) {
        return Response.json({}, { headers: { 'x-muse-worker-version': 'live-version' } });
    }
    if (target.pathname === '/admin/traces' && auth === 'Bearer ' + state.adminKey) {
        return Response.json({ traces: [{ id: 1, hop: 'wake_offer', status: 'created' }] });
    }
    if (target.pathname === '/mcp' && auth === 'Bearer ' + state.readerKey) {
        return Response.json({ result: { tools: Array(8).fill({}) } });
    }
    return new Response(null, { status: 401 });
};
`);
    const run = (version: string, args: string[]) => spawnSync(process.execPath, ['--import', preload, setup, ...args], {
        encoding: 'utf8',
        env: {
            ...process.env,
            PATH: bin + ':' + process.env.PATH,
            MUSE_EVENTS_WORKER_FILE: stateFile,
            MUSE_TEST_NEW_URL: newUrl,
            MUSE_TEST_WRANGLER_VERSION: version,
            MUSE_TEST_SECRETS: callsFile,
            UPSTREAM_BEARER: 'new-fixture-token'
        },
        timeout: 10_000
    });

    const add = ['add-server', 'new', 'https://new-upstream.example/mcp'];
    const mismatch = run('unrelated-version', add);
    assert.equal(mismatch.status, 1, mismatch.stderr);
    assert.match(mismatch.stderr, /different deployment/);
    assert.equal(existsSync(callsFile), false);

    const deployed = run('live-version', []);
    assert.equal(deployed.status, 0, deployed.stderr);
    const saved = JSON.parse(readFileSync(stateFile, 'utf8'));
    assert.equal(saved.url, newUrl);
    assert.deepEqual(saved.servers, {});

    const traces = run('live-version', ['traces']);
    assert.equal(traces.status, 0, traces.stderr);
    assert.deepEqual(JSON.parse(traces.stdout), { traces: [{ id: 1, hop: 'wake_offer', status: 'created' }] });
    assert.ok(!traces.stdout.includes(saved.adminKey));

    const added = run('live-version', add);
    assert.equal(added.status, 0, added.stderr);
    const calls = readFileSync(callsFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    const upload = calls.find(({ args }) => args[2] === 'UPSTREAM_SERVERS');
    assert.deepEqual(upload?.args, ['secret', 'put', 'UPSTREAM_SERVERS', '--name', 'mcp-events-muse']);
    assert.deepEqual(JSON.parse(upload?.value), {
        new: { url: 'https://new-upstream.example/mcp', bearer: 'new-fixture-token' }
    });
});

test('setup help and prompt --interval support custom poll intervals and reject invalid values', () => {
    const setup = new URL('../scripts/setup.mjs', import.meta.url).pathname;
    const help = spawnSync(process.execPath, [setup, 'help'], { encoding: 'utf8', timeout: 5_000 });
    assert.equal(help.status, 0, help.stderr);
    assert.match(help.stdout, /npm run setup -- prompt \[--interval S\]/);
    assert.match(help.stdout, /wake-on \| wake-off/);

    const prompt = spawnSync(process.execPath, [setup, 'prompt', 'https://example-muse.workers.dev'], {
        encoding: 'utf8',
        timeout: 5_000
    });
    assert.equal(prompt.status, 0, prompt.stderr);
    assert.match(prompt.stdout, /poll_interval_secs 30/);
    assert.match(prompt.stdout, /script_timeout_secs 25/);
    assert.match(prompt.stdout, /--max-time 22/);
    assert.match(prompt.stdout, /https:\/\/example-muse\.workers\.dev\/mcp/);
    assert.match(prompt.stdout, /https:\/\/example-muse\.workers\.dev\/wake/);

    const custom = spawnSync(process.execPath, [setup, 'prompt', '--interval', '15', 'https://example-muse.workers.dev'], {
        encoding: 'utf8',
        timeout: 5_000
    });
    assert.equal(custom.status, 0, custom.stderr);
    assert.match(custom.stdout, /poll_interval_secs 15/);

    const bad = spawnSync(process.execPath, [setup, 'prompt', '--interval', '2', 'https://example-muse.workers.dev'], {
        encoding: 'utf8',
        timeout: 5_000
    });
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /between 5 and 3600/);
});
