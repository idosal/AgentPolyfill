import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { once } from 'node:events';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { privateTickets } from './test-support/private-tickets.mjs';
import {
    accountProfile,
    approvedSources,
    registry
} from '../../polyfills/skills/grok-bot/owner-login/event-grants.mjs';
import { keychain } from '../../polyfills/skills/grok-bot/owner-login/session.mjs';
import { destination } from '../../polyfills/events/grok-bot/src/routine.mjs';
import { Helper, waitFor } from '../../polyfills/events/codex/test/harness.ts';
import { sessionDir } from '../../polyfills/events/core/src/store.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const kit = process.env.AP_TEST_KIT || root;
const { runEventsLogin } = await import(
    pathToFileURL(resolve(kit, 'polyfills/skills/grok-bot/owner-login/events.mjs')).href
);
const cli = resolve(kit, 'polyfills/events/grok-bot/dist/watch.mjs');
const bundle = resolve(kit, 'polyfills/events/muse/plugin/dist');
const name = 'private-tickets';
const owner = (...args) => runEventsLogin(args);

async function verify() {
    const home = process.env.AP_TEST_PROFILE,
        muse = process.env.MUSE_PLUGIN_DATA_DIR,
        grok = process.env.GROK_EVENTS_HOME;
    const file = join(grok, 'routine.json');
    const url = 'https://api2.cursor.sh/automations/webhook/' + randomUUID();
    const config = {
        servers: {},
        watches: [{ server: name, event: 'ticket.created' }],
        minGapSeconds: 1,
        batchMs: 50,
        payload: 'summary'
    };
    const settings = join(home, '.config', 'muse');
    mkdirSync(settings, { recursive: true });
    writeFileSync(
        join(settings, 'settings.json'),
        JSON.stringify({
            schema_version: 1,
            runtime_capabilities: {
                'plugin:mcp-event-monitor:mcp_server:mcp-events': { enabled: true },
                'plugin:mcp-event-monitor:mcp_server:events': { enabled: true },
                'plugin:mcp-event-monitor:hook:user-prompt-submit': { enabled: true }
            },
            mcpServers: {}
        })
    );
    mkdirSync(muse, { mode: 0o700, recursive: true });
    mkdirSync(grok, { mode: 0o700 });
    writeFileSync(file, JSON.stringify({ url, key: randomUUID() }), { mode: 0o600 });
    writeFileSync(join(grok, 'config.json'), JSON.stringify(config), { mode: 0o600 });
    const f = await privateTickets({
        cert: readFileSync(join(home, 'ca.pem')),
        key: readFileSync(join(home, 'tls.key'))
    });
    const connect = async () => {
        const lines = [];
        const log = console.log;
        console.log = (...args) => { lines.push(args.join(' ')); log(...args); };
        try {
            await runEventsLogin(['connect', name, f.resource], async url => {
                const disclosure = lines.join('\n');
                for (const value of ['AgentPolyfill Events', url.searchParams.get('client_id'), f.resource,
                    url.origin, 'events.read', 'Keychain', 'No destinations are enabled'])
                    assert.ok(disclosure.includes(value), 'Missing pre-login detail: ' + value);
                assert.doesNotMatch(disclosure,/events\.write/);
                await f.open(url);
            });
        } finally { console.log = log; }
    };
    const receipts = f.receipts;
    // Only the exact randomly generated test routine is mapped to the local HTTPS receiver.
    // Everything else in the packaged CLI, including its destination validation, runs normally.
    const shim = join(home, 'routine-test-transport.mjs');
    writeFileSync(
        shim,
        `const send=globalThis.fetch;globalThis.fetch=(u,i)=> {
        if(String(u)===${JSON.stringify(url)}) return send(${JSON.stringify(new URL('/routine', f.resource).href)},i);
        if(new URL(u).origin!==${JSON.stringify(new URL(f.resource).origin)}) throw Error('Unexpected test destination.');
        return send(u,i);
    }`
    );
    const start = async () => {
        const polls = f.counts.polls;
        const child = spawn(process.execPath, ['--import', shim, cli, 'follow'], {
            env: process.env,
            stdio: ['ignore', 'ignore', 'pipe']
        });
        const closed = once(child, 'close');
        let log = '';
        child.stderr.on('data', (chunk) => (log = (log + chunk).slice(-4000)));
        const stop = async () => {
            if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
            await closed;
        };
        try {
            await waitFor(
                () => {
                    if (child.exitCode !== null) throw Error('Watcher exited: ' + log);
                    return f.counts.polls > polls;
                },
                18000,
                'packaged Grok watcher'
            );
        } catch (e) {
            await stop();
            throw e;
        }
        return stop;
    };
    const env = {
        ...process.env,
        MUSE_SESSION_ID: (() => {
            const hex = Date.now().toString(16).padStart(12, '0');
            return hex.slice(0, 8) + '-' + hex.slice(8) + '-7' + randomUUID().slice(15);
        })(),
        MUSE_PLUGIN_ID: 'mcp-event-monitor',
        MCP_EVENTS_MUSE_BIN: resolve(root, 'polyfills/events/muse/test/fake-muse.mjs'),
        MCP_EVENTS_DEV: '1'
    };
    const startMuse = async (entry = 'inbox.mjs') => {
        const h = new Helper(env, join(bundle, entry));
        await h.initialize();
        return h;
    };
    const hook = (prompt) => {
        const out = spawnSync(process.execPath, [join(bundle, 'user-prompt-submit.mjs')], {
            input: JSON.stringify({ session_id: env.MUSE_SESSION_ID, prompt }),
            env,
            encoding: 'utf8',
            timeout: 10000
        });
        assert.equal(out.status, 0);
        return out.stdout;
    };
    const stoppingTurn = (session = env.MUSE_SESSION_ID, hook = { hook_event_name: 'Stop' }) => {
        const out = spawnSync(process.execPath, [join(bundle, hook.hook_event_name === 'PostToolUse' ? 'monitor-question.mjs' : 'monitor-stop.mjs')], {
            input: JSON.stringify({...hook, session_id: session}), env, encoding: 'utf8', timeout: 5000
        });
        assert.equal(out.status, 0);
        return out.stdout;
    };
    const call = async (h, tool, args = {}) => {
        const r = await h.request('tools/call', { name: tool, arguments: args, _meta: { callId: randomUUID() } });
        return r.result.content.map((c) => c.text).join('');
    };
    // Exercise Muse's installed-hook command when a real host binary is supplied.
    const realMuse = process.env.AP_TEST_MUSE_BIN;
    function nativeMuse(args) {
        const cmd = spawnSync(realMuse, args, {
            cwd: home,
            encoding: 'utf8',
            timeout: 25000,
            env: {
                HOME: home,
                PATH: resolve(realMuse, '..') + ':' + process.env.PATH,
                TMPDIR: process.env.TMPDIR,
                XDG_CONFIG_HOME: join(home, '.config'),
                XDG_DATA_HOME: join(home, '.local/share'),
                XDG_CACHE_HOME: join(home, '.cache')
            }
        });
        assert.equal(cmd.status, 0, cmd.stderr + cmd.stdout);
        return cmd.stdout;
    }
    if (realMuse) {
        nativeMuse(['plugins', 'install', resolve(kit, 'polyfills/events/muse/plugin'), '--scope', 'user', '--json']);
        nativeMuse(['plugins', 'approve', 'mcp-event-monitor', '--json']);
    }
    const localRecords = () => {
        try {
            return readFileSync(join(sessionDir(muse, env.MUSE_SESSION_ID), 'events.jsonl'), 'utf8');
        } catch {
            return '';
        }
    };
    let bridge,
        h,
        monitor,
        peer,
        connected = false;
    try {
        const target = destination({ GROK_ROUTINE_FILE: file }).identity;
        let deniedStore;
        await assert.rejects(runEventsLogin(['connect', name, f.resource], async url => {
            deniedStore = keychain(accountProfile(registry().accounts[name]));
            const callback = new URL(url.searchParams.get('redirect_uri'));
            callback.searchParams.set('state', url.searchParams.get('state'));
            callback.searchParams.set('error', 'access_denied');
            assert.equal((await fetch(callback)).status, 200);
        }), /authorization was declined/);
        assert.equal(await deniedStore.read(), undefined);
        assert.equal(registry().accounts[name], undefined);
        assert.equal(approvedSources('grok', grok, target).size, 0);
        await assert.rejects(owner('allow', name, 'grok'), /Connect this publisher account first/);
        assert.equal(f.counts.tokenRequests, 0);
        assert.equal(f.counts.polls, 0);
        assert.deepEqual(receipts, []);
        console.log('Publisher declined sign-in. No token request, saved login, destination grant, poll or routine delivery.');
        await connect();
        connected = true;
        assert.equal(approvedSources('muse', muse, 'muse').size, 0);
        assert.equal(approvedSources('grok', grok, target).size, 0);
        await owner('allow', name, 'grok');
        await owner('allow', name, 'muse');
        assert.match(hook('Tell me when my next private ticket arrives.'), /prepare_watch/);
        assert.doesNotMatch(hook('Explain how tickets work.'), /prepare_watch/);
        assert.equal(f.counts.polls, 0);
        const firstGrant = approvedSources('grok', grok, target).get(name);
        const firstStore = keychain(accountProfile(registry().accounts[name]));
        assert.throws(() => approvedSources('grok', grok, 'another-routine').get(name).check(), /disabled/);
        await assert.rejects(firstGrant.fetch(f.resource + '/different', {}), /another resource/);
        const status = spawnSync(process.execPath, [cli, 'status'], { encoding: 'utf8', env: process.env });
        assert.equal(status.status, 0, status.stderr);
        assert.equal(JSON.parse(status.stdout).watches[0].server, name);
        bridge = await start();
        h = await startMuse();
        const args = { server: name, event: 'ticket.created' };
        const inventory = await h.request('tools/list', {});
        const recurring = inventory.result.tools.find(t => t.name === 'watch_event');
        assert.match(recurring.description, /next time the person sends a message/);
        assert.doesNotMatch(recurring.description, /even when idle/);
        const first = await call(h, 'watch_event', args);
        const phrase = /exactly: (watch \S+ \S+ \d{4})$/m.exec(first)?.[1];
        assert.ok(phrase, first);
        console.log('Muse recurring watch asked for: ' + phrase);
        assert.match(hook(phrase), /approved/);
        assert.match(await call(h, 'watch_event', args), /w-[a-f0-9]+/);
        await waitFor(() => f.counts.polls >= 2);
        monitor = await startMuse('server.mjs');
        const waitArgs = { source: name, event: 'ticket.created', seconds: 20 };
        const waitRequest = await call(monitor, 'wait_for_event', waitArgs);
        const waitPhrase = /exactly: (wait \S+ \S+ \d{4})/.exec(waitRequest)?.[1];
        assert.ok(waitPhrase, waitRequest);
        assert.match(hook(waitPhrase), /wait_for_event/);
        const initial = f.counts.initialPolls;
        const waitResult = call(monitor, 'wait_for_event', waitArgs);
        await waitFor(() => f.counts.initialPolls > initial);
        f.emit('TEST-101');
        assert.match(await waitResult, /TEST-101/);
        await waitFor(
            () => receipts[0]?.events[0]?.ticketId === 'TEST-101' && localRecords().includes('TEST-101'),
            18000,
            'both hosts to collect TEST-101'
        );
        if (realMuse) {
            const fixture = join(home, 'prompt.json');
            writeFileSync(
                fixture,
                JSON.stringify({
                    event: 'UserPromptSubmit',
                    cwd: home,
                    stdin: {
                        hook_event_name: 'UserPromptSubmit',
                        session_id: env.MUSE_SESSION_ID,
                        cwd: home,
                        prompt: 'What arrived?',
                        permission_mode: 'default',
                        transcript_path: join(home, 'transcript.jsonl')
                    }
                })
            );
            const reply = nativeMuse([
                'plugins',
                'hook',
                'test',
                'mcp-event-monitor:user-prompt-submit',
                '--fixture',
                fixture,
                '--json'
            ]);
            assert.match(reply, /1 new event/, reply);
            console.log(
                'Muse installed-hook result: ' +
                    JSON.parse(reply).decision.additional_contexts.join(' ').split('\n').at(-1)
            );
            console.log('Installed Muse hook handed off ticket 101 through the real Muse CLI.');
        } else assert.match(hook('What arrived?'), /1 new event/);
        console.log('Ticket 101 reached the routine transport and the Muse next-prompt hook.');
        if (realMuse) {
            const workspace = join(home, 'empty-workspace');
            mkdirSync(workspace);
            f.emit('TEST-MUSE');
            await waitFor(() => localRecords().includes('TEST-MUSE') && receipts.length === 2);
            const reply = nativeMuse([
                'exec',
                '--provider',
                'echo',
                '--preset',
                'empty',
                '--trust-workspace',
                '--workspace',
                workspace,
                '--session-id',
                env.MUSE_SESSION_ID,
                '--json',
                'What arrived?'
            ]);
            assert.match(reply, /What arrived/);
            assert.doesNotMatch(hook('Was anything left?'), /1 new event/);
            console.log(
                'Muse exec processed a real prompt with the echo provider. Its private-ticket notice was consumed once.'
            );
        }
        await h.stop();
        h = undefined;
        await bridge();
        bridge = undefined;
        f.expire();
        const polls = f.counts.polls;
        bridge = await start();
        h = await startMuse();
        await call(h, 'list_watches');
        await waitFor(() => f.counts.polls >= polls + 2);
        f.setEventTypes(['ticket.created', 'ticket.updated']);
        assert.deepEqual(JSON.parse(await call(monitor, 'prepare_watch', { source: name })), {
            status: 'choose_event', source: name, events: ['ticket.created', 'ticket.updated']
        });
        f.setEventTypes([]);
        assert.equal(JSON.parse(await call(monitor, 'prepare_watch', { source: name })).status, 'no_pollable_events');
        f.setEventTypes(['ticket.created']);
        const prepared = JSON.parse(await call(monitor, 'prepare_watch', { source: name }));
        assert.equal(prepared.status, 'awaiting_monitor');
        assert.doesNotMatch(JSON.stringify(prepared), /monitor private-tickets ticket.created [0-9]{4}/);
        const baseline = f.counts.initialPolls;
        peer = new WebSocket(prepared.ws);
        const wake = new Promise((ok, fail) => {
            peer.onmessage = e => ok(e.data);
            peer.onerror = fail;
        });
        await new Promise((ok, fail) => { peer.onopen = ok; peer.addEventListener('error', fail, {once: true}); });
        const monitorRequest = await call(monitor, 'read_notice');
        const monitorPhrase = /exactly: (monitor \S+ \S+ \d{4})/.exec(monitorRequest)?.[1];
        assert.ok(monitorPhrase, monitorRequest);
        const readHook = { hook_event_name: 'PostToolUse', tool_name: 'mcp__plugin_mcp_event_monitor_events__read_notice' };
        assert.ok(JSON.parse(stoppingTurn(env.MUSE_SESSION_ID, readHook)).systemMessage.endsWith(monitorPhrase));
        if (realMuse) {
            const fixture = join(home, 'monitor-question.json');
            writeFileSync(fixture, JSON.stringify({ event: 'PostToolUse', cwd: home, stdin: {
                ...readHook, session_id: env.MUSE_SESSION_ID, cwd: home, tool_input: {}, tool_response: monitorRequest,
                tool_use_id: randomUUID(), permission_mode: 'default'
            } }));
            const parsed = JSON.parse(nativeMuse(['plugins', 'hook', 'test', 'mcp-event-monitor:show-watch-question', '--fixture', fixture, '--json']));
            assert.ok(parsed.decision.additional_contexts.some(line => line.includes('consent question')));
            assert.ok(JSON.stringify(parsed).includes(monitorPhrase), 'Muse parsed the exact watch question');
        }
        assert.equal(stoppingTurn(randomUUID(), readHook), '');
        assert.equal(stoppingTurn(env.MUSE_SESSION_ID, { ...readHook, tool_name: 'other' }), '');
        assert.equal(await call(monitor, 'wait_for_event', waitArgs), monitorRequest);
        assert.equal(f.counts.initialPolls, baseline);
        assert.match(hook(monitorPhrase), /automatically/);
        // From here to the publisher's initial poll, no further tool or user message is needed.
        await waitFor(() => f.counts.initialPolls > baseline);
        f.emit('TEST-102');
        assert.match(await wake, /read_notice/);
        assert.equal(peer.readyState, WebSocket.OPEN, 'The event and an empty close notice must not be coalesced');
        assert.equal(stoppingTurn(randomUUID()), '');
        const reminder = JSON.parse(stoppingTurn());
        assert.equal(reminder.decision, 'block');
        assert.match(reminder.reason, /read_notice/);
        const arrival = 'MCP Events: ticket.created arrived from private-tickets.';
        if (realMuse) {
            const fixture = join(home, 'unread-arrival.json');
            writeFileSync(fixture, JSON.stringify({ event: 'Stop', cwd: home, stdin: {
                hook_event_name: 'Stop', session_id: env.MUSE_SESSION_ID, cwd: home,
                stop_hook_active: true, last_assistant_message: '', permission_mode: 'default'
            } }));
            const parsed = JSON.parse(nativeMuse(['plugins', 'hook', 'test', 'mcp-event-monitor:unread-monitor-notice', '--fixture', fixture, '--json']));
            assert.equal(parsed.decision.should_block, false);
            assert.ok(JSON.stringify(parsed).includes(arrival), 'Muse accepted the one-shot terminal status message');
        } else assert.deepEqual(JSON.parse(stoppingTurn()), { systemMessage: arrival });
        assert.equal(stoppingTurn(), '', 'Both the model retry and the native arrival notice are one-shot');
        await waitFor(
            () => receipts.some((r) => r.events[0]?.ticketId === 'TEST-102') && localRecords().includes('TEST-102'),
            18000,
            'delivery after restart'
        );
        assert.equal(receipts.at(-1).events[0].ticketId, 'TEST-102');
        assert.equal(f.counts.consents, 1);
        assert.equal(f.counts.refreshes, 1);
        await owner('disable', name, 'muse');
        assert.doesNotMatch(await call(h, 'list_event_types'), /ticket\.created/);
        assert.doesNotMatch(await call(monitor, 'read_notice'), /TEST-102/);
        assert.doesNotMatch(hook('Any updates?'), /1 new event/);
        assert.doesNotMatch(await call(h, 'recent_events'), /TEST-10[12]/);
        f.emit('TEST-103');
        await waitFor(() => receipts.at(-1)?.events[0]?.ticketId === 'TEST-103');
        assert.equal(localRecords().includes('TEST-103'), false);
        console.log(
            'Restart reused one login. Disabling Muse withheld its queued notice while Grok received ticket 103.'
        );
        f.revoke();
        const req = {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ id: 1, method: 'events/list' })
        };
        await assert.rejects(firstGrant.fetch(f.resource, req), /HTTP 400/);
        await owner('disconnect', name);
        connected = false;
        assert.equal(await firstStore.read(), undefined);
        await connect();
        connected = true;
        await owner('allow', name, 'grok');
        assert.throws(firstGrant.check, /disabled/);
        assert.notEqual(approvedSources('grok', grok, target).get(name).id, firstGrant.id);
        console.log('Issuer revocation failed closed. Reconnecting the alias left the original watch unauthorized.');
        // Simulate cancelling setup while the browser is still open.
        const pending = 'cancelled-setup';
        let interruptedStore;
        await assert.rejects(
            runEventsLogin(['connect', pending, f.resource], async (url) => {
                const saved = registry().accounts[pending];
                assert.equal(saved.pending, true);
                interruptedStore = keychain(accountProfile(saved));
                await assert.rejects(owner('allow', pending, 'muse'), /Connect this publisher/);
                await owner('disconnect', pending);
                await f.open(url);
            }),
            /cancelled/
        );
        assert.equal(registry().accounts[pending], undefined);
        assert.equal(await interruptedStore.read(), undefined);
        assert.deepEqual(f.counts.revocations.slice(-2), [
            { hint: 'refresh_token', existed: true }, { hint: 'access_token', existed: true }
        ]);
        await owner('disconnect', name);
        connected = false;
        assert.deepEqual(f.counts.revocations.slice(-2), [
            { hint: 'refresh_token', existed: true }, { hint: 'access_token', existed: true }
        ]);
        console.log("Cancelled login stayed disabled after its browser callback. No credential was retained.");
        await connect();
        connected = true;
        await owner('allow', name, 'muse');
        const offlineGrant = approvedSources('muse', muse, 'muse').get(name);
        const offlineStore = keychain(accountProfile(registry().accounts[name]));
        f.disableRevocation();
        await owner('disconnect', name);
        connected = false;
        assert.equal(await offlineStore.read(), undefined);
        assert.equal(registry().accounts[name], undefined);
        assert.throws(offlineGrant.check, /disabled/);
        console.log('Provider unavailable: disconnect still removed the local credential and destination.');
    } finally {
        try {
            peer?.close();
            await monitor?.stop();
            await h?.stop();
            await bridge?.();
        } finally {
            try {
                if (connected) await owner('disconnect', name);
            } finally {
                await f.stop();
            }
        }
    }
}

if (process.argv.includes('--run-private-fixture')) await verify();
else
    test(
        'one publisher login for isolated Grok and Muse recurring watches',
        { skip: process.platform !== 'darwin' },
        () => {
            const dir = mkdtempSync(join(tmpdir(), 'ap-protected-tickets-'));
            try {
                const crt = join(dir, 'ca.pem'),
                    key = join(dir, 'tls.key');
                const result = spawnSync(
                    'openssl',
                    [
                        'req',
                        '-x509',
                        '-newkey',
                        'rsa:2048',
                        '-nodes',
                        '-keyout',
                        key,
                        '-out',
                        crt,
                        '-days',
                        '1',
                        '-subj',
                        '/CN=127.0.0.1',
                        '-addext',
                        'subjectAltName=IP:127.0.0.1'
                    ],
                    { encoding: 'utf8' }
                );
                assert.equal(result.status, 0, result.stderr);
                // Keep the macOS login Keychain available. Only the JS application's support files use the disposable home.
                const preload = join(dir, 'disposable-home.mjs');
                writeFileSync(
                    preload,
                    "import os from 'node:os'; import {syncBuiltinESMExports} from 'node:module'; os.homedir=()=>process.env.AP_TEST_PROFILE; syncBuiltinESMExports();"
                );
                const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--run-private-fixture'], {
                    env: {
                        PATH: process.env.PATH,
                        HOME: homedir(),
                        AP_TEST_PROFILE: dir,
                        XDG_CONFIG_HOME: join(dir, '.config'),
                        TMPDIR: tmpdir(),
                        NODE_EXTRA_CA_CERTS: crt,
                        NODE_OPTIONS: '--import=' + JSON.stringify(preload),
                        CFFIXED_USER_HOME: homedir(),
                        SECURITYSESSIONID: process.env.SECURITYSESSIONID,
                        AP_TEST_MUSE_BIN: process.env.AP_TEST_MUSE_BIN,
                        AP_TEST_KIT: process.env.AP_TEST_KIT,
                        MUSE_PLUGIN_DATA_DIR: join(dir, '.local/share/muse/plugins/data/mcp-event-monitor'),
                        GROK_EVENTS_HOME: join(dir, 'grok')
                    },
                    encoding: 'utf8',
                    stdio: process.env.AP_TEST_LIVE_OUTPUT ? ['ignore', 'inherit', 'inherit'] : 'pipe',
                    timeout: 150000
                });
                assert.equal(child.status, 0, (child.stdout ?? '') + (child.stderr ?? '') + String(child.error ?? ''));
                if (child.stdout) process.stdout.write(child.stdout);
            } finally {
                rmSync(dir, { recursive: true, force: true });
            }
        }
    );
