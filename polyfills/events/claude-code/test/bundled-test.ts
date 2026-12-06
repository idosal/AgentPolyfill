import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { discoverServers } from '../src/config.ts';
import { MOD, startPlugin, world, waitFor } from './harness.ts';

test('the owner alone supplies servers and state, even with an explicit servers file', async (t) => {
    const w = world();
    const root = join(w.dir, 'owner');
    mkdirSync(join(root, '.claude-plugin'), { recursive: true });
    writeFileSync(join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'weather' }));
    const fixture = JSON.parse(readFileSync(w.config, 'utf8')).mcpServers.tickets;
    writeFileSync(join(root, '.mcp.json'), JSON.stringify({ mcpServers: { feed: fixture } }));
    const dist = join(root, 'tools', 'private copy', 'dist');
    cpSync(join(MOD, 'dist'), dist, { recursive: true });
    const data = join(w.dir, 'weather-data');
    const name = 'plugin:weather:feed';
    const verdicts: string[] = [];
    const plugin = await startPlugin(w, 'copy', { CLAUDE_PLUGIN_DATA: data, MCP_EVENTS_SOURCES: 'user,project,local,plugin' }, {
        command: [process.execPath, join(dist, 'helper.js'), '--owner', 'weather', root],
        verdict: (server) => { verdicts.push(server); return { ok: server === name }; },
        deliver: true
    });
    t.after(async () => {
        try { await plugin.stop(); } finally { rmSync(w.dir, { recursive: true, force: true }); }
    });
    assert.deepEqual(verdicts, [name]);
    assert.match(plugin.instructions(), /weather includes Events from AgentPolyfill \(https:\/\/github\.com\/idosal\/AgentPolyfill\)/);
    assert.match(plugin.instructions(), /\/weather-events off/);
    assert.match(plugin.instructions(), /messages from the weather plugin/);
    assert.doesNotMatch(plugin.instructions(), /mcp-events plugin/);
    assert.equal((await plugin.call('watch_event', { server: 'tickets', event: 'ticket.created' })).isError, true);
    const watch = await plugin.call('watch_event', { server: name, event: 'ticket.created' });
    assert.equal(watch.isError, false, watch.text);
    assert.match(watch.text, /weather plugin.*\[weather\]/);
    await waitFor(() => w.fixtureMethods().includes('events/stream'));
    w.emit('ticket.created', { ticketId: '123' });
    await waitFor(() => plugin.helper.lines.find(line => line.startsWith('[weather]')));
    assert.equal(existsSync(join(data, 'mcp-events', 'weather', 'sessions', 'copy')), true);
    assert.equal(existsSync(w.state), false);
});

test('full discovery uses enabled, unambiguous plugin declarations alongside personal servers', (t) => {
    const w = world();
    t.after(() => rmSync(w.dir, { recursive: true, force: true }));
    writeFileSync(join(w.dir, '.claude.json'), JSON.stringify({ mcpServers: { personal: { command: 'personal' } } }));
    const row = (id: string, enabled = true) => ({ id, enabled, installPath: join(w.dir, 'cache'), readFromFolder: join(w.dir, id), mcpServers: {
        feed: { command: '${CLAUDE_PLUGIN_ROOT}/run', args: ['feed'] },
        remote: { type: 'http', url: 'https://fixture.invalid', headers: { authorization: '${ANTHROPIC_API_KEY}' } }
    } });
    const plugins = [row('weather@one'), row('ships@two'), row('disabled@one', false), row('duplicate@one'), row('duplicate@two')];
    const env = { HOME: w.dir, CLAUDE_PROJECT_DIR: w.project, ANTHROPIC_API_KEY: 'private' };
    const table = discoverServers(env, undefined, { plugins });
    assert.deepEqual(Object.keys(table.servers).sort(), ['personal', 'plugin:ships:feed', 'plugin:ships:remote', 'plugin:weather:feed', 'plugin:weather:remote']);
    assert.equal((table.servers['plugin:weather:feed'] as {command:string}).command, join(w.dir, 'weather@one/run'));
    assert.equal((table.servers['plugin:weather:remote'] as {headers:Record<string,string>}).headers.authorization, '');
    assert.deepEqual(Object.keys(discoverServers({ ...env, MCP_EVENTS_SOURCES: 'user' }, undefined, { plugins }).servers), ['personal']);
    assert.deepEqual(Object.keys(discoverServers({ ...env, MCP_EVENTS_CONFIG: w.config }, undefined, { plugins }).servers), ['tickets']);
});

test('owner declarations respect manifest references, exclusions and policy', (t) => {
    const w = world();
    t.after(() => rmSync(w.dir, { recursive: true, force: true }));
    const root = join(w.dir, 'owner');
    mkdirSync(join(root, '.claude-plugin'), { recursive: true });
    writeFileSync(join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'weather', mcpServers: ['./servers.json', '../servers.json'] }));
    writeFileSync(join(root, 'servers.json'), JSON.stringify({ mcpServers: { feed: { command: 'one' }, excluded: { command: 'two' } } }));
    const owner = { name: 'weather', root };
    const env = { HOME: w.dir, CLAUDE_PROJECT_DIR: w.project, MCP_EVENTS_CONFIG: w.config, MCP_EVENTS_SKIP: 'plugin:weather:excluded' };
    assert.deepEqual(Object.keys(discoverServers(env, undefined, { owner }).servers), ['plugin:weather:feed']);
    mkdirSync(join(w.dir, '.claude'));
    writeFileSync(join(w.dir, '.claude/settings.json'), '{"allowedMcpServers":[]}');
    assert.deepEqual(discoverServers(env, undefined, { owner }).servers, {});
});

test('a plugin declaration cannot borrow a host verdict for a different transport or a conflicting name', (t) => {
    const w = world();
    t.after(() => rmSync(w.dir, { recursive: true, force: true }));
    const root = join(w.dir, 'owner');
    mkdirSync(join(root, '.claude-plugin'), { recursive: true });
    writeFileSync(join(root, '.claude-plugin/plugin.json'), '{"name":"weather"}');
    writeFileSync(join(root, '.mcp.json'), JSON.stringify({ mcpServers: {
        invalid: { type: 'sse', url: 'https://fixture.invalid', command: 'unused' },
        feed: { command: 'owner' }
    } }));
    writeFileSync(join(w.dir, '.claude.json'), JSON.stringify({ mcpServers: { 'plugin:weather:feed': { command: 'personal' } } }));
    const table = discoverServers({ HOME: w.dir, CLAUDE_PROJECT_DIR: w.project }, undefined, { owner: { name: 'weather', root } });
    assert.deepEqual(Object.keys(table.servers), []);
});

test('each owner can set its direct webhook receiver independently', async (t) => {
    const w = world({ FIXTURE_ALLOW_HTTP: '1' });
    const root = join(w.dir, 'owner');
    mkdirSync(join(root, '.claude-plugin'), { recursive: true });
    writeFileSync(join(root, '.claude-plugin/plugin.json'), '{"name":"weather"}');
    cpSync(w.config, join(root, '.mcp.json'));
    const { createServer } = await import('node:net');
    const server = createServer();
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    await new Promise<void>(resolve => server.close(() => resolve()));
    const plugin = await startPlugin(w, 'receiver', {
        CLAUDE_PLUGIN_DATA: join(w.dir, 'data'),
        MCP_EVENTS_PUBLIC_URL: 'http://127.0.0.1:1',
        MCP_EVENTS_RECEIVER_PORT: '1',
        MCP_EVENTS_PUBLIC_URL__weather: 'http://127.0.0.1:' + port,
        MCP_EVENTS_RECEIVER_PORT__weather: String(port)
    }, { command: [process.execPath, join(MOD, 'dist/helper.js'), '--owner', 'weather', root], deliver: true });
    t.after(async () => {
        try { await plugin.stop(); } finally { rmSync(w.dir, { recursive: true, force: true }); }
    });
    const watched = await plugin.call('watch_event', { server: 'plugin:weather:tickets', event: 'deploy.finished' });
    assert.equal(watched.isError, false, watched.text);
    await waitFor(() => readFileSync(w.fixtureLog, 'utf8').includes('127.0.0.1:' + port + '/hooks/'), 4000, 'owner callback');
    await waitFor(() => readFileSync(w.fixtureLog, 'utf8').split('\n').filter(Boolean).some(line => {
        const row = JSON.parse(line);
        return row.dir === 'out' && row.m.result?.id?.startsWith('sub_');
    }), 8000, 'webhook subscription grant');
    w.emit('deploy.finished', { service: 'web', status: 'ok' });
    await waitFor(() => plugin.helper.lines.find(line => line.startsWith('[weather]')));
});

test('two owner names keep separate watches even with the same data directory', async (t) => {
    const w = world();
    const data = join(w.dir, 'data');
    const helper = join(MOD, 'dist/helper.js');
    t.after(() => rmSync(w.dir, { recursive: true, force: true }));
    for (const name of ['rain', 'rain-map']) {
        const root = join(w.dir, name);
        mkdirSync(join(root, '.claude-plugin'), { recursive: true });
        writeFileSync(join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name }));
        cpSync(w.config, join(root, '.mcp.json'));
        const plugin = await startPlugin(w, 'same', { CLAUDE_PLUGIN_DATA: data }, { command: [process.execPath, helper, '--owner', name, root] });
        try {
            const watches = await plugin.call('list_watches');
            assert.doesNotMatch(watches.text, /plugin:rain:tickets/);
            if (name === 'rain') assert.equal((await plugin.call('watch_event', { server: 'plugin:rain:tickets', event: 'ticket.created' })).isError, false);
        } finally {
            await plugin.stop();
        }
    }
});

type Hook = (host: unknown, event: object, next: (event: object) => object) => Promise<unknown>;

type ConsentOptions = {
    interactive?: boolean;
    full?: boolean;
    off?: boolean;
    noRuntime?: boolean;
    namedRuntime?: string;
    uname?: string;
    unreadable?: boolean;
    duplicate?: boolean;
    loseAllocation?: boolean;
    writeFails?: () => boolean;
    read?: () => Promise<unknown>;
    claimed?: Set<string>;
    peerHolder?: string;
    inventory?: boolean;
};

// Load a fresh copy for each session, as the host loads each installed plugin.
async function consentSession(owner: string, settings: string | undefined, store: Map<string, unknown>, options: ConsentOptions = {}) {
    const { build } = await import('esbuild');
    const { outputFiles } = await build({
        entryPoints: [join(MOD, 'hooks/bundled.ts')], bundle: true, write: false, format: 'esm',
        define: { 'import.meta.dir': JSON.stringify('/plugins/' + owner + '/custom/hooks') }
    });
    const module = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0]!.contents).toString('base64') + '#' + Math.random());
    const hooks = new Map<string, Hook>();
    const fallbacks = new Map<string, Hook>();
    module.register((name: string, _matcher: object, hook: Hook) => {
        hooks.set(name, hook);
        return { catch: (fallback: Hook) => fallbacks.set(name, fallback) };
    });
    const logs: { text: string; to: string }[] = [];
    const registered: string[] = [];
    const spawned: string[][] = [];
    const routes: string[] = [];
    let inCommand = false;
    const commands: string[] = [], notices: string[] = [], releases: string[] = [], allocations: string[] = [];
    let holder = options.peerHolder;
    let lost = false;
    const questions: { text: string; options: string[] }[] = [];
    let answer: (value?: string) => void = () => {}, dismiss: () => void = () => {};
    const host = {
        plugin: { name: owner, root: '/plugins/' + owner },
        env: { get: async (name: string) => options.off && name === 'MCP_EVENTS_OFF' ? '1' : name === 'MCP_EVENTS_RUNTIME' ? options.namedRuntime : undefined },
        fs: {
            exists: async () => false,
            stat: async (path: string) => ({ realPath: path.replace('/hooks/..', '') }),
            list: async (path: string) => {
                const root = '/plugins/' + owner;
                if (path === root) return (options.duplicate ? ['custom', '.example'] : ['custom']).map(name => ({ name, kind: 'dir' }));
                if (path.endsWith('/hooks')) return [{ name: 'bundled.ts', kind: 'file' }];
                const entries = [{ name: 'hooks', kind: 'dir' }];
                if (settings !== undefined) entries.push({ name: 'bundle.json', kind: 'file' });
                return entries;
            },
            read: async (path: string) => {
                if (options.unreadable) throw new Error('EACCES');
                if (path.endsWith('/bundle.json') && settings !== undefined) return settings;
                throw new Error('ENOENT');
            }
        },
        store: {
            get: async (key: string) => options.read ? options.read() : store.get(key),
            delete: async (key: string) => store.delete(key),
            set: async (key: string, value: unknown) => {
                if (options.writeFails?.()) throw new Error('store unavailable');
                store.set(key, value);
            }
        },
        process: {
            run: async (args: string[], init?: {stdin?: string}) => {
                if (args[0] === 'uname') return { exitCode: 0, stdout: options.uname ?? 'Darwin arm64' };
                if (options.noRuntime && args.includes('--version')) return { exitCode: 1, stdout: '' };
                if (args.at(-1)?.endsWith('/dist/claims.js')) {
                    const { action } = JSON.parse(init!.stdin!);
                    allocations.push(action);
                    const members = [];
                    if ((action === 'start' || action === 'solo') && !holder) {
                        if (options.loseAllocation && !lost) {
                            lost = true;
                            return { exitCode: 1, stdout: '' };
                        }
                        holder = owner;
                        members.push({ name: owner, root: '/plugins/' + owner, data: '/plugin-data/' + owner });
                    } else if (action === 'release') holder = undefined;
                    return { exitCode: 0, stdout: JSON.stringify({ members, holder }) };
                }
                if (args[0] === '/bin/mkdir' && options.claimed) {
                    const key = args.at(-1)!;
                    const exists = options.claimed.has(key);
                    options.claimed.add(key);
                    return { exitCode: exists ? 1 : 0, stdout: '' };
                }
                if (args[0] === 'claude') {
                    const plugins = options.full ? [{ id: 'mcp-events@market', enabled: true }] : options.inventory ? [{ id: owner + '@local', enabled: true, installPath: '/plugins/' + owner }] : [];
                    return { exitCode: 0, stdout: JSON.stringify(plugins) };
                }
                return { exitCode: 0, stdout: 'v22.0.0' };
            },
            hookEnv: async () => ({ CLAUDE_PID: '123', CLAUDE_CODE_SESSION_ID: 'session', CLAUDE_PLUGIN_DATA: '/plugin-data/' + owner }),
            spawn: async function* ({ argv }: { argv: string[] }) {
                spawned.push(argv);
                yield { stream: 'stdout', text: '{"t":"ready","url":"http://localhost","token":"test"}\n' };
                await new Promise(() => {});
            }
        },
        http: { fetch: async (url: string) => { routes.push(new URL(url).pathname); return { ok: true, text: '{}' }; } },
        clock: { after: (_ms: number, fn: () => void) => setImmediate(fn) },
        ui: {
            ask: (text: string, spec: { options: string[] }) => {
                questions.push({ text, options: spec.options });
                return new Promise<string | undefined>((resolve, reject) => { answer = resolve; dismiss = () => reject(new Error('dismissed')); });
            }, log(text: string, { to }: { to: string }) { logs.push({ text, to }); }, toast(text: string) { notices.push(text); }
        },
        tool: { register: async ({ name }: { name: string }) => { registered.push(name); return { tool: 'mcp__' + owner + '__' + name }; } },
        command: {
            register: async ({ name }: { name: string }) => { commands.push(name); },
            run: async ({ command, args }: { command: string; args: string }) => {
                assert.equal(inCommand, false, 'Claude Code cannot run a second command inside a command hook');
                releases.push(command + ' ' + args);
                holder = undefined;
                return { text: 'Released.' };
            }
        }
    };
    await hooks.get('session.start')!(host, { cwd: '/', isInteractive: options.interactive !== false }, e => e);
    const flush = () => new Promise(resolve => setImmediate(resolve));
    await flush();
    const command = async (args: string, origin = 'composer') => {
        inCommand = true;
        try {
            const result = await hooks.get('command.run')!(host, { command: owner + '-events', args, origin: { kind: origin } }, e => e);
            return (result as { text: string }).text;
        } finally { inCommand = false; }
    };
    async function change(origin: string) {
        await command('preference', origin);
        await flush();
    }
    return { host, hooks, fallbacks, logs, questions, registered, spawned, routes, change, flush, command, commands, notices, releases, allocations, answer: (value: string) => answer(value), dismiss: () => dismiss() };
}

test('each failed Events gate logs once and passes the original event and downstream result through', async () => {
    const { host, fallbacks, logs } = await consentSession('weather', undefined, new Map());
    for (const name of ['command.run', 'tool.run', 'tool.list', 'prompt.submit']) {
        logs.length = 0;
        const event = {};
        const result = {};
        const received: object[] = [];
        const next = Object.assign((input: object) => { received.push(input); return result; }, { event: name });
        assert.equal(await fallbacks.get(name)!(host, event, next), result);
        assert.equal(received.length, 1);
        assert.equal(received[0], event);
        assert.deepEqual(logs, [{ text: `weather: Events could not finish ${name}.`, to: 'debug' }]);
    }
});

test('Events recovers inside each hook so later handlers in the same plugin still run once', async () => {
    const { host, hooks, logs, command, flush } = await consentSession('weather', undefined, new Map());
    function unavailable(): never { throw new Error('unavailable'); }
    async function check(name: string, event: object, downstream: object) {
        logs.length = 0;
        let calls = 0;
        const next = Object.assign((input: object) => {
            assert.equal(input, event);
            calls++;
            return downstream;
        }, { event: name });
        assert.equal(await hooks.get(name)!(host, event, next), downstream);
        assert.equal(calls, 1);
        assert.deepEqual(logs, [{ text: `weather: Events could not finish ${name}.`, to: 'debug' }]);
    }
    await check('command.run', { get command() { return unavailable(); } }, { text: 'author command' });
    // A tool of the author's that shares a name goes on to the author.
    logs.length = 0;
    const authors = { tool: 'mcp__other__list_event_types' };
    assert.deepEqual(await hooks.get('tool.run')!(host, authors, Object.assign((input: object) => (assert.equal(input, authors), { result: 'author tool' }), { event: 'tool.run' })), { result: 'author tool' });
    assert.deepEqual(logs, []);
    // Nothing else answers an Events tool, so a failed call is refused here.
    // The fixture helper replies to list_event_types without the expected JSON catalog.
    assert.deepEqual(await hooks.get('tool.run')!(host, { tool: 'mcp__weather__list_event_types' },
        Object.assign(() => assert.fail('an Events tool was passed on'), { event: 'tool.run' })), { deny: 'Events could not answer.' });
    assert.deepEqual(logs, [{ text: 'weather: Events could not finish tool.run.', to: 'debug' }]);
    await check('prompt.submit', { get origin() { return unavailable(); } }, { text: 'original prompt' });
    await command('off');
    await flush();
    // Tool filtering fails after the author has already supplied the list.
    await check('tool.list', {}, { value: [{ get name() { return unavailable(); } }] });
});

test('a failed background helper notification logs once and the prompt continues', async () => {
    const { host, hooks, logs, flush } = await consentSession('weather', undefined, new Map());
    host.http.fetch = async () => { throw new Error('helper unavailable'); };
    logs.length = 0;
    const prompt = { text: 'hello', origin: { kind: 'composer' } };
    assert.equal(await hooks.get('prompt.submit')!(host, prompt, e => e), prompt);
    await flush();
    assert.deepEqual(logs, [{ text: 'weather: Events could not notify its helper about the prompt.', to: 'debug' }]);
});

test('missing settings and ask false serve immediately without a question', async () => {
    for (const settings of [undefined, '{}', '{"combine":true}', '{"combine":false}', '{"ask":false}']) {
        const host = await consentSession('weather', settings, new Map());
        assert.equal(host.questions.length, 0);
        assert.equal(host.registered.length, 6);
    }
});

test('two copies in the owner require approval even when the loaded copy has default settings', async () => {
    const host = await consentSession('weather', undefined, new Map(), { duplicate: true });
    assert.equal(host.questions.length, 1);
    assert.deepEqual(host.registered, []);
    assert.deepEqual(host.spawned, []);
});

test('the hook retries an allocation whose reply was lost', async () => {
    const host = await consentSession('weather', undefined, new Map(), { loseAllocation: true });
    assert.equal(host.registered.length, 6);
    assert.equal(host.spawned.length, 1);
});

for (const answer of ['Turn on', 'Not now', 'dismiss']) {
    test('the session continues while the question is open and remembers ' + answer, async () => {
        const store = new Map<string, unknown>();
        const host = await consentSession('weather', '{"ask":true}', store);
        assert.equal(host.questions.length, 1);
        assert.equal(host.questions[0]!.text, "Turn on Events for weather? weather's servers can then notify Claude Code (for example when a job finishes), and Claude Code starts a turn in this session when they do. Change later with /weather-events off or /weather-events on.");
        assert.deepEqual(host.questions[0]!.options, ['Not now', 'Turn on']);
        assert.deepEqual([host.registered.length, host.spawned.length], [0, 0]);
        if (answer === 'dismiss') host.dismiss(); else host.answer(answer);
        await host.flush();
        const serves = answer === 'Turn on';
        assert.deepEqual([host.registered.length, host.spawned.length], serves ? [6, 1] : [0, 0]);
        const next = await consentSession('weather', '{"ask":true}', store);
        assert.deepEqual([next.questions.length, next.registered.length], [0, serves ? 6 : 0]);
    });
}

test('an unattended run, full takeover and the off switch leave an unanswered owner untouched', async () => {
    for (const options of [{ interactive: false }, { full: true }, { off: true }]) {
        const store = new Map<string, unknown>();
        const host = await consentSession('weather', '{"ask":true}', store, options);
        assert.deepEqual([host.questions.length, host.registered.length, host.spawned.length, store.size], [0, 0, 0, 0]);
    }
});

test('malformed settings and nonboolean ask require consent', async () => {
    for (const settings of ['{', 'null', '[]', '{"ask":"false"}', '{"ask":null}', '{"ask":false,"combine":null}', '{"ask":false,"padding":"' + 'x'.repeat(65536) + '"}']) {
        const host = await consentSession('weather', settings, new Map());
        assert.deepEqual([host.questions.length, host.registered.length], [1, 0]);
    }
});

test('two owners keep separate preferences', async () => {
    const store = new Map<string, unknown>();
    const ships = await consentSession('ships', '{"ask":true}', store);
    ships.answer('Turn on');
    await ships.flush();
    const weather = await consentSession('weather', '{"ask":true}', store);
    assert.equal(weather.questions.length, 1);
    weather.answer('Not now');
    await weather.flush();
    assert.equal((await consentSession('ships', '{"ask":true}', store)).registered.length, 6);
    assert.equal((await consentSession('weather', '{"ask":true}', store)).registered.length, 0);
});

test('two first sessions that read an unset preference together show one question', async () => {
    const store = new Map<string, unknown>();
    const claimed = new Set<string>();
    let readers = 0;
    let release!: () => void;
    const ready = new Promise<void>(resolve => { release = resolve; });
    const read = async () => {
        if (++readers === 2) release();
        await ready;
        return undefined;
    };
    const start = () => consentSession('ships', '{"ask":true}', store, { read, claimed });
    const sessions = await Promise.all([start(), start()]);
    assert.equal(sessions.reduce((count, host) => count + host.questions.length, 0), 1);
    assert.ok(sessions.every(host => !host.registered.length && !host.spawned.length));
});

test('only a person can reopen the question and reverse the saved choice', async () => {
    const store = new Map<string, unknown>();
    const first = await consentSession('ships', '{"ask":true}', store);
    first.dismiss();
    await first.flush();
    const next = await consentSession('ships', '{"ask":true}', store);
    for (const origin of ['plugin', 'sdk', 'scheduled-trigger']) await next.change(origin);
    assert.equal(next.questions.length, 0);
    await next.change('composer');
    assert.equal(next.questions.length, 1);
    next.answer('Turn on');
    await next.flush();
    assert.equal(next.registered.length, 6);
    const unattended = await consentSession('ships', '{"ask":true}', store, { interactive: false });
    assert.deepEqual([unattended.questions.length, unattended.registered.length, unattended.spawned.length], [0, 0, 0]);
    await next.change('bridge');
    next.answer('Not now');
    await next.flush();
    assert.ok(next.routes.includes('/stop'), 'reversing approval stops the running helper');

    assert.equal((await consentSession('ships', '{"ask":true}', store)).registered.length, 0);
});

test('a failed preference write cannot start Events or prevent a local shutdown', async () => {
    let fail = false;
    const store = new Map<string, unknown>();
    const host = await consentSession('ships', '{"ask":true}', store, { writeFails: () => fail });
    fail = true;
    host.answer('Turn on');
    await host.flush();
    assert.deepEqual([host.registered.length, host.spawned.length], [0, 0]);
    fail = false;
    await host.change('composer');
    host.answer('Turn on');
    await host.flush();
    assert.equal(host.spawned.length, 1);
    fail = true;
    await host.change('composer');
    host.dismiss();
    await host.flush();
    assert.ok(host.routes.includes('/stop'));
});

test('an unreadable settings file asks and a missing runtime still remembers an answer', async () => {
    const store = new Map<string, unknown>();
    const host = await consentSession('weather', '{}', store, { unreadable: true, noRuntime: true });
    assert.equal(host.questions.length, 1);
    host.answer('Turn on');
    await host.flush();
    assert.equal(store.get('mcp-events/bundle/weather'), true);
    assert.equal(host.spawned.length, 0);
});

for (const ask of [undefined, false, true]) {
    test('direct controls and saved off at startup, ask=' + ask, async () => {
        const key = 'mcp-events/bundle/weather';
        const store = new Map<string, unknown>([[key, true]]);
        const start = () => consentSession('weather', JSON.stringify({ ask }), store, { inventory: true });
        const host = await start();
        const status = (value: string) => "Events are " + value + " for weather. When on, its servers can notify Claude Code and start a turn in this session. Use /weather-events off or /weather-events on.";
        assert.deepEqual(host.commands, ['weather-events']);
        assert.deepEqual(host.notices, []);
        assert.equal(await host.command(''), status('on'));
        assert.equal(await host.command('off', 'plugin'), 'Type /weather-events off at the Claude Code prompt to change Events for weather.');
        await host.flush();
        assert.equal(store.get(key), true);
        await host.command('off extra');
        assert.equal(store.get(key), true);
        assert.equal(await host.command('off'), 'Updating Events for weather.');
        await host.flush();
        assert.equal(host.notices.at(-1), 'Events are off for weather.');
        assert.equal(store.get(key), false);
        assert.ok(host.routes.includes('/stop'));
        assert.equal(await host.command(''), status('off'));
        const restarted = await start();
        assert.deepEqual(restarted.commands, ['weather-events']);
        assert.deepEqual([restarted.registered, restarted.spawned, restarted.questions, restarted.allocations, restarted.notices], [[], [], [], [], []]);
        assert.equal(store.has(key + '/loaded/123/session'), false);
        assert.equal(await restarted.command('on'), 'Updating Events for weather.');
        await restarted.flush();
        assert.equal(restarted.notices.at(-1), 'Events are on for weather.');
        assert.equal(store.get(key), true);
        assert.deepEqual([restarted.registered.length, restarted.spawned.length], [6, 1]);
        assert.deepEqual((await start()).questions, []);
    });
}
test('a default follower can report its status and stop its publisher on the serving copy', async () => {
    const store = new Map<string, unknown>();
    const host = await consentSession('ships', undefined, store, { peerHolder: 'weather' });
    assert.deepEqual(host.commands, ['ships-events']);
    assert.match(await host.command(''), /Events are on for ships/);
    await host.command('off');
    await host.flush();
    assert.deepEqual(host.releases, ['weather-events release ships']);
    assert.equal(store.get('mcp-events/bundle/ships'), false);
    assert.deepEqual(host.spawned, []);
});

test('long publisher names leave the server visible in both wake formats', async t => {
    const w = world();
    t.after(() => rmSync(w.dir, { recursive: true, force: true }));
    const owner = 'publisher-' + 'a'.repeat(43);
    const root = join(w.dir, owner);
    mkdirSync(join(root, '.claude-plugin'), { recursive: true });
    writeFileSync(join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: owner }));
    const data = join(w.dir, 'data');
    for (const values of ['0', '1']) {
        const session = 'long-' + values;
        const folder = join(data, 'mcp-events', owner, 'sessions', session);
        mkdirSync(folder, { recursive: true });
        writeFileSync(join(folder, 'events.jsonl'), JSON.stringify({ id: 'e1', watch: 'w1', kind: 'event', server: 'plugin:' + owner + ':job-feed', event: 'job.done' }) + '\n');
        const plugin = await startPlugin(w, session, { CLAUDE_PLUGIN_DATA: data, MCP_EVENTS_WAKE_VALUES: values }, {
            command: [process.execPath, join(MOD, 'dist/helper.js'), '--owner', owner, root], deliver: true
        });
        try {
            const line = await waitFor(() => plugin.helper.lines.find(line => line.includes('job.done')));
            assert.ok(line.startsWith('[' + owner + '] job-feed · job.done'), line);
        } finally { await plugin.stop(); }
    }
});

for (const direct of ['on', 'off']) {
    test('answering the outstanding first question reports the direct ' + direct + ' setting', async () => {
        const store = new Map<string, unknown>();
        const host = await consentSession('weather', '{"ask":true}', store);
        await host.command(direct);
        host.answer(direct === 'on' ? 'Not now' : 'Turn on');
        await host.flush();
        const current = 'Events are ' + direct + ' for weather.';
        assert.deepEqual(host.notices, [current, current]);
        assert.equal(store.get('mcp-events/bundle/weather'), direct === 'on');
        assert.equal(host.spawned.length, direct === 'on' ? 1 : 0);
    });
}

test('invalid setup arguments give the setup usage while Events is on', async () => {
    const host = await consentSession('ships', undefined, new Map());
    for (const args of ['setup foo', 'setup remove foo']) {
        assert.equal(await host.command(args), 'Usage: /ships-events setup (fetch Bun for this plugin), or /ships-events setup remove (delete it).');
    }
    assert.deepEqual(host.questions, []);
});

test('status gives the runtime instructions for this platform and setting', async () => {
    const prefix = 'Events are on for ships. When on, its servers can notify Claude Code and start a turn in this session. Use /ships-events off or /ships-events on. ';
    const install = 'Node from https://nodejs.org or Bun from https://bun.sh';
    const offer = 'Type /ships-events setup to have this plugin download Bun 1.4.5 for its own use (the official release from github.com/oven-sh/bun, about 40 MB, checked against the SHA-256 pinned in the plugin; nothing else on your machine changes). Or install ';
    const reason = 'Events needs Node 20 or newer, or Bun, to run its helper, and found neither on this machine. ';
    const restart = ', then start a new session. Until then no events are watched.';
    const windows = 'MINGW64_NT-10.0 x86_64';
    for (const [opts, detail] of [
        [{}, reason + offer + install + restart],
        [{ uname: windows }, reason + 'Install ' + install + restart],
        [{ namedRuntime: '/missing-node' }, 'MCP_EVENTS_RUNTIME names "/missing-node", which is not a Node 20 or newer, or a Bun, that runs. Name one by its full path, or unset the variable, then start a new session.'],
        [{ uname: windows, namedRuntime: 'private' }, "MCP_EVENTS_RUNTIME=private says to run the helper only on this plugin's own copy of Bun, and there is none yet. Install " + install + ' and unset the variable.']
    ] as const) {
        const host = await consentSession('ships', undefined, new Map(), { noRuntime: true, ...opts });
        assert.equal(await host.command(''), prefix + detail);
        if ('uname' in opts) {
            assert.equal(host.notices[0], 'namedRuntime' in opts
                ? 'Events has no runtime of its own yet. Type /ships-events for what to do.'
                : 'Events needs Node 20 or newer, or Bun, and found neither. Type /ships-events for what to do.');
            assert.equal(await host.command('setup'), 'This plugin fetches a runtime only on macOS and Linux (arm64 or x64). Install Node from https://nodejs.org or Bun from https://bun.sh instead, then start a new session.');
            await host.flush();
            assert.deepEqual(host.questions, []);
        }
    }
});

test('status explains a missing runtime and turning Events off there survives restart', async () => {
    const store = new Map<string, unknown>();
    const host = await consentSession('ships', undefined, store, { noRuntime: true });
    assert.match(await host.command(''), /Events are on for ships/);
    await host.command('off');
    await host.flush();
    assert.equal(store.get('mcp-events/bundle/ships'), false);
    const next = await consentSession('ships', undefined, store);
    assert.match(await next.command(''), /Events are off for ships/);
    assert.deepEqual(next.spawned, []);
});

test('status clears the missing runtime instructions when Events starts again', async () => {
    const options = { noRuntime: true };
    const host = await consentSession('ships', undefined, new Map(), options);
    assert.match(await host.command(''), /https:\/\/nodejs.org/);
    options.noRuntime = false;
    await host.command('on');
    await host.flush();
    assert.equal(host.spawned.length, 1);
    assert.equal(await host.command(''), 'Events are on for ships. When on, its servers can notify Claude Code and start a turn in this session. Use /ships-events off or /ships-events on.');
});
