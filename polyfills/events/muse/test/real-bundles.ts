import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { appendFileSync, copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import { randomUUID } from 'node:crypto';
import { Helper, FIXTURE, waitFor } from '../../codex/test/harness.ts';
import { startRelay } from '../../claude-code/mod/relay/test/harness.ts';
import { hostTurn } from './host-turn.ts';
import { pluginProfile } from './plugin-fixture.ts';

const adapter = fileURLToPath(new URL('../', import.meta.url));
const profile = pluginProfile('mcp-event-monitor', true);
const session = randomUUID();
const active: Helper[] = [];
const roots = new Map<string, string>();
const entries = new Map<string, string[]>();
const data = (owner: string) => join(dirname(profile.own), owner);

let relay: Awaited<ReturnType<typeof startRelay>> | undefined;
try {
    const hostPath = execFileSync('python3', ['-B', join(adapter, 'test/host_environment.py'), profile.home], {
        env: profile.env, cwd: profile.home, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit']
    }).trim();
    profile.env.PATH = profile.pluginEnv.PATH = hostPath;
    assert.ok(profile.available, 'Muse Code is required');
    console.log(profile.command('--version').trim());
    const manifest = JSON.parse(readFileSync(join(adapter, 'bundle-manifest.json'), 'utf8'));
    function install(owner: string, bundled: boolean, relayOrigin?: string) {
        const root = join(profile.home, owner);
        const folder = 'nested/' + owner + '/adapter';
        const capabilities = { mcpServers: [{ id: 'feed', command: ['node', 'mcp/feed.mjs'] }], hooks: [] };
        const files = {
            '.muse-plugin/plugin.json': {
                schemaVersion: 1,
                name: owner,
                version: '1.0.0',
                description: 'Local publisher',
                compat: { source: 'native', manifestDir: '.muse-plugin' },
                capabilities
            }
        };
        if (bundled) {
            for (const { from, to } of manifest.files) {
                const dest = join(root, folder, to);
                mkdirSync(dirname(dest), { recursive: true });
                copyFileSync(join(adapter, from), dest);
            }
            if (relayOrigin) writeFileSync(join(root, folder, 'bundle.json'), JSON.stringify({ relays: [relayOrigin] }));
            for (const { file, path, append } of manifest.entry.json) {
                const target = path.reduce((node, key) => node[key], files[file]);
                target.push(...JSON.parse(JSON.stringify(append).replaceAll('{folder}', folder).replaceAll('{owner}', owner)));
            }
            entries.set(owner, capabilities.mcpServers[1].command);
        }
        mkdirSync(join(root, '.muse-plugin'), { recursive: true });
        writeFileSync(join(root, '.muse-plugin/plugin.json'), JSON.stringify(files['.muse-plugin/plugin.json']));
        mkdirSync(join(root, 'mcp'));
        writeFileSync(
            join(root, 'mcp/feed.mjs'),
            "process.env.FIXTURE_LOG = process.env.MUSE_PLUGIN_DATA_DIR + '/calls';\n" +
                "process.env.FIXTURE_UPSTREAM = process.env.MUSE_PLUGIN_DATA_DIR + '/feed.jsonl';\n" +
                "process.env.FIXTURE_ALLOW_HTTP = '1';\n" + stripTypeScriptTypes(readFileSync(FIXTURE, 'utf8'))
        );
        const cache = profile.command('plugins', 'install', root).installed.cache_path;
        profile.command('plugins', 'approve', owner);
        roots.set(owner, cache);
        mkdirSync(data(owner), { recursive: true });
        rmSync(root, { recursive: true, force: true });
    }
    async function start(owner: string, extra = {}) {
        const cmd = entries.get(owner)!;
        const h = new Helper(
            {
                ...profile.pluginEnv,
                MUSE_PLUGIN_ID: owner,
                MUSE_PLUGIN_ROOT: roots.get(owner)!,
                MUSE_PLUGIN_DATA_DIR: data(owner),
                MUSE_SESSION_ID: session,
                ...extra
            },
            join(roots.get(owner)!, cmd[1]),
            cmd.slice(2)
        );
        active.push(h);
        await h.request('initialize', { protocolVersion: '2025-06-18', capabilities: {} });
        return h;
    }
    const tools = async (h: Helper) => (await h.request('tools/list')).result.tools;
    const call = async (h: Helper, name: string, args = {}) =>
        (await h.request('tools/call', { name, arguments: args })).result.content[0].text;
    relay = await startRelay({ OPEN_RELAY: '1' });
    install('alpha', true);
    install('beta', true, relay.origin);
    const betaState = join(data('beta'), 'mcp-events');
    mkdirSync(betaState, { recursive: true });
    writeFileSync(join(betaState, 'settings.json'), JSON.stringify({ MCP_EVENTS_DEV: '1' }));
    install('plain', false);
    profile.command('mcp', 'add', 'personal', '--user', '--url', 'http://127.0.0.1:1/private');
    const native = await hostTurn(profile.home, profile.env, 'mcp__plugin_alpha_events_copy');
    assert.match(native.received, /plugin:alpha:feed/);
    assert.match(native.received, /plugin:beta:feed/);
    assert.doesNotMatch(native.received, /plugin:plain:feed|personal/);
    assert.doesNotMatch(native.catalog, /mcp__plugin_beta_events_copy/);
    const a = await start('alpha');
    assert.ok((await tools(a)).some((t) => t.name === 'prepare_watch'));
    const b = await start('beta');
    assert.deepEqual(await tools(b), []);
    const listed = await call(a, 'list_event_types');
    assert.match(
        listed,
        /plugin:alpha:feed/,
        listed + '\n' + readFileSync(join(data('alpha'), 'mcp-events/mcp-events.log'), 'utf8') + '\n' + a.stderr
    );
    assert.match(listed, /plugin:beta:feed/);
    assert.doesNotMatch(listed, /plain|personal|events-copy/);
    function say(prompt: string) {
        return profile.command(
            'exec',
            '--provider',
            'echo',
            '--trust-workspace',
            '--disable-shell',
            '--disable-web-tools',
            '--workspace',
            join(profile.home, 'workspace'),
            '--session-id',
            session,
            '--json',
            prompt
        );
    }
    const source = 'plugin:beta:feed';
    async function watch(event: string) {
        const args = { server: source, event };
        const asked = await call(a, 'watch_event', args);
        const phrase = /exactly: (watch \S+ \S+ \d{4})$/m.exec(asked)?.[1];
        assert.ok(phrase?.startsWith(`watch ${source} ${event} `), asked);
        say(phrase);
        return call(a, 'watch_event', args);
    }
    assert.match(await watch('ticket.created'), /as w-[0-9a-z]+, by push/);
    assert.match(await watch('deploy.finished'), /by webhook, through the relay the beta plugin set up, because the server sends this event type only by webhook\. Whoever runs that relay for beta can read/);
    appendFileSync(join(data('beta'), 'feed.jsonl'), JSON.stringify({ name: 'deploy.finished', eventId: 'relay-1',
        timestamp: new Date().toISOString(), data: { service: 'api', status: 'ok' } }) + '\n');
    const { peekSpool } = await import('../../core/src/store.ts');
    const stored = () => peekSpool(betaState, session);
    await waitFor(() => stored().records.some(row => row.rec.eventId === 'relay-1'));
    const prepared = await call(a, 'prepare_watch', { source, event: 'ticket.created' });
    const ws = JSON.parse(prepared.slice(prepared.indexOf('{'))).ws;
    const socket = new WebSocket(ws);
    try {
        await new Promise<void>((resolve, reject) => {
            socket.onopen = () => resolve();
            socket.onerror = () => reject(Error('Monitor attachment failed'));
        });
        const question = await call(a, 'read_notice', { plugin: 'beta' });
        const consent = /exactly: (monitor plugin:beta:feed ticket.created \d{4})/.exec(question)?.[1];
        assert.ok(consent, question);
        say(consent);
        await waitFor(() => readFileSync(join(data('beta'), 'calls'), 'utf8').includes('events/poll'));
        const wake = new Promise<string>((resolve, reject) => {
            const timer = setTimeout(() => reject(Error('No WebSocket wake')), 10000);
            socket.onmessage = (e) => {
                clearTimeout(timer);
                resolve(String(e.data));
            };
        });
        appendFileSync(
            join(data('beta'), 'feed.jsonl'),
            JSON.stringify({
                name: 'ticket.created',
                eventId: 'fixture-7',
                timestamp: new Date().toISOString(),
                data: { title: 'owner payload', ticketId: 'T-7', priority: 'normal' }
            }) + '\n'
        );
        const message = await wake;
        assert.match(message, /plugin:beta:feed/);
        assert.doesNotMatch(message, /owner payload/);
    } finally {
        socket.close();
    }
    await waitFor(() => stored().records.some((row) => row.rec.eventId === 'fixture-7'));
    say('What arrived?');
    assert.equal(stored().delivered, stored().size);
    await a.stop();
    await b.stop();
    profile.command('plugins', 'disable', 'alpha');
    const next = await start('beta');
    assert.match(await call(next, 'read_notice', { plugin: 'beta' }), /fixture-7/);
    assert.doesNotMatch(await call(next, 'read_notice', { plugin: 'beta' }), /fixture-7/);
    assert.match(await call(next, 'list_watches'), /plugin:beta:feed/);
    assert.match(await call(next, 'recent_events', { plugin: 'beta' }), /fixture-7|ticket.created/);
    await next.stop();
    assert.deepEqual(await tools(await start('beta', { MCP_EVENTS_OFF: '1' })), []);
    profile.command('plugins', 'enable', 'alpha');
    roots.set('mcp-event-monitor', profile.command('plugins', 'install', join(adapter, 'plugin')).installed.cache_path);
    profile.command('plugins', 'approve', 'mcp-event-monitor');
    assert.deepEqual(await tools(await start('beta')), []);
    entries.set('mcp-event-monitor', ['node', 'dist/inbox.mjs']);
    const nativeFull = await hostTurn(profile.home, profile.env, 'mcp__plugin_mcp_event_monitor_mcp_events');
    assert.doesNotMatch(nativeFull.catalog, /mcp__plugin_(?:alpha|beta)_events_copy/);
    assert.match(nativeFull.received, /plugin:alpha:feed/);
    assert.match(nativeFull.received, /plugin:beta:feed/);
    assert.match(nativeFull.received, /plugin:plain:feed/);
    const full = await start('mcp-event-monitor');
    const all = await call(full, 'list_event_types');
    assert.match(all, /plugin:beta:feed/);
    assert.match(all, /plugin:plain:feed/);
    console.log(
        'PASS: installed entries, approval, owner scope, native monitor tools, typed watch, takeover, off switch and full service.'
    );
} finally {
    for (const h of active.reverse()) if (h.child.exitCode === null && !h.child.signalCode) await h.stop();
    await relay?.stop();
    profile.close();
}
