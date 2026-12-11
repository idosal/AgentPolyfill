// Signed-out Codex app-server with a local Responses endpoint and two Events publishers.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { appendFileSync, chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { gunzipSync, zstdDecompressSync } from 'node:zlib';

const root = fileURLToPath(new URL('../', import.meta.url));
const owners = ['alpha-kit', 'beta-kit'];
const dir = mkdtempSync(join(tmpdir(), 'codex-bundled-'));
const home = join(dir, 'codex');
const market = join(dir, 'market');
const env = { PATH: process.env.PATH, HOME: dir, CODEX_HOME: home, TMPDIR: join(dir, 'tmp'), GIT_ALLOW_PROTOCOL: 'file',
    XDG_CACHE_HOME: join(dir, 'cache'), XDG_CONFIG_HOME: join(dir, 'config'), XDG_DATA_HOME: join(dir, 'data'),
    DISABLE_AUTOUPDATER: '1', HTTPS_PROXY: 'http://127.0.0.1:1', HTTP_PROXY: 'http://127.0.0.1:1', NO_PROXY: '127.0.0.1,localhost' };
const config = join(home, 'config.toml');
const partialCLI = join(dir, 'partial-inventory');
const partialOwner = join(dir, 'partial-owner');
const fixture = resolve(root, '../claude-code/test/fixture-events-server.ts');
const ns = name => 'mcp__' + name.replaceAll('-', '_');
const json = (path, value) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, JSON.stringify(value)); };
function codex(...args) {
    console.log('codex', ...args);
    return execFileSync('codex', args, { env, cwd: dir, encoding: 'utf8', timeout: 20000 });
}

function setup(httpURL) {
    mkdirSync(env.TMPDIR);
    mkdirSync(home);
    writeFileSync(partialCLI, `#!/usr/bin/env node
const { execFileSync } = require('node:child_process');
const { sep } = require('node:path');
const owner = require('node:fs').readFileSync(${JSON.stringify(partialOwner)}, 'utf8');
const args = process.argv.slice(2);
const output = execFileSync('codex', args, { encoding: 'utf8' });
if (args[0] === 'plugin' && args[1] === 'list' && process.cwd().split(sep).includes(owner)) {
    const plugins = JSON.parse(output);
    plugins.installed = plugins.installed.filter(p => p.name === owner);
    process.stdout.write(JSON.stringify(plugins));
} else process.stdout.write(output);
`);
    chmodSync(partialCLI, 0o700);
    writeFileSync(config, '[features]\nmcp_tool_list_changed = true\n[mcp_servers.personal]\ncommand = "node"\nargs = [' + JSON.stringify(fixture) + ']\n[mcp_servers.personal.env]\nFIXTURE_UPSTREAM = ' + JSON.stringify(join(dir, 'personal.feed')) + '\nFIXTURE_LOG = ' + JSON.stringify(join(dir, 'personal.log')) + '\n');
    json(join(market, '.agents/plugins/marketplace.json'), { name: 'local-events', plugins: [...owners, 'mcp-events'].map(name => ({
        name, source: { source: 'local', path: './' + name }, category: 'Developer Tools', policy: { installation: 'AVAILABLE' }
    })) });
    cpSync(join(root, 'plugin'), join(market, 'mcp-events'), { recursive: true });
    const guide = readFileSync(join(root, 'README.md'), 'utf8').split('## Bundle Events in another plugin')[1];
    const template = guide.match(/```json\n([\s\S]*?)\n```/)[1];
    for (const name of owners) {
        const plugin = join(market, name);
        const folder = name === owners[0] ? 'lib/events' : 'vendor/extras/events';
        json(join(plugin, '.codex-plugin/plugin.json'), { name, version: '1.0.0', description: 'Local ticket events', mcpServers: './.mcp.json' });
        const hook = [...guide.matchAll(/```json\n([\s\S]*?)\n```/g)][1][1];
        json(join(plugin, 'hooks/hooks.json'), JSON.parse(hook.replaceAll('alpha-kit', name)));
        mkdirSync(join(plugin, folder), { recursive: true });
        const manifest = JSON.parse(readFileSync(join(root, 'bundle-manifest.json'), 'utf8'));
        for (const { from, to } of manifest.files) copyFileSync(join(root, from), join(plugin, folder, to));
        if (name === owners[0]) json(join(plugin, folder, 'bundle.json'), { ask: true });
        copyFileSync(fixture, join(plugin, 'tickets.mts'));
        writeFileSync(join(dir, name + '.feed'), '');
        const prefix = name.toUpperCase().replaceAll('-', '_') + '_EVENTS_';
        const entry = JSON.parse(template.replaceAll('alpha-kit', name).replaceAll('ALPHA_KIT_EVENTS_', prefix).replace('./lib/events/', './' + folder + '/'));
        if (name === owners[0]) entry[name + '-events'].args = ['./' + folder + '/helper.js'];
        json(join(plugin, '.mcp.json'), { mcpServers: {
            [name]: name === owners[1] ? { url: httpURL, http_headers: { 'X-Team': 'tickets' } }
                : { command: 'node', args: ['./tickets.mts'], cwd: '.', env: { FIXTURE_UPSTREAM: join(dir, name + '.feed') } },
            ...entry
        } });
    }
}

async function listen(server) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return server.address().port;
}
async function phase(label, full, watches, off = false) {
    const stock = label === 'partial-peer';
    const combined = stock || label === 'combined' || label === 'restored';
    if (stock || label === 'partial') writeFileSync(partialOwner, owners[stock ? 1 : 0]);
    const onlyOwner = label === 'refused' ? owners[1] : label === 'default-off' ? owners[0] : undefined;
    const prompt = ({ bundled: 'on', refuse: 'no', dismiss: 'cancel' })[label];
    const quiet = ['unattended', 'refuse', 'dismiss'].includes(label);
    const names = off ? [] : onlyOwner ? [onlyOwner + '-events'] : full ? ['mcp-events'] : combined && !stock ? [owners[0] + '-events'] : owners.map(o => o + '-events');
    const serverFor = owner => full ? 'mcp-events' : (combined ? owners[0] : owner) + '-events';
    const actions = names.map(name => ({ namespace: ns(name), name: 'list_event_types', arguments: {} }));
    if (watches) for (const owner of owners) actions.push({ namespace: ns(serverFor(owner)), name: 'watch_event', arguments: { server: owner, event: 'ticket.created' } });
    actions.push(null);
    let seq = 0;
    const headlessResults = new Map();
    let error;
    const model = createServer(async (req, res) => {
        try {
            const chunks = [];
            for await (const chunk of req) chunks.push(chunk);
            let bytes = Buffer.concat(chunks);
            if (req.headers['content-encoding'] === 'zstd') bytes = zstdDecompressSync(bytes);
            if (req.headers['content-encoding'] === 'gzip') bytes = gunzipSync(bytes);
            const body = JSON.parse(bytes);
            const tools = body.tools.filter(t => t.name?.startsWith('mcp__'));
            const visible = tools.map(t => t.name).sort();
            // The first model request can already hold Codex's startup catalog.
            if (combined && !stock && seq === 0) {
                assert.ok(visible.includes(ns(names[0])));
                assert.ok(visible.every(name => owners.some(o => ns(o + '-events') === name)));
            }
            else assert.deepEqual(visible, names.map(ns).sort());
            const base = ['get_event', 'list_event_types', 'list_watches', 'recent_events', 'unwatch_event', 'watch_event'];
            for (const t of tools) {
                const offered = t.tools.map(tool => tool.name);
                assert.deepEqual(offered.filter(n => n !== 'publisher_login').sort(), base);
                if (offered.includes('publisher_login')) assert.ok(full || combined || t.name === ns(owners[1] + '-events'));
            }
            if (label === 'exec') {
                for (const item of body.input) {
                    if (item.type === 'function_call_output') headlessResults.set(item.call_id, JSON.stringify(item.output));
                }
            }
            let action = actions.shift();
            if (action === 'wake') {
                const message = body.input.filter(i => i.role === 'user').at(-1);
                const text = message.content.map(c => c.text).join('');
                const plugin = owners.find(name => text.includes('[' + name + ']'));
                if (combined) assert.ok(plugin, text);
                const id = /\[event (e\d+);/.exec(text)?.[1];
                assert.ok(id, text);
                const namespace = full ? ns('mcp-events') : /(mcp__\w+)\.get_event/.exec(text)?.[1];
                assert.ok(namespace, text);
                action = { namespace, name: 'get_event', arguments: { id, ...(combined && { plugin }) } };
            }
            assert.notEqual(action, undefined, 'unexpected model turn');
            const id = String(++seq);
            const item = action ? { type: 'function_call', namespace: action.namespace, name: action.name,
                arguments: JSON.stringify(action.arguments), call_id: 'call_' + id, id: 'fc_' + id, status: 'completed' }
                : { type: 'message', id: 'msg_' + id, role: 'assistant', content: [{ type: 'output_text', text: 'Done.', annotations: [] }], status: 'completed' };
            const response = { id: 'resp_' + id, status: 'completed', output: [item], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } };
            const events = [{ type: 'response.created', response: { id: response.id, status: 'in_progress', output: [] } },
                { type: 'response.output_item.added', output_index: 0, item }, { type: 'response.output_item.done', output_index: 0, item },
                { type: 'response.completed', response }];
            res.writeHead(200, { 'content-type': 'text/event-stream' });
            res.end(events.map(e => 'data: ' + JSON.stringify(e) + '\n\n').join(''));
        } catch (e) { error = e; res.writeHead(500).end(); }
    });
    const port = await listen(model);
    const options = ['-c', 'model="local-events"', '-c', 'model_provider="fixture"',
        '-c', `model_providers.fixture={name="Fixture",base_url="http://127.0.0.1:${port}/v1",wire_api="responses",requires_openai_auth=false,stream_max_retries=0,request_max_retries=0}`,
        '-c', 'check_for_update_on_startup=false',
        ...(stock ? ['-c', 'features.hooks=false', '-c', 'features.mcp_tool_list_changed=false', '-c', 'thread_unload_delay_secs=0'] : [])];
    if (label === 'exec') {
        try {
            const proc = spawn('codex', ['exec', '--skip-git-repo-check', ...options, 'List ticket events.'], {
                cwd: dir, env, stdio: 'ignore', timeout: 30000, killSignal: 'SIGKILL'
            });
            const [code] = await once(proc, 'close');
            if (error) throw error;
            assert.equal(code, 0);
            assert.deepEqual(actions, []);
            assert.match(headlessResults.get('call_1') ?? '', /Events is off for alpha-kit/);
            assert.match(headlessResults.get('call_2') ?? '', /beta-kit/);
            assert.equal(existsSync(join(home, 'bundled-events/alpha-kit@local-events/choice')), false);
            console.log('codex exec left alpha-kit off and saved no answer');
        } finally {
            model.closeAllConnections();
            await new Promise(resolve => model.close(resolve));
        }
        return;
    }
    const probe = createServer();
    const url = 'ws://127.0.0.1:' + await listen(probe);
    await new Promise(resolve => probe.close(resolve));
    const args = ['app-server', '--listen', url, ...options];
    console.log('codex', ...args);
    const proc = spawn('codex', args, { env: { ...env, ...((stock || label === 'partial') && { MCP_EVENTS_CODEX_BIN: partialCLI }), MCP_EVENTS_OFF: off ? '1' : '0', MCP_EVENTS_CODEX_REMOTE: url, MCP_EVENTS_BATCH_MS: '100' },
        cwd: dir, stdio: ['ignore', 'ignore', 'pipe'] });
    const exited = once(proc, 'close');
    let stderr = '';
    proc.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-3000); });
    let socket;
    const until = async (check, what) => {
        const end = Date.now() + 30000;
        while (Date.now() < end) {
            if (error) throw error;
            if (proc.exitCode !== null) throw new Error(stderr);
            if (await check()) return;
            await delay(75);
        }
        throw new Error('Timed out waiting for ' + what + '\n' + stderr);
    };
    try {
        await until(async () => {
            const ws = new WebSocket(url);
            const open = await new Promise(r => { ws.onopen = () => r(true); ws.onerror = () => r(false); });
            if (open) socket = ws;
            return open;
        }, 'app-server');
        const pending = new Map(), calls = [], approvals = [];
        let done = 0, counter = 0, questions = 0;
        const closedThreads = new Set();
        const readyServers = new Set();
        const send = msg => socket.send(JSON.stringify(msg));
        const rpc = (method, params) => {
            const id = ++counter;
            send({ id, method, params });
            return new Promise((r, reject) => {
                const timer = setTimeout(() => reject(new Error(method + ' timed out')), 15000);
                pending.set(id, msg => { clearTimeout(timer); msg.error ? reject(new Error(JSON.stringify(msg.error))) : r(msg.result); });
            });
        };
        socket.onmessage = ({ data }) => {
            const m = JSON.parse(data);
            if (m.method === 'mcpServer/startupStatus/updated' && m.params.status === 'ready') readyServers.add(m.params.name);
            if (m.method === 'thread/closed') closedThreads.add(m.params.threadId);
            if (m.method === 'hook/completed' && m.params.run.status !== 'completed') error = Error(JSON.stringify(m.params.run));
            if (m.method === 'mcpServer/elicitation/request') {
                if (m.params.requestedSchema?.properties?.decision) {
                    questions++;
                    assert.equal(m.params.serverName, owners[0] + '-events');
                    assert.ok(m.params.message.includes(owners[0]));
                    const decision = m.params.requestedSchema.properties.decision;
                    assert.deepEqual(decision.enumNames ?? decision.oneOf.map(c => c.title), ['Not now', 'Turn on']);
                    send({ id: m.id, result: prompt === 'cancel' ? { action: 'cancel', content: null, _meta: null } :
                        { action: 'accept', content: { decision: prompt }, _meta: null } });
                    return;
                }
                const meta = m.params._meta;
                const allow = owners.includes(meta.tool_params?.server) && m.params.serverName === serverFor(meta.tool_params.server) && meta.tool_name === 'watch_event';
                if (allow) approvals.push(m.params.serverName);
                send({ id: m.id, result: { action: allow ? 'accept' : 'decline', content: allow ? {} : null, _meta: null } });
            } else if (pending.has(m.id) && !m.method) { pending.get(m.id)(m); pending.delete(m.id); }
            else if (m.method === 'turn/completed') done++;
            else if (m.method === 'item/completed' && m.params.item.type === 'mcpToolCall') calls.push(m.params.item);
        };
        await rpc('initialize', { clientInfo: { name: 'events-check', version: '1' }, capabilities: { experimentalApi: true } });
        send({ method: 'initialized', params: {} });
        if (label === 'bundled') {
            const { data } = await rpc('hooks/list', { cwds: [dir] });
            const hooks = data[0].hooks;
            assert.deepEqual(hooks.map(h => h.server).sort(), owners.map(o => o + '-events'), JSON.stringify(data));
            const value = {};
            for (const hook of hooks) {
                assert.equal(hook.tool, 'events_session_start');
                value[hook.key] = { trusted_hash: hook.currentHash };
            }
            await rpc('config/batchWrite', { edits: [{ keyPath: 'hooks.state', value, mergeStrategy: 'upsert' }] });
        }
        const { thread } = await rpc('thread/start', { cwd: dir, approvalPolicy: 'on-request', approvalsReviewer: 'user', sandbox: 'read-only' });
        // The partial-inventory fixture adds a CLI wrapper to each lookup.
        // Exercise its election once both optional servers have reached Codex.
        if (stock || label === 'partial') await until(() => names.every(name => readyServers.has(name)), 'partial inventory helpers');
        await rpc('turn/start', { threadId: thread.id, input: [{ type: 'text', text: 'List ticket events and set the requested fixture watches.', text_elements: [] }], turnTrigger: label === 'unattended' ? 'exec' : 'user' });
        await until(() => done === 1, 'the first turn');
        assert.equal(questions, prompt ? 1 : 0);
        for (const name of names) {
            const result = calls.find(c => c.tool === 'list_event_types' && c.server === name)?.result;
            const content = result?.content[0].text;
            assert.ok(content, JSON.stringify(calls));
            if (label === 'bundled') {
                assert.match(result.content[1].text, /To turn it off, run node ".+\/helper\.js" --choice off\.$/);
            }
            if (stock && name === owners[1] + '-events') {
                assert.match(content, /already served.*alpha-kit-events/);
                console.log(label, name, 'defers to alpha-kit-events');
                continue;
            }
            if (quiet && name === owners[0] + '-events') {
                assert.match(content, /Events is off for alpha-kit/);
                console.log(label, name, 'stayed off');
                continue;
            }
            const servers = JSON.parse(content.slice(content.indexOf('\n') + 1)).servers.map(s => s.server).sort();
            assert.deepEqual(servers, full ? [...owners, 'personal'].sort() : combined ? owners : [name.slice(0, -7)], content);
            console.log(label, name, 'lists', servers.join(', '));
        }
        if (watches) {
            assert.deepEqual(approvals, owners.map(serverFor));
            for (const [i, owner] of owners.entries()) {
                actions.push('wake', null);
                await delay(350);
                const ticket = label + '-' + owner;
                appendFileSync(join(dir, owner + '.feed'), JSON.stringify({ name: 'ticket.created', eventId: ticket,
                    timestamp: new Date().toISOString(), data: { title: ticket } }) + '\n');
                await until(() => done === i + 2, 'wake from ' + owner);
                const get = calls.at(-1);
                assert.equal(get.tool, 'get_event');
                assert.equal(get.server, serverFor(owner));
                assert.equal(get.arguments.id, full ? 'e' + (i + 1) : 'e1');
                assert.ok(get.result.content[0].text.includes('"title": "' + ticket + '"'));
                assert.ok(existsSync(join(home, full ? 'mcp-events' : 'bundled-events/' + owner + '@local-events', 'threads', thread.id, 'watches.json')));
                console.log(label, get.server, get.arguments.id, ticket);
            }
        }
        if (stock) {
            const claims = id => readdirSync(join(home, 'events-claims')).filter(key => key.startsWith(id + '.'));
            const firstClaims = claims(thread.id);
            assert.equal(firstClaims.length, 2);
            const { thread: other } = await rpc('thread/start', { cwd: dir, approvalPolicy: 'on-request', sandbox: 'read-only' });
            const oldCount = calls.length, oldTurns = done;
            for (const name of names) actions.push({ namespace: ns(name), name: 'list_event_types', arguments: {} });
            actions.push(null);
            await rpc('turn/start', { threadId: other.id, input: [{ type: 'text', text: 'List ticket events.', text_elements: [] }] });
            await until(() => done === oldTurns + 1, 'the second open thread');
            const [primary, backup] = calls.slice(oldCount);
            const catalog = primary.result.content[0].text;
            assert.deepEqual(JSON.parse(catalog.slice(catalog.indexOf('\n') + 1)).servers.map(s => s.server).sort(), owners);
            assert.match(backup.result.content[0].text, /already served.*alpha-kit-events/);
            assert.equal(claims(other.id).length, 2);
            assert.equal((await rpc('thread/unsubscribe', { threadId: other.id })).status, 'unsubscribed');
            await until(() => closedThreads.has(other.id), 'Codex thread/closed');
            await until(() => claims(other.id).length === 0, 'claim release on thread unload');
            assert.deepEqual(claims(thread.id), firstClaims);
            console.log('Unloading one of two threads releases only its claims.');
        }
        assert.deepEqual(actions, []);
        assert.doesNotMatch(stderr, /(?:MCP client for|failed to start MCP server).*?(?:alpha-kit|beta-kit)-events/i);
        if (off) {
            assert.deepEqual(calls, []);
            console.log(label, 'no Events tools');
        }
    } finally {
        socket?.close();
        proc.kill('SIGTERM');
        const kill = setTimeout(() => proc.kill('SIGKILL'), 3000);
        await exited;
        clearTimeout(kill);
        model.closeAllConnections();
        await new Promise(resolve => model.close(resolve));
    }
}

const publisher = createServer(async (req, res) => {
    if (req.method !== 'POST') return res.writeHead(405).end();
    if (req.headers['x-team'] !== 'tickets') return res.writeHead(401).end();
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { id, method, params } = JSON.parse(Buffer.concat(chunks).toString());
    if (id === undefined) return res.writeHead(202).end();
    const capabilities = { tools: {}, extensions: { 'io.modelcontextprotocol/events': {} } };
    let result;
    if (method === 'server/discover') result = { resultType: 'complete', supportedVersions: ['2026-07-28'], capabilities,
        _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'tickets', version: '1' } }, ttlMs: 0, cacheScope: 'private' };
    if (method === 'initialize') result = { protocolVersion: '2025-11-25', capabilities, serverInfo: { name: 'tickets', version: '1' } };
    if (method === 'tools/list') result = { tools: [] };
    if (method === 'events/list') result = { resultType: 'complete', events: [{ name: 'ticket.created', delivery: ['poll'], description: 'Ticket opened', payloadSchema: { type: 'object' } }] };
    if (method === 'events/poll') {
        const feed = readFileSync(join(dir, owners[1] + '.feed'), 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
        result = { resultType: 'complete', events: feed.slice(Number(params.cursor ?? feed.length)), cursor: String(feed.length), hasMore: false, truncated: false, nextPollMs: 350 };
    }
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
        jsonrpc: '2.0', id, ...(result ? { result } : { error: { code: -32601, message: 'Method not found' } })
    }));
});
try {
    const httpURL = 'http://127.0.0.1:' + await listen(publisher) + '/mcp';
    setup(httpURL);
    console.log(codex('--version').trim());
    codex('plugin', 'marketplace', 'add', market);
    for (const owner of owners) codex('plugin', 'add', owner + '@local-events');
    const remote = JSON.parse(codex('mcp', 'get', owners[1], '--json'));
    assert.equal(remote.name, owners[1]);
    assert.deepEqual(remote.transport, { type: 'streamable_http', url: httpURL, bearer_token_env_var: null,
        http_headers: { 'X-Team': 'tickets' }, env_http_headers: null, http_headers_helper: null });
    await phase('bundled', false, true);
    await phase('partial', false, true);
    await phase('partial-peer', false, true);
    await phase('combined', false, true);
    const personalCalls = readFileSync(join(dir, 'personal.log'), 'utf8');
    assert.ok(personalCalls.includes('initialize'));
    assert.ok(!personalCalls.includes('"method":"events/'));
    codex('plugin', 'add', 'mcp-events@local-events');
    await phase('full', true, true);
    const before = readFileSync(config, 'utf8');
    const after = before.replace(/(\[plugins\."mcp-events@local-events"\]\s+enabled = )true/, '$1false');
    assert.notEqual(before, after);
    writeFileSync(config, after);
    assert.equal(JSON.parse(codex('plugin', 'list', '--json')).installed.find(p => p.name === 'mcp-events').enabled, false);
    await phase('restored', false, false);
    await phase('off', false, false, true);
    const installed = JSON.parse(codex('plugin', 'list', '--json')).installed;
    function setChoice(name, value) {
        const plugin = installed.find(p => p.name === name);
        const root = join(home, 'plugins/cache/local-events', name, plugin.version);
        const { mcpServers } = JSON.parse(readFileSync(join(root, '.mcp.json'), 'utf8'));
        const helper = join(root, mcpServers[name + '-events'].args[0]);
        execFileSync(process.execPath, [helper, '--choice', value], { env, cwd: dir });
    }
    setChoice(owners[0], 'off');
    await phase('refused', false, false);
    setChoice(owners[0], 'on');
    setChoice(owners[1], 'off');
    await phase('default-off', false, false);
    setChoice(owners[1], 'on');
    await phase('restored', false, false);
    setChoice(owners[0], 'reset');
    await phase('exec', false, false);
    await phase('unattended', false, false);
    await phase('refuse', false, false);
    await phase('refused', false, false);
    setChoice(owners[0], 'reset');
    await phase('dismiss', false, false);
    await phase('refused', false, false);
} finally {
    publisher.closeAllConnections();
    await new Promise(resolve => publisher.close(resolve));
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
