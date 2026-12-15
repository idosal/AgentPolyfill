import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { Agent, createServer } from 'node:http';
import { join } from 'node:path';
import { duplexPair } from 'node:stream';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { owner as packageFixture, runtime, setEnv, setup } from '../../../polyfills/events/pi/test/bundle-fixture.ts';
import { registerTasks } from '../../../polyfills/tasks/pi/src/bundled.ts';
import { registerFiles } from '../../../polyfills/files/pi/src/bundled.ts';
import { joinBundle } from '../../../polyfills/events/pi/src/bundled.ts';
import tasks from '../../../polyfills/tasks/pi/src/index.ts';
import events from '../../../polyfills/events/pi/src/index.ts';
import files from '../../../polyfills/files/pi/src/index.ts';
import { createViewer } from '../../../polyfills/apps/pi/index.ts';
import { nativeBridge } from '../../../polyfills/apps/pi/native.mjs';

const fixture = fileURLToPath(new URL('./report-server.mjs', import.meta.url));
test('author probe lists extensions and view metadata without executing a tool', t => {
    const log = join(setup(t), 'probe.log');
    const probe = fileURLToPath(new URL('../../../tools/probe-capabilities.mjs', import.meta.url));
    const result = execFileSync(process.execPath, [probe, 'jobs', '--', process.execPath, fixture, log], {timeout:15000});
    assert.deepEqual(JSON.parse(result), {servers:{jobs:['apps', 'files', 'tasks']}});
    assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n'), ['server/discover', 'tools/list']);
});

for (const bundled of [false, true]) test((bundled ? 'Bundled' : 'Full') + ' Pi reports progress and offers separate file and view choices without replay', async t => {
    const root = setup(t);
    const log = join(root, 'calls.log');
    setEnv(t, 'MCP_FILES_DIR', join(root, 'saved'));
    setEnv(t, 'MCP_FILES_ORIGINS', 'http://127.0.0.1:44005');
    let downloads = 0, prompts = 0, inspect = 0;
    const http = createServer((req, res) => {
        downloads++;
        assert.equal(req.url, '/report?token=private-signature');
        assert.equal(req.headers.authorization, undefined);
        res.writeHead(200, {'Content-Type':'text/plain', 'Content-Length':'6', Connection:'close'});
        res.end('report');
    });
    t.mock.method(Agent.prototype, 'createConnection', options => {
        assert.equal(options.host, '127.0.0.1');
        assert.equal(Number(options.port), 44005);
        const [socket, peer] = duplexPair();
        for (const stream of [socket, peer]) {
            stream.setTimeout = stream.setNoDelay = stream.setKeepAlive = stream.ref = stream.unref = () => stream;
            stream.destroySoon = () => stream.end();
            t.after(() => stream.destroy());
        }
        http.emit('connection', peer);
        return socket;
    });
    const config = {command:process.execPath, args:[fixture,log]};
    const builtin = {name:'mcp__jobs__slow', sourceInfo:{path:'builtin:mcp'}, namespace:{aliases:['jobs']}};
    const r = runtime(root);
    const status = [];
    Object.assign(r.ctx, {mode:'tui', tools:[builtin]});
    Object.assign(r.ctx.ui, {
        setStatus: (_key, message) => status.push(message),
        confirm: async () => { inspect++; return false; },
        select: async (_title, choices) => choices.includes('Save files') && ++prompts === 1 ? 'Skip' : choices.at(-1)
    });
    const pkg = join(root, 'acme');
    const eventPath = packageFixture(root, 'acme');
    const key = createHash('sha256').update('acme\0' + realpathSync(pkg)).digest('hex');
    const entries = {events:eventPath};
    if (bundled) {
        const manifest = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'));
        for (const name of ['tasks', 'files']) {
            manifest.pi.extensions.push('./vendor/' + name + '/bundled.js');
            const dir = join(pkg, 'vendor', name);
            mkdirSync(dir, {recursive:true});
            entries[name] = join(dir, 'bundled.js');
            writeFileSync(entries[name], '');
            writeFileSync(join(dir, 'version.json'), JSON.stringify({name:'mcp-' + name + '-pi', version:'1.0.0'}));
        }
        writeFileSync(join(pkg, 'package.json'), JSON.stringify(manifest));
    }
    const adapters = bundled ? {tasks:registerTasks, files:registerFiles, events:joinBundle} : {tasks, events, files};
    for (const [name, register] of Object.entries(adapters)) {
        const api = r.api(name);
        api.getAllTools = () => [builtin];
        r.seen.set(name, [{name:'jobs', config, extensionPath:join(pkg, 'server.js')}]);
        await register(api, entries[name], '1.0.0');
    }
    const client = {connectionState:'connected', callTool() { assert.fail('tool replayed'); }};
    const owner = {entry:{name:'jobs', scope:'extension', config}, client};
    const bridge = Object.create(nativeBridge);
    bridge.connected(owner, client);
    bridge.catalog(client, [{name:'slow', _meta:{ui:{resourceUri:'ui://demo/report'}}}]);
    const viewer = createViewer(r.api('apps'), bridge, () => ({config, source:'extension', owner:bundled ? key : undefined}), bundled ? 'apps_acme_' : '');
    await r.start();
    viewer.start(r.ctx);
    t.after(async () => { await viewer.dispose(); await r.stop(); });
    async function call(name, args) {
        const tool = r.registrations.get('tasks').find(t => t.name === (bundled ? 'tasks_acme_' : '') + name);
        const result = await tool.execute('test', args, undefined, undefined, r.ctx);
        const text = result.content.map(c => c.text).join('\n');
        assert.ok(!result.isError, text);
        assert.doesNotMatch(text, /private-signature|upstream/);
        return text;
    }
    const started = await call('start_task', {server:'jobs', tool:'slow', arguments:{}});
    const task = started.match(/t-[a-f0-9]{6}/)?.[0];
    assert.ok(task, started);
    assert.ok(status.some(text => text?.includes(task)), JSON.stringify(status));
    await call('get_task', {task});
    const first = await call('get_task_result', {task});
    const id = first.match(bundled ? /apps_acme_open_mcp_app ([a-f0-9]{8})/ : /\/mcp-app ([a-f0-9]{8})/)?.[1];
    assert.ok(id, first);
    assert.equal(prompts, 1, first);
    assert.equal(downloads, 0);
    await viewer.open(r.ctx, undefined, undefined, id);
    assert.equal(inspect, 1);
    r.ctx.tools = [];
    const restricted = await call('get_task_result', {task});
    assert.doesNotMatch(restricted, /open_mcp_app|mcp-app|private-signature/);
    assert.equal(prompts, 1);
    assert.equal(downloads, 0);
    r.ctx.tools = [builtin];
    const second = await call('get_task_result', {task});
    assert.ok(second.includes(id), second);
    const saved = second.match(/- saved: "([^"]+)"/)?.[1];
    assert.ok(saved, second);
    assert.equal(readFileSync(saved, 'utf8'), 'report');
    assert.ok((await call('get_task_result', {task})).includes(id));
    assert.equal(prompts, 2);
    assert.equal(downloads, 1);
    assert.equal(status.at(-1), undefined);
    assert.equal(readFileSync(log,'utf8').split('\n').filter(x => x === 'tools/call').length, 1);
});
