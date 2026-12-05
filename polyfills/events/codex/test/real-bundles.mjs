// Signed-out Codex app-server with a local Responses endpoint and two Events publishers.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { appendFileSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
const env = { PATH: process.env.PATH, HOME: dir, CODEX_HOME: home, TMPDIR: dir, GIT_ALLOW_PROTOCOL: 'file',
    XDG_CACHE_HOME: join(dir, 'cache'), XDG_CONFIG_HOME: join(dir, 'config'), XDG_DATA_HOME: join(dir, 'data'),
    DISABLE_AUTOUPDATER: '1', HTTPS_PROXY: 'http://127.0.0.1:1', HTTP_PROXY: 'http://127.0.0.1:1', NO_PROXY: '127.0.0.1,localhost' };
const config = join(home, 'config.toml');
const fixture = resolve(root, '../claude-code/test/fixture-events-server.ts');
const ns = name => 'mcp__' + name.replaceAll('-', '_');
const json = (path, value) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, JSON.stringify(value)); };
function codex(...args) {
    console.log('codex', ...args);
    return execFileSync('codex', args, { env, cwd: dir, encoding: 'utf8', timeout: 20000 });
}

function setup() {
    mkdirSync(home);
    writeFileSync(config, '[mcp_servers.personal]\ncommand = "node"\nargs = [' + JSON.stringify(fixture) + ']\n[mcp_servers.personal.env]\nFIXTURE_UPSTREAM = ' + JSON.stringify(join(dir, 'personal.feed')) + '\nFIXTURE_LOG = ' + JSON.stringify(join(dir, 'personal.log')) + '\n');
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
        cpSync(join(root, 'plugin/dist'), join(plugin, folder), { recursive: true });
        copyFileSync(join(root, 'plugin/THIRD_PARTY_LICENSES.txt'), join(plugin, folder, 'THIRD_PARTY_LICENSES.txt'));
        copyFileSync(resolve(root, '../../../LICENSE'), join(plugin, folder, 'LICENSE'));
        copyFileSync(fixture, join(plugin, 'tickets.mts'));
        writeFileSync(join(dir, name + '.feed'), '');
        const prefix = name.toUpperCase().replaceAll('-', '_') + '_EVENTS_';
        const entry = JSON.parse(template.replaceAll('alpha-kit', name).replaceAll('ALPHA_KIT_EVENTS_', prefix).replace('./lib/events/', './' + folder + '/'));
        json(join(plugin, '.mcp.json'), { mcpServers: {
            [name]: { command: 'node', args: ['./tickets.mts'], cwd: '.', env: { FIXTURE_UPSTREAM: join(dir, name + '.feed') } },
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
    const names = off ? [] : full ? ['mcp-events'] : owners.map(o => o + '-events');
    const serverFor = owner => full ? 'mcp-events' : owner + '-events';
    const actions = names.map(name => ({ namespace: ns(name), name: 'list_event_types', arguments: {} }));
    if (watches) for (const owner of owners) actions.push({ namespace: ns(serverFor(owner)), name: 'watch_event', arguments: { server: owner, event: 'ticket.created' } });
    actions.push(null);
    let seq = 0;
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
            assert.deepEqual(tools.map(t => t.name).sort(), names.map(ns).sort());
            for (const t of tools) assert.equal(t.tools.length, 6);
            let action = actions.shift();
            if (action === 'wake') {
                const message = body.input.filter(i => i.role === 'user').at(-1);
                const text = message.content.map(c => c.text).join('');
                const id = /\[event (e\d+);/.exec(text)?.[1];
                assert.ok(id, text);
                const namespace = full ? ns('mcp-events') : /(mcp__\w+)\.get_event/.exec(text)?.[1];
                assert.ok(namespace, text);
                action = { namespace, name: 'get_event', arguments: { id } };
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
    const probe = createServer();
    const url = 'ws://127.0.0.1:' + await listen(probe);
    await new Promise(resolve => probe.close(resolve));
    const args = ['app-server', '--listen', url, '-c', 'model="local-events"', '-c', 'model_provider="fixture"',
        '-c', `model_providers.fixture={name="Fixture",base_url="http://127.0.0.1:${port}/v1",wire_api="responses",requires_openai_auth=false,stream_max_retries=0,request_max_retries=0}`,
        '-c', 'check_for_update_on_startup=false'];
    console.log('codex', ...args);
    const proc = spawn('codex', args, { env: { ...env, MCP_EVENTS_OFF: off ? '1' : '0', MCP_EVENTS_CODEX_REMOTE: url, MCP_EVENTS_BATCH_MS: '100' },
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
        let done = 0, counter = 0;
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
            if (m.method === 'mcpServer/elicitation/request') {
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
        const { thread } = await rpc('thread/start', { cwd: dir, approvalPolicy: 'on-request', approvalsReviewer: 'user', sandbox: 'read-only' });
        await rpc('turn/start', { threadId: thread.id, input: [{ type: 'text', text: 'List ticket events and set the requested fixture watches.', text_elements: [] }], turnTrigger: 'user' });
        await until(() => done === 1, 'the first turn');
        for (const name of names) {
            const result = calls.find(c => c.tool === 'list_event_types' && c.server === name)?.result;
            const content = result?.content[0].text;
            assert.ok(content, JSON.stringify(calls));
            const servers = JSON.parse(content.slice(content.indexOf('\n') + 1)).servers.map(s => s.server).sort();
            assert.deepEqual(servers, full ? [...owners, 'personal'].sort() : [name.slice(0, -7)]);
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
        assert.deepEqual(actions, []);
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

try {
    setup();
    console.log(codex('--version').trim());
    codex('plugin', 'marketplace', 'add', market);
    for (const owner of owners) codex('plugin', 'add', owner + '@local-events');
    await phase('bundled', false, true);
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
} finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
