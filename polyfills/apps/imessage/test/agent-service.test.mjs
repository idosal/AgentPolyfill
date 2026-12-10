import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { agentRequest } from '../agent-client.mjs';

test(
    'an invocation and its original MCP connection survive multiple native opens',
    { timeout: 20000 },
    async (t) => {
        const dir = await mkdtemp(join(tmpdir(), 'imsg-agent-'));
        const socket = join(dir, 'agent.sock'),
            trace = join(dir, 'wire'),
            config = join(dir, 'service.json');
        const chatId = 'iMessage;-;+18885551212';
        const capture = join(dir, 'provider.jsonl');
        const server = {
            command: process.execPath,
            args: [fileURLToPath(new URL('agent-fixture.mjs', import.meta.url)), trace],
        };
        let child;
        async function stop() {
            if (child && child.exitCode === null && child.signalCode === null) {
                const done = once(child, 'exit');
                child.kill('SIGTERM');
                await done;
            }
        }
        t.after(async () => {
            await stop();
            await rm(dir, { recursive: true, force: true });
        });
        async function start(policy = {}, native = false) {
            await writeFile(
                config,
                JSON.stringify({
                    socket,
                    chatId,
                    serverName: 'counter',
                    ...(native && { nativeDelivery:'gateway', blooio: { channelId: 'ch_fixture', teamId: 'ABCDE12345', bundleId: 'test.counter.extension' } }),
                    mcpServers: { counter: { ...server, ...policy } },
                }),
            );
            child = spawn(
                process.execPath,
                [...(native ? ['--import', fileURLToPath(new URL('capture-bubble.mjs', import.meta.url))] : []),
                    fileURLToPath(new URL('../agent-service.mjs', import.meta.url)), config],
                { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env,
                    ...(native && { BLOOIO_API_KEY: 'fixture-only', MCP_BUBBLE_CAPTURE: capture }) } },
            );
            const lines = createInterface({ input: child.stdout });
            for await (const line of lines) if (line === 'Messages gateway ready.') return new URL((await agentRequest(socket,'/owner-pairing-link',{chatId})).url);
            throw Error('Service failed to start');
        }
        const pair = await start();
        const get = (path, key) =>
            fetch(new URL(path, pair), { headers: key ? { Authorization: 'Bearer ' + key } : {} });
        const key = pair.hash.slice(1);
        const { tools } = await agentRequest(socket, '/catalog', {});
        assert.deepEqual(
            tools.map((t) => t.name),
            ['create', 'plain'],
        );
        const request = {
            chatId,
            tool: 'create',
            descriptor: tools[0],
            args: { a: 1, b: 2 },
            callId: 'fixture:original',
            agentSession: 'claude:local-test',
        };
        const invoke = (data) => agentRequest(socket, '/invoke', data);
        await assert.rejects(invoke({ ...request, chatId: 'different' }));
        await assert.rejects(invoke({ ...request, descriptor: { ...tools[0], description: 'changed' } }));
        assert.equal((await get('/inbox')).status, 403);
        const replies = await Promise.all([invoke(request), invoke({ ...request, args: { b: 2, a: 1 } })]);
        assert.deepEqual(replies[0], replies[1]);
        assert.deepEqual(replies[0].result, { content: [{ type: 'text', text: 'call 1' }], isError: false });
        await assert.rejects(invoke({ ...request, args: { a: 9 } }));
        const { id, label } = replies[0].invocation;
        assert.deepEqual((await (await get('/inbox', key)).json()).items, [{ id, title: label }]);
        const preview = '/v/' + id + '/preview';
        assert.equal((await get(preview)).status, 403);
        assert.deepEqual(await (await get(preview, key)).json(), {caption:label, subcaption:'create'});
        const open = '/v/' + id + '/open';
        assert.equal((await get(open, 'bad')).status, 403);
        const first = await (await get(open, key)).json();
        const second = await (await get(open, key)).json();
        assert.deepEqual(first, second);
        const view = new URL(first.url);
        const rpc = (path, data, destination = view, token = destination.hash.slice(1)) =>
            fetch(new URL('.' + path, destination), {
                method: 'POST',
                headers: {
                    Authorization: 'Bearer ' + token,
                    Origin: destination.origin,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(data),
            });
        const session = await (await rpc('/session', {})).json();
        assert.equal(session.paired, true);
        assert.equal(session.prefersBorder, true);
        assert.deepEqual(session.csp, {});
        const latest = (agentSession = request.agentSession) => agentRequest(socket, '/model-context', {chatId, agentSession});
        assert.deepEqual(session.capabilities.updateModelContext, {text:{}, structuredContent:{}});
        for (const note of ['first', 'current'])
            assert.equal((await rpc('/context', {params:{content:[{type:'text', text:note}]}})).status, 200);
        assert.equal((await latest()).context.content[0].text, 'current');
        assert.deepEqual(await latest('hermes:another-agent'), {context:null});
        await assert.rejects(agentRequest(socket, '/model-context', {chatId:'another-chat', agentSession:request.agentSession}));
        assert.equal((await rpc('/context', {params:{content:[{type:'image', data:'image'}]}})).status, 400);
        const guest = new URL((await (await rpc('/share', {})).json()).url);
        assert.equal((await (await rpc('/session', {}, guest)).json()).capabilities.updateModelContext, undefined);
        assert.equal((await rpc('/context', {params:{}}, guest)).status, 403);
        assert.deepEqual(session.args, request.args);
        assert.equal(session.result._meta.private, 'view-only');
        const ticket = await (
            await rpc('/rpc', { method: 'tools/call', params: { name: 'read-back', arguments: {} } })
        ).json();
        const result = await (await rpc('/decision', { ticket: ticket.ticket, allow: true })).json();
        assert.equal(result.structuredContent.pid, session.result.structuredContent.pid);
        assert.equal(result.content[0].text, 'call 2');
        const newer = await invoke({ ...request, args: { a: 27 }, callId: 'fixture:another' });
        assert.notEqual(newer.invocation.id, id);
        const address = await (await get('/v/' + newer.invocation.id + '/open', key)).json();
        const other = new URL(address.url);
        assert.equal((await rpc('/session', {}, other, view.hash.slice(1))).status, 403);
        const newerSession = await (await rpc('/session', {}, other)).json();
        assert.deepEqual(newerSession.args, { a: 27 });
        assert.equal(newerSession.result.content[0].text, 'call 3');
        assert.deepEqual((await (await rpc('/session', {})).json()).result, session.result);
        const plain = await invoke({
            ...request,
            tool: 'plain',
            descriptor: tools[1],
            callId: 'fixture:plain',
        });
        assert.ok(plain.result.structuredContent);
        assert.ok(!plain.result._meta);
        assert.ok(!plain.invocation);
        await stop();
        await start({ allowedHashes: [] });
        await assert.rejects(invoke(request));
        await assert.rejects(invoke({ ...request, callId: 'fixture:blocked' }));
        const wire = (await readFile(trace, 'utf8')).trim().split('\n').map(JSON.parse);
        assert.deepEqual(
            wire.filter((r) => r.method === 'tools/call').map((r) => r.name),
            ['create', 'read-back', 'create', 'plain'],
        );
        assert.equal(wire.filter((r) => r.method === 'resources/read').length, 3);
        assert.ok(
            wire.findIndex((r) => r.method === 'resources/read') <
                wire.findIndex((r) => r.method === 'tools/call'),
        );

        await stop();
        const nativePair = await start({}, true);
        const turn = 'hermes:event-1';
        const app = { ...request, turn, callId: 'native-1' };
        const firstApp = await invoke(app);
        const nextApp = await invoke({ ...app, callId: 'native-2' });
        assert.equal((await invoke(app)).invocation.id, firstApp.invocation.id);
        await assert.rejects(invoke({ ...app, turn: 'hermes:other' }));
        const reply = (values) => agentRequest(socket, '/reply', { chatId, turn, text: 'My final reply', ...values });
        const {ids} = await agentRequest(socket, '/prepare-reply', {chatId, turn});
        assert.deepEqual(ids, [firstApp.invocation.id, nextApp.invocation.id]);
        await assert.rejects(reply({turn: 'claude:other', prepared: ids}));
        await assert.rejects(reply({ chatId: 'other' }));
        assert.deepEqual(await reply({ turn: 'claude:other' }), { handled: false });
        const outcomes = await Promise.all([reply({}), reply({})]);
        assert.deepEqual(outcomes, Array(2).fill({ handled: true, status: 'submitted' }));
        assert.deepEqual(await reply({ text: 'A separate follow-up.' }), { handled: false });
        const payloads = (await readFile(capture, 'utf8')).trim().split('\n').map(JSON.parse);
        assert.deepEqual(payloads.map(row => row.imessage_app.subcaption), ['create', 'create']);
        assert.deepEqual(new Map(payloads.map(({ imessage_app: { url, caption } }) =>
            [new URL(url).pathname.split('/').pop(), caption])), new Map([
                [firstApp.invocation.id, firstApp.invocation.label], [nextApp.invocation.id, 'My final reply'],
            ]));
        assert.equal(payloads.length, 2);
        const savedPreview = new URL('/v/' + nextApp.invocation.id + '/preview', nativePair);
        assert.equal((await fetch(savedPreview, {headers: {Authorization: 'Bearer ' + key}})).status, 403);
        const saved = await fetch(savedPreview, {headers: {Authorization: 'Bearer ' + nativePair.hash.slice(1)}});
        assert.deepEqual(await saved.json(), { caption: 'My final reply', subcaption: 'create' });
        const after = (await readFile(trace, 'utf8')).trim().split('\n').map(JSON.parse);
        assert.equal(after.filter((r) => r.method === 'tools/call').length, 6);

        const racing = { ...app, turn: 'claude:pending', callId: 'slow', args: {waitForRelease: true} };
        const pending = invoke(racing);
        for (let i = 0; i < 100; i++) {
            const rows = (await readFile(trace, 'utf8')).trim().split('\n').map(JSON.parse);
            if (rows.filter(r => r.method === 'tools/call').length === 7) break;
            await delay(10);
        }
        const earlyReply = reply({turn: racing.turn, text: 'Here is the result.'});
        await delay(50);
        await writeFile(trace + '.release', '');
        const savedApp = await pending;
        assert.deepEqual(await earlyReply, {handled: true, status: 'submitted'});
        const cards = (await readFile(capture, 'utf8')).trim().split('\n').map(JSON.parse);
        assert.equal(cards.length, 3);
        assert.equal(cards.at(-1).imessage_app.url.split('/').at(-1), savedApp.invocation.id);
    },
);

for (const routing of ['loopback', 'wildcard proxy']) test(
    routing + ': each declared blob view and live preview is bound to one invocation', async t => {
    const dir = await mkdtemp(join(tmpdir(), 'imsg-frames-'));
    const socket = join(dir, 'agent.sock'), config = join(dir, 'service.json');
    const chatId = 'iMessage;-;+18885551212';
    let endpoints;
    if (routing === 'wildcard proxy') {
        const reserve = http.createServer().listen(0, '127.0.0.1');
        await once(reserve, 'listening');
        endpoints = {view:{origin:'https://views.example.test', port:reserve.address().port, invocationSubdomains:true}};
        await new Promise(resolve => reserve.close(resolve));
    }
    await writeFile(config, JSON.stringify({socket, chatId, serverName:'test', approvedDomains:['blob:'], endpoints,
        nativeDelivery:'gateway', sendblue:{fromNumber:'+12025550102', teamId:'ABCDE12345', bundleId:'test.counter.extension'},
        mcpServers:{test:{command:process.execPath, args:[
            fileURLToPath(new URL('agent-fixture.mjs', import.meta.url)), join(dir, 'trace'), '--blob-view',
        ]}}}));
    const child = spawn(process.execPath, ['agent-service.mjs', config], {
        cwd:fileURLToPath(new URL('../', import.meta.url)), stdio:['ignore','pipe','ignore'],
        env:{...process.env, SENDBLUE_API_KEY_ID:'fixture', SENDBLUE_API_SECRET_KEY:'fixture'},
    });
    t.after(async () => {
        if (child.exitCode === null && child.signalCode === null) {
            const done = once(child, 'exit'); child.kill(); await done;
        }
        await rm(dir, {recursive:true, force:true});
    });
    let pair;
    for await (const line of createInterface({input:child.stdout})) if (line === 'Messages gateway ready.') { pair = new URL((await agentRequest(socket,'/owner-pairing-link',{chatId})).url); break; }
    assert.ok(pair);
    const headers = {authorization:'Bearer ' + pair.hash.slice(1)};
    const {tools} = await agentRequest(socket, '/catalog', {});
    async function open(n) {
        const {invocation:{id}} = await agentRequest(socket, '/invoke', {chatId, turn:'t', tool:'create',
            args:{}, callId:'frame-' + n, descriptor:tools[0]});
        const root = pair.origin + '/v/' + id;
        const {url, mirrorKey} = await (await fetch(root + '/open', {headers})).json();
        const owner = new URL(url);
        const {proxy} = await (await fetch(root + '/session', {method:'POST', body:'{}',
            headers:{authorization:'Bearer ' + owner.hash.slice(1), origin:pair.origin, 'content-type':'application/json'}})).json();
        const proxyPage = await (await fetch(proxy)).text();
        assert.equal((proxyPage.match(/<iframe\b/gi) ?? []).length, 1, 'proxy embeds only the original app');
        const view = new URL(JSON.parse('[' + proxyPage.split(')(').at(-1).replace(')</script>','') + ']')[1]);
        return {root, view, mirrorKey, proxy:new URL(proxy)};
    }
    const a = await open(1), b = await open(2);
    assert.notEqual(a.view.origin, b.view.origin);
    async function getView(url) {
        if (!endpoints) return fetch(url);
        // Model the documented reverse proxy preserving the public request Host.
        return new Promise((resolve, reject) => {
            http.get({host:'127.0.0.1', port:endpoints.view.port, path:url.pathname, headers:{host:url.host}}, res => {
                res.resume();
                resolve({status:res.statusCode, headers:new Headers(res.headers)});
            }).on('error', reject);
        });
    }
    const response = await getView(a.view);
    assert.equal(response.status, 200);
    const csp = response.headers.get('content-security-policy');
    assert.ok(csp.includes('frame-src blob:'));
    assert.ok(csp.endsWith('frame-ancestors ' + a.proxy.origin + ' ' + pair.origin + ' ' + a.view.origin));
    assert.ok(!csp.includes('unsafe-eval'));
    assert.equal((await getView(new URL(a.view.pathname, b.view))).status, 404);
    if (endpoints) {
        assert.match(a.view.hostname, /^[a-f0-9]{48}\.views\.example\.test$/);
        assert.equal((await getView(new URL(a.view.pathname, endpoints.view.origin))).status, 404);
    }
    const before = await fetch(a.root + '/preview', {headers});
    assert.ok((await before.json()).live);
    const tag = before.headers.get('etag');
    const read = () => fetch(a.root + '/preview', {headers:{...headers,'if-none-match':tag}});
    assert.equal((await read()).status, 304);
    // A one-pixel, eight-bit JPEG.
    const sample = await readFile(new URL('preview-pixel.jpg', import.meta.url));
    const put = (key, overrides = {}, data = sample) => fetch(a.root + '/preview-frame', {method:'PUT', body:data,
        headers:{...headers, 'x-preview-key':key, 'content-type':'image/jpeg', ...overrides}});
    assert.equal((await put(b.mirrorKey)).status, 403);
    assert.equal((await put(a.mirrorKey, {authorization:'Bearer wrong'})).status, 403);
    assert.equal((await put(a.mirrorKey, {origin:a.view.origin})).status, 403);
    assert.equal((await put(a.mirrorKey, {}, Buffer.alloc(1))).status, 400);
    assert.equal((await put(a.mirrorKey)).status, 200);
    assert.equal((await put(a.mirrorKey)).status, 429);
    const after = await read();
    assert.notEqual(after.headers.get('etag'), tag);
    const updated = await after.json();
    assert.equal(updated.image.data, sample.toString('base64'));
    assert.ok(updated.mirrored);
    assert.equal((await (await fetch(b.root + '/preview', {headers})).json()).image, undefined);
    const trace = (await readFile(join(dir,'trace'),'utf8')).trim().split('\n').map(JSON.parse);
    assert.equal(trace.filter(record => record.method === 'tools/call').length, 2);
});

test('a shared app opens while guest catalog requests require an owner grant', async () => {
    const {serveView} = await import('../serve-view.mjs');
    const {Readable} = await import('node:stream');
    const roles = Object.fromEntries(['host','view','proxy'].map(role => [role,{origin:'https://' + role + '.test'}]));
    const app = {html:'<p>Shared result</p>', tool:{name:'open'}, args:{amount:1}, result:{content:[]},
        csp:{}, capabilities:{serverResources:{},serverTools:{}}, revisions:{}, close:async () => {}};
    const calls = [], reviews = [];
    let allowed = false;
    const view = serveView({...app, list(method) {calls.push(method); return {};}}, 'fixture', roles, {
        reviewGuest(method) { reviews.push(method); return allowed; },
    });
    async function post(url, path, body = {}) {
        const req = Readable.from([Buffer.from(JSON.stringify(body))]);
        Object.assign(req, {method:'POST', url:path, headers:{host:url.host, origin:url.origin,
            authorization:'Bearer ' + url.hash.slice(1), 'content-type':'application/json'}});
        const res = {setHeader() {}, writeHead(status) {this.status=status;}, end(bytes) {this.body=JSON.parse(bytes);}};
        await view.handle('host',req,res);
        return res;
    }
    const owner = new URL(view.url);
    const guest = new URL((await post(owner,'/share')).body.url);
    const session = await post(guest,'/session');
    assert.equal(session.status, 200);
    for (const field of ['html','tool','args','result']) assert.deepEqual(session.body[field], app[field]);
    for (const method of ['resources/list','resources/templates/list','tools/list'])
        assert.equal((await post(guest,'/rpc',{method})).status, 403);
    assert.deepEqual(calls, []);
    assert.equal((await post(owner,'/rpc',{method:'tools/list'})).status, 200);
    allowed = true;
    assert.equal((await post(guest,'/rpc',{method:'resources/list'})).status, 200);
    assert.deepEqual(calls, ['tools/list','resources/list']);
    assert.deepEqual(reviews, ['resources/list','resources/templates/list','tools/list','resources/list']);
    await view.close();
});

test('revocation during a resource read prevents upstream tool dispatch', {timeout:15000}, async t => {
    const dir = await mkdtemp(join(tmpdir(),'imsg-revoke-'));
    const trace = join(dir,'upstream'), socket = join(dir,'broker.sock'), config = join(dir,'service.json');
    const fixture = fileURLToPath(new URL('agent-fixture.mjs',import.meta.url));
    const server = (...args) => ({command:process.execPath,args:[fixture,...args]});
    const chatId = 'iMessage;-;+18885551212';
    await writeFile(config, JSON.stringify({socket,chatId,serverName:'fixture',
        mcpServers:{fixture:server(trace,'--pause-read')},
        blooio:{channelId:'ch_fixture',teamId:'ABCDE12345',bundleId:'test.counter.extension'},
        portableChannel:{host:'pi',channel:server(join(dir,'channel'))}}));
    const child = spawn(process.execPath,[fileURLToPath(new URL('../agent-service.mjs',import.meta.url)),config],
        {stdio:['ignore','pipe','pipe'],env:{...process.env,BLOOIO_API_KEY:'fixture-only'}});
    t.after(async () => {
        if (child.exitCode === null && child.signalCode === null) {
            const done = once(child,'exit');
            child.kill();
            await done;
        }
        await rm(dir,{recursive:true,force:true});
    });
    let code;
    for await (const line of createInterface({input:child.stdout})) {
        if (line.startsWith('One-use agent pairing code: ')) {code = line.split(' ').at(-1); break;}
    }
    assert.ok(code);
    const client = {host:'pi',scope:'fixture'};
    const request = (action, args = {}) => agentRequest(socket, '/portable/' + action, {...client,...args});
    const {grant} = await request('pair',{code});
    const {message} = await request('receive',{grant});
    assert.ok(message);
    const {tools} = await request('catalog');
    const descriptor = tools.find(tool => tool.name === 'create');
    const operation = request('invoke',{grant,message,tool:'create',args:{},descriptor});
    const rejected = assert.rejects(operation);
    const methods = async () => (await readFile(trace,'utf8')).trim().split('\n').map(line => JSON.parse(line).method);
    for (let n = 0; n < 200 && !(await methods()).includes('resources/read'); n++) await delay(10);
    assert.ok((await methods()).includes('resources/read'));
    await request('disconnect',{grant});
    await writeFile(trace + '.release','');
    await rejected;
    assert.ok(!(await methods()).includes('tools/call'));
});

test('retained owner pairing is available only through explicit local setup and stays out of startup logs', async t => {
    const dir = await mkdtemp(join(tmpdir(),'imsg-owner-'));
    t.after(() => rm(dir,{recursive:true,force:true}));
    const config = join(dir,'service.json'), chatId = 'iMessage;-;fixture';
    const script = fileURLToPath(new URL('../agent-service.mjs',import.meta.url));
    await writeFile(config,JSON.stringify({socket:join(dir,'broker.sock'),chatId,serverName:'fixture',
        mcpServers:{fixture:{command:'unused'}},resultRetention:{hours:1,keyEnv:'TEST_OWNER_KEY'}}));
    async function startAndPair() {
        const broker = spawn(process.execPath,[script,config],{env:{...process.env,TEST_OWNER_KEY:'11'.repeat(32)}});
        let log = '';
        for (const stream of [broker.stdout,broker.stderr]) stream.on('data',chunk => { log += chunk; });
        try {
            const [ready] = await once(createInterface({input:broker.stdout}),'line');
            assert.equal(ready,'Messages gateway ready.');
            const {stdout} = await promisify(execFile)(process.execPath,[script,config,'--print-pairing-link']);
            const link = new URL(stdout.trim());
            assert.equal(link.pathname,'/pair');
            assert.match(link.hash,/^#[A-Za-z0-9_-]{43}$/);
            const response = await fetch(new URL('/inbox',link),{headers:{authorization:'Bearer '+link.hash.slice(1)}});
            assert.equal(response.status,200);
            assert.equal((await fetch(new URL('/owner-pairing-link',link),{method:'POST'})).status,404);
            return link.href;
        } finally {
            const ended=once(broker,'exit');
            broker.kill();
            await ended;
            assert.doesNotMatch(log,/\/pair#|[A-Za-z0-9_-]{43}/);
        }
    }
    assert.equal(await startAndPair(),await startAndPair());
});
