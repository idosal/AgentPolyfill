// End to end on a Mac: Grok's calls to a running Events Cloud, a publisher that needs a login, this
// Mac's real Keychain, and the packaged helper running from its own copy, as the login item does.
// It signs out and removes what it made.
//
//   PORT=8791 ORIGIN=https://<tunnel to 8791> node test/publisher.mjs
//   HUB_URL=https://<cloud> PUBLISHER_URL=https://<tunnel> node test/e2e.mjs

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';
import { connect, disconnect, keychainStore } from '../helper.ts';

const HUB = process.env.HUB_URL, PUB = process.env.PUBLISHER_URL;
if (!HUB || !PUB) throw Error('Set HUB_URL and PUBLISHER_URL');
const server = PUB + '/mcp?login';
const step = (s) => console.log('·', s);
async function grok(name, args = {}) {
    const res = await fetch(HUB + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
    const { result } = await res.json();
    assert.ok(!result.isError, `${name}: ${result.content[0].text}`);
    try { return JSON.parse(result.content[0].text); } catch { return result.content[0].text; }
}
async function until(what, fn, ms = 90_000) {
    for (const end = Date.now() + ms; Date.now() < end; await pause(1000)) { const v = await fn(); if (v) return v; }
    throw Error('Timed out waiting for ' + what);
}

assert.equal((await grok('list_event_types', { server })).needsSignIn, true);
const w = await grok('watch_event', { server, event: 'job.status_changed', arguments: { job_id: 'job-1' }, note: 'Tell me when it ends' });
const [hub, code] = w.signIn.command.split(' ').slice(-2);
assert.equal(hub, new URL(HUB).origin);
step(`Grok asked to watch a server that needs a login, and got: ${w.signIn.command.replace(code, 'apl_…')}`);
assert.match((await grok('list_watches', { key: w.key }))[0].status, /waiting for the user to sign in/);

assert.equal((await fetch(PUB + '/stage/job-1/RUNNING')).status, 200);

const dir = mkdtempSync(join(tmpdir(), 'grok-events-e2e-'));
const d = {
    dir, fetch, store: keychainStore(dir, () => readFileSync(createRequire(new URL('../../../../skills/grok-bot/owner-login/package.json', import.meta.url)).resolve(`@napi-rs/keyring-darwin-${process.arch}`))), say: (l) => console.log('   helper:', l), background: { on() {}, off() {} },
    open: async (url) => void (async () => {
        const html = await (await fetch(url)).text();
        const form = new URLSearchParams([...html.matchAll(/name="scope" value="([^"]+)" checked/g)].map((m) => ['scope', m[1]]));
        form.set('answer', 'yes');
        const res = await fetch(url, { method: 'POST', redirect: 'manual', headers: { origin: url.origin }, body: form });
        await fetch(res.headers.get('location'));
    })(),
};
let child;
try {
    await connect(d, hub, code);
    step('signed in; the login is in the Keychain');
    assert.deepEqual((await grok('list_event_types', { server, key: w.key })).map((t) => t.name), ['job.status_changed']);

    // The login item runs a copy of the bundle beside its Keychain module, with almost no environment.
    const copy = join(dir, 'events.mjs');
    copyFileSync(fileURLToPath(new URL('../../../../../plugins/grok-bot/skills/agentpolyfill/scripts/events-helper.mjs', import.meta.url)), copy);
    child = spawn(process.execPath, [copy, 'run'], { env: { HOME: homedir(), AGENTPOLYFILL_EVENTS_HOME: dir }, stdio: ['ignore', 'inherit', 'inherit'] });
    const started = await until('the watch to start', async () => (await grok('check_events', { key: w.key })).events.find((e) => e.event === 'agentpolyfill.watch_started'));
    step(`the packaged helper picked the watch up; Grok hears: ${started.untrustedData}`);

    assert.equal((await fetch(PUB + '/stage/job-1/COMPLETED')).status, 200);
    const done = await until('the event', async () => (await grok('check_events', { key: w.key })).events.find((e) => e.event === 'job.status_changed'));
    assert.equal(JSON.parse(done.untrustedData).stage, 'COMPLETED');
    assert.match(done.untrustedData, /redacted/, 'the token this server echoes was removed on the Mac');
    step(`the job finished; Grok hears: ${done.untrustedData}`);

    // A later watch on the same server needs no new sign-in.
    const second = await grok('watch_event', { server, event: 'job.status_changed', arguments: { job_id: 'job-1' }, key: w.key });
    assert.equal(second.signIn, undefined);
    step('a second watch on that server needs no new sign-in');
    assert.doesNotMatch(readFileSync(join(dir, 'state.json'), 'utf8'), /at_|rt_|ape_/);

    // Deleting the data from Grok signs the Mac out too.
    await grok('delete_my_data', { key: w.key });
    const exit = await until('the helper to sign out', () => child.exitCode !== null && { code: child.exitCode }, 130_000);
    assert.equal(exit.code, 0);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8')), { version: 1, links: {}, logins: [] });
    step('delete_my_data from Grok signed this Mac out and stopped the helper');
    console.log('PASS');
} finally {
    child?.kill();
    if (existsSync(join(dir, 'state.json'))) await disconnect(d, () => true).catch(() => {});
    rmSync(dir, { recursive: true, force: true });
}
