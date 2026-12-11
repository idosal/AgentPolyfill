import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema, ReadResourceRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createMobileGateway } from '../gateway.mjs';
import { mobileConfig } from '../config.mjs';

const publisherPath = new URL('./publisher.mjs',import.meta.url).pathname;
const token = 'fixture-connector-token-at-least-32-characters';
const env = {AGENTPOLYFILL_TOKEN:token, MOBILE_KEY:'4a'.repeat(32)};
const auth = {Authorization:'Bearer ' + token};

async function listen(server) {
    await new Promise((resolve,reject) => server.listen(0,'127.0.0.1',resolve).once('error',reject));
    return 'http://127.0.0.1:' + server.address().port;
}

async function fixture(t,{retention = false, preview = false, ...options} = {}) {
    const dir = await mkdtemp(join(tmpdir(),'mobile-gateway-'));
    const trace = join(dir,'trace.jsonl');
    await appendFile(trace,'');
    const frontends = [createServer(),createServer(),createServer()];
    const [host,proxy,view] = await Promise.all(frontends.map(listen));
    const settings = {host,proxy,view,preview,adapter:'dot',servers:{
        demo:{command:process.execPath,args:[publisherPath,trace],tools:['open','broken','edit','peek','model'],autoReadOnlyTools:['peek']},
    },...(retention && {retention:{hours:6,keyEnv:'MOBILE_KEY',file:join(dir,'capture.sqlite')}})};
    let gateway, mcp, transport;
    async function restart() {
        if (mcp) await mcp.close();
        if (gateway) await gateway.close();
        gateway = await createMobileGateway(settings,{env,...options});
        for (const server of frontends) {
            server.removeAllListeners('request');
            // Each listener preserves the original browser Host header.
            server.on('request',(req,res) => gateway.server.emit('request',req,res));
        }
        mcp = new Client({name:'mobile wire test',version:'1'});
        transport = new StreamableHTTPClientTransport(new URL(host + '/mcp'),{requestInit:{headers:auth}});
        await mcp.connect(transport);
    }
    t.after(async () => {
        await mcp?.close();
        await gateway?.close();
        for (const server of frontends) server.closeAllConnections();
        await Promise.all(frontends.map(server => new Promise(resolve => server.close(resolve))));
        await rm(dir,{recursive:true,force:true});
    });
    await restart();
    const post = (path,data,bearer,origin = host) => fetch(host + path,{method:'POST',
        headers:{Origin:origin,'Content-Type':'application/json',...(bearer && {Authorization:'Bearer ' + bearer})},
        body:JSON.stringify(data)});
    return {host,proxy,view,settings,restart,post,
        call:(name,args) => mcp.callTool({name,arguments:args}),
        catalog:() => mcp.listTools(),
        sessionId:() => transport.sessionId,
        trace:async () => (await readFile(trace,'utf8')).trim().split('\n').filter(Boolean).map(line => JSON.parse(line)),

    };
}
const secret = result => new URL(result.structuredContent.url).hash.slice(1);
const ok = async (res,status = 200) => {
    assert.equal(res.status,status,await res.clone().text());
    return res.json();
};

test('Streamable HTTP authenticates, filters model visibility, prefetches before dispatch and refuses duplicate request IDs', async t => {
    const f = await fixture(t);
    assert.equal((await fetch(f.host + '/mcp')).status,401);
    assert.equal((await fetch(f.host + '/mcp',{headers:{...auth,Origin:'https://foreign.example'}})).status,403);
    const {tools} = await f.catalog();
    assert.deepEqual(tools.map(tool => tool.name),['demo__open','demo__broken','demo__model','reopen_app','get_app_context']);
    assert.equal(tools[0]._meta,undefined);
    assert.equal(tools[0].outputSchema,undefined);
    assert.equal((await f.call('demo__edit',{})).isError,true);
    assert.equal((await f.call('demo__hidden',{})).isError,true);
    assert.equal((await f.call('demo__broken',{})).isError,true);

    const args = {original:['value',42]};
    const headers = {...auth,'Content-Type':'application/json','Accept':'application/json, text/event-stream',
        'MCP-Session-Id':f.sessionId()};
    const call = {jsonrpc:'2.0',id:'one call',method:'tools/call',params:{name:'demo__open',arguments:args}};
    const request = (body = call) => fetch(f.host + '/mcp',{method:'POST',headers,body:JSON.stringify(body)});
    assert.equal((await request([call,call])).status,400);
    const replies = await Promise.all([request(),request()]);
    const [success,replay] = replies.sort((a,b) => a.status - b.status);
    assert.equal(replay.status,409);
    const {result} = await ok(success);
    assert.deepEqual(result.content[0],{type:'text',text:'public result'});
    assert.equal(result.content.length,2);
    assert.equal(result._meta,undefined);

    const trace = await f.trace();
    assert.equal(trace.filter(item => item.call).length,1);
    assert.deepEqual(trace.slice(-2),[{read:'ui://fixture/mobile'},{call:'open',args}]);
    const negotiated = trace.find(item => item.initialize).initialize;
    assert.deepEqual(negotiated.extensions['io.modelcontextprotocol/ui'],{mimeTypes:['text/html;profile=mcp-app']});
    const plain = await f.call('demo__model',{});
    assert.deepEqual(plain.structuredContent,{private:'saved result'});
    assert.equal(plain._meta,undefined);
});

test('fragment claim is one-time, expires, and gates all three origins and the exact reviewed CSP', async t => {
    let time = 0;
    const f = await fixture(t,{now:() => time,claimMs:100,browserMs:200});
    const result = await f.call('demo__open',{source:'reviewed'});
    const url = new URL(result.structuredContent.url);
    assert.equal(url.pathname,'/app');
    assert.equal(url.search,'');
    assert.match(url.hash,/^#[\w-]{43}$/);
    const start = await fetch(url);
    for (const header of ['set-cookie','access-control-allow-origin','location']) assert.equal(start.headers.get(header),null);
    assert.equal(start.headers.get('referrer-policy'),'no-referrer');
    assert.equal(start.headers.get('cache-control'),'no-store');
    assert.equal(start.headers.get('x-content-type-options'),'nosniff');
    assert.equal(start.headers.get('x-frame-options'),'DENY');
    assert.match(start.headers.get('content-security-policy'),/frame-ancestors 'none'/);
    assert.equal((await f.post('/claim',{secret:secret(result)},null,'https://foreign.example')).status,403);
    const claims = await Promise.all([f.post('/claim',{secret:secret(result)}),f.post('/claim',{secret:secret(result)})]);
    const [valid,invalid] = claims.sort((a,b) => a.status - b.status);
    assert.equal(invalid.status,403);
    const claimed = await ok(valid);
    assert.notEqual(claimed.bearer,secret(result));
    assert.equal(claimed.result,undefined);
    assert.equal((await f.post('/mount',{external:true},secret(result))).status,403);
    assert.equal((await f.post('/mount',{external:true},claimed.bearer,'https://foreign.example')).status,403);
    const mounted = await ok(await f.post('/mount',{external:true},claimed.bearer));
    assert.deepEqual(mounted.args,{source:'reviewed'});
    assert.deepEqual(mounted.result._meta,{private:'for app only'});
    assert.equal(claimed.sha256,createHash('sha256').update(mounted.html).digest('hex'));
    const proxy = await fetch(mounted.proxy);
    const iframePath = new URL(mounted.proxy).pathname;
    const view = await fetch(f.view + iframePath);
    assert.equal(await view.text(),mounted.html);
    const p = proxy.headers.get('content-security-policy'), v = view.headers.get('content-security-policy');
    assert.ok(p.includes('frame-src ' + f.view));
    assert.ok(p.includes('frame-ancestors ' + f.host));
    assert.ok(v.includes('frame-ancestors ' + f.proxy + ' ' + f.host));
    assert.ok(v.includes("object-src 'none'"));
    assert.ok(v.includes("worker-src 'none'"));
    assert.match(v,/connect-src https:\/\/api\.example;.*frame-src https:\/\/frames\.example; base-uri https:\/\/base\.example/);
    assert.match(view.headers.get('permissions-policy'),/camera=\(\)/);
    assert.equal(view.headers.get('set-cookie'),null);
    assert.equal((await fetch(f.view + '/mcp')).status,404);
    assert.equal((await fetch(f.proxy + '/app')).status,404);
    assert.equal((await f.post('/mount',{external:false},claimed.bearer)).status,409);

    const fresh = await f.call('reopen_app',{id:claimed.id});
    time = 100;
    assert.equal((await f.post('/claim',{secret:secret(fresh)})).status,403);
    const reopened = await f.call('reopen_app',{id:claimed.id});
    const next = await ok(await f.post('/claim',{secret:secret(reopened)}));
    assert.equal((await fetch(mounted.proxy)).status,404);
    assert.equal((await f.post('/mount',{external:false},claimed.bearer)).status,403);
    const offline = await ok(await f.post('/mount',{external:false},next.bearer));
    const offlineView = await fetch(f.view + new URL(offline.proxy).pathname);
    assert.match(offlineView.headers.get('content-security-policy'),/connect-src 'none'; frame-src 'none'; base-uri 'self'/);
    time = 300;
    assert.equal((await fetch(offline.proxy)).status,404);
    assert.equal((await f.trace()).filter(item => item.call === 'open').length,1);
});

test('app visibility, original-session follow-ups, and exactly scoped approval tickets', async t => {
    let time = 0;
    const f = await fixture(t,{now:() => time});
    const original = await f.call('demo__open',{});
    const claimed = await ok(await f.post('/claim',{secret:secret(original)}));
    const bearer = claimed.bearer;
    const offer = (method,params) => f.post('/offer',{method,params},bearer);
    const decide = (ticket,allow) => f.post('/decision',{ticket,allow},bearer);
    const getContext = () => f.call('get_app_context',{id:claimed.id});
    const context = {content:[{type:'text',text:'amend shipment'}],structuredContent:{offered:1}};
    assert.equal((await offer('ui/update-model-context',context)).status,403);
    await ok(await f.post('/mount',{external:false},bearer));
    const list = await ok(await offer('tools/list',{}));
    assert.deepEqual(list.result.tools.map(tool => tool.name),['open','broken','edit','peek']);
    assert.equal((await offer('tools/call',{name:'model',arguments:{}})).status,400);
    assert.equal((await offer('ui/message',{role:'assistant',content:context.content})).status,403);
    assert.equal((await offer('ui/update-model-context',{content:[{type:'image',data:'x',mimeType:'image/png'}]})).status,403);
    const denied = await ok(await offer('ui/update-model-context',context));
    assert.equal((await getContext()).structuredContent,undefined);
    assert.equal((await decide(denied.ticket,false)).status,403);
    assert.equal((await decide(denied.ticket,true)).status,403);
    assert.equal((await getContext()).structuredContent,undefined);
    const approved = await ok(await offer('ui/update-model-context',context));
    const concurrent = await Promise.all([decide(approved.ticket,true),decide(approved.ticket,true)]);
    assert.deepEqual(concurrent.map(res => res.status).sort(),[200,403]);
    assert.deepEqual((await getContext()).structuredContent,{id:claimed.id,method:'ui/update-model-context',...context});
    const expires = await ok(await offer('ui/update-model-context',{structuredContent:{expired:true}}));
    time = 90_000;
    assert.equal((await decide(expires.ticket,true)).status,403);
    const message = {role:'user',content:[{type:'text',text:'Continue from the app'}]};
    const messageTicket = await ok(await offer('ui/message',message));
    await ok(await decide(messageTicket.ticket,true));
    assert.deepEqual((await getContext()).structuredContent,{id:claimed.id,method:'ui/message',...message});

    const write = await ok(await offer('tools/call',{name:'edit',arguments:{write:true}}));
    assert.equal((await f.trace()).some(item => item.call === 'edit'),false);
    assert.equal((await ok(await decide(write.ticket,true))).result.content[0].text,'original connection');
    const read = await ok(await offer('tools/call',{name:'peek'}));
    assert.equal(read.result.content[0].text,'original connection');
    const later = await ok(await offer('tools/call',{name:'edit'}));
    const next = await f.call('reopen_app',{id:claimed.id});
    await ok(await f.post('/claim',{secret:secret(next)}));
    assert.equal((await decide(later.ticket,true)).status,403);
    assert.equal((await f.trace()).filter(item => item.call === 'edit').length,1);
});

test('encrypted result and approved context survive restart and open hours later without replay', async t => {
    let time = 0;
    const f = await fixture(t,{retention:true,now:() => time});
    const args = {secret:'private-input-to-retain'};
    const result = await f.call('demo__open',args);
    const id = result.structuredContent.id;
    const claimed = await ok(await f.post('/claim',{secret:secret(result)}));
    const first = await ok(await f.post('/mount',{external:false},claimed.bearer));
    const context = {structuredContent:{text:'private-approved-context'}};
    const offered = await ok(await f.post('/offer',{method:'ui/update-model-context',params:context},claimed.bearer));
    await ok(await f.post('/decision',{ticket:offered.ticket,allow:true},claimed.bearer));
    time = 4 * 3_600_000;
    await f.restart();
    const bytes = await readFile(f.settings.retention.file);
    for (const value of ['private-input-to-retain','private-saved-view','for app only','private-approved-context',secret(result),claimed.bearer]) {
        assert.equal(bytes.includes(value),false);
    }
    const fresh = await f.call('reopen_app',{id});
    assert.equal((await f.post('/claim',{secret:secret(result)})).status,403);
    const reopened = await ok(await f.post('/claim',{secret:secret(fresh)}));
    const saved = await ok(await f.post('/mount',{external:false},reopened.bearer));
    assert.deepEqual(saved.args,args);
    assert.deepEqual(saved.result,first.result);
    assert.equal(saved.html,first.html);
    assert.deepEqual(saved.capabilities,{});
    assert.equal((await f.post('/offer',{method:'tools/call',params:{name:'edit'}},reopened.bearer)).status,403);
    assert.deepEqual((await f.call('get_app_context',{id})).structuredContent,{id,method:'ui/update-model-context',...context});
    time = 6 * 3_600_000;
    await f.restart();
    assert.equal((await f.call('reopen_app',{id})).isError,true);
    assert.equal((await f.trace()).filter(item => item.call === 'open').length,1);
});

test('production view origins are isolated by capture and require a wildcard TLS namespace', () => {
    const base = {host:'https://apps.example',proxy:'https://proxy.example',
        servers:{demo:{command:'node',tools:['open']} }};
    assert.throws(() => mobileConfig({...base,view:'https://view.example'},env));
    const cfg = mobileConfig({...base,view:'https://{id}.view.example'},env);
    const id = 'a'.repeat(32);
    assert.equal(cfg.viewOrigin(id),'https://' + id + '.view.example');
    assert.equal(cfg.expectedViewHost(id + '.view.example'),true);
    assert.equal(cfg.expectedViewHost(id + '.view.example.evil'),false);
    assert.equal(cfg.expectedViewHost('unknown.view.example'),false);
});

test('upstream Streamable HTTP retains a stateful session for follow-up tools', async t => {
    const connections = new Map(), calls = [];
    const server = createServer((req,res) => {
        const id = req.headers['mcp-session-id'];
        if (id) {
            if (connections.has(id)) return connections.get(id).handleRequest(req,res);
            res.writeHead(404).end();
            return;
        }
        const transport = new StreamableHTTPServerTransport({
            sessionIdGenerator:() => String(connections.size + 1),enableJsonResponse:true,
            onsessioninitialized:id => connections.set(id,transport),
        });
        const publisher = new Server({name:'stateful HTTP',version:'1'},{capabilities:{tools:{},resources:{}}});
        publisher.setRequestHandler(ListToolsRequestSchema,() => ({tools:[
            {name:'open',inputSchema:{type:'object'},_meta:{ui:{resourceUri:'ui://http/app'}}},
            {name:'edit',inputSchema:{type:'object'},_meta:{ui:{visibility:['app']}}},
        ]}));
        publisher.setRequestHandler(ReadResourceRequestSchema,() => ({contents:[
            {uri:'ui://http/app',mimeType:'text/html;profile=mcp-app',text:'<!doctype html><p>HTTP</p>'},
        ]}));
        publisher.setRequestHandler(CallToolRequestSchema,({params}) => {
            calls.push([params.name,transport.sessionId,req.headers.authorization]);
            return {content:[{type:'text',text:'done'}]};
        });
        void publisher.connect(transport).then(() => transport.handleRequest(req,res));
    });
    const upstream = await listen(server);
    t.after(async () => {
        await Promise.all([...connections.values()].map(transport => transport.close()));
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
    });
    const f = await fixture(t);
    f.settings.servers.demo = {url:upstream + '/mcp',headers:{Authorization:'Bearer upstream-fixture'},tools:['open','edit']};
    await f.restart();
    const opening = await f.call('demo__open',{});
    const claimed = await ok(await f.post('/claim',{secret:secret(opening)}));
    await ok(await f.post('/mount',{external:false},claimed.bearer));
    const offered = await ok(await f.post('/offer',{method:'tools/call',params:{name:'edit'}},claimed.bearer));
    await ok(await f.post('/decision',{ticket:offered.ticket,allow:true},claimed.bearer));
    assert.deepEqual(calls,[['open','1','Bearer upstream-fixture'],['edit','1','Bearer upstream-fixture']]);
});

async function mobileBrowser(t, f, launchUrl) {
    const sharedRequire = createRequire(new URL('../../imessage/package.json',import.meta.url));
    const {chromium} = sharedRequire('playwright-core');
    const browser = await chromium.launch({channel:'chrome',chromiumSandbox:true,timeout:10_000});
    t.after(() => browser.close());
    const context = await browser.newContext({viewport:{width:390,height:700},isMobile:true,hasTouch:true,colorScheme:'light'});
    const page = await context.newPage();
    const requests = [];
    page.on('request',request => requests.push(request));
    await page.goto(launchUrl);
    assert.equal(page.url(),f.host + '/app');
    assert.equal(requests.every(request => !request.url().includes('#')),true);
    return {context,page};
}

test('mobile Chromium exercises the real sandbox, theme, fullscreen and user-approved context', {
    skip:!process.env.MOBILE_TEST_CHROME, timeout:45_000,
}, async t => {
    const f = await fixture(t,{preview:true});
    const opening = await f.call('demo__open',{receipt:4});
    const thumbnail = opening.content.find(item => item.type === 'image');
    assert.equal(thumbnail?.mimeType,'image/png');
    const {id,url} = opening.structuredContent;
    const {page,context} = await mobileBrowser(t,f,url);
    const app = page.frameLocator('#view iframe').frameLocator('iframe');
    await page.getByRole('button',{name:'Open without external access'}).click();
    await app.getByText('[{"receipt":4},{"private":"for app only"}]').waitFor();
    assert.equal(await app.locator('body').getAttribute('data-touch'),'true');
    await page.getByRole('button',{name:'Fullscreen',exact:true}).click();
    assert.equal(await page.locator('body').getAttribute('class'),'fullscreen');
    await page.emulateMedia({colorScheme:'dark'});
    await app.locator('body[data-theme=dark]').waitFor();
    await app.getByRole('button',{name:'Propose reply'}).click();
    await page.getByText('context from the sandbox').waitFor();
    assert.equal((await f.call('get_app_context',{id})).structuredContent,undefined);
    await page.getByRole('button',{name:'Decline'}).click();
    await page.getByRole('dialog').waitFor({state:'hidden'});
    assert.equal((await f.call('get_app_context',{id})).structuredContent,undefined);
    await app.getByRole('button',{name:'Propose reply'}).click();
    await page.getByRole('button',{name:'Send back to agent'}).click();
    await page.getByText('Reply saved for your agent.').waitFor();
    assert.deepEqual((await f.call('get_app_context',{id})).structuredContent.content,
        [{type:'text',text:'context from the sandbox'}]);

    await context.route('https://example.com/',route => route.fulfill({body:'external link opened'}));
    await app.getByRole('button',{name:'Propose link'}).click();
    const openLink = page.getByRole('link',{name:'Open link'});
    await openLink.waitFor();
    assert.equal(context.pages().length,1);
    const [popup] = await Promise.all([context.waitForEvent('page'),openLink.click()]);
    await popup.getByText('external link opened').waitFor();
    await popup.close();
    await page.getByRole('button',{name:'Close app'}).click();
    await page.getByText('App closed.',{exact:false}).waitFor();
    assert.equal((await f.trace()).filter(item => item.call === 'open').length,1);
});

test('independent Alpic 0.1.2 MCP Apps conformance in mobile Chromium', {
    skip:!process.env.MOBILE_ALPIC_BIN, timeout:120_000,
}, async t => {
    const f = await fixture(t);
    f.settings.servers.demo = {command:process.execPath,args:[process.env.MOBILE_ALPIC_BIN,'--stdio'],
        tools:['run_conformance','conformance_probe','model_only_probe']};
    await f.restart();
    const launch = await f.call('demo__run_conformance',{});
    assert.ok(launch.structuredContent?.url,JSON.stringify(launch));
    const {page} = await mobileBrowser(t,f,launch.structuredContent.url);
    await page.getByRole('button',{name:'Open with listed access'}).click();
    const sandbox = page.frameLocator('#view iframe');
    const frame = sandbox.frameLocator('iframe');
    const body = frame.locator('body');
    await frame.getByText('Conformance',{exact:false}).first().waitFor();
    const ids = await body.evaluate(() => window.__mcpConformance.listTests().filter(test => !test.manual).map(test => test.id));
    assert.ok(ids.includes('tools/proxy-call'));
    ids.push('security/iframe-sandboxed','context/context-changed');
    const results = [];
    for (const id of ids) {
        await body.evaluate((_,id) => window.__mcpConformance.start({id}),id);
        const deadline = Date.now() + 15_000;
        while (Date.now() < deadline) {
            const poll = await body.evaluate(() => window.__mcpConformance.poll());
            if (poll.state === 'done') {
                results.push(poll.results[0]);
                break;
            }
            const allow = page.getByRole('button',{name:'Allow once'});
            if (id === 'tools/proxy-call' && await allow.isVisible()) await allow.click();
            if (poll.request) {
                let reply;
                if (poll.request.kind === 'resetIsolation') reply = {ok:false,unsupported:true};
                else if (poll.request.kind === 'inspectFrame') {
                    assert.equal(await page.locator('#view iframe').getAttribute('sandbox'),'allow-scripts allow-same-origin');
                    assert.equal(await sandbox.locator('iframe').getAttribute('sandbox'),'allow-scripts allow-same-origin');
                    reply = {ok:true,value:{sandboxed:2}};
                } else if (poll.request.kind === 'toggleTheme') {
                    await page.emulateMedia({colorScheme:poll.request.to});
                    reply = {ok:true};
                } else throw Error('Unexpected host action: ' + poll.request.kind);
                await body.evaluate((_,reply) => window.__mcpConformance.resolve(reply),reply);
            }
            await delay(50);
        }
        assert.equal(results.at(-1)?.id,id,'Timed out waiting for ' + id);
    }
    for (const {status,id,message} of results) t.diagnostic([status,id,message].filter(Boolean).join(' '));
    assert.deepEqual(results.filter(result => result.status !== 'PASS'),[]);
});

test('stdio passthrough exposes the publisher without gateway tools or a capture session', async t => {
    const directory = await mkdtemp(join(tmpdir(),'mobile-passthrough-'));
    const trace = join(directory,'trace.jsonl'), settings = join(directory,'mobile.json');
    await writeFile(settings,JSON.stringify({servers:{demo:{command:process.execPath,args:[publisherPath,trace]}}}));
    const cli = new URL('../gateway.mjs',import.meta.url).pathname;
    const client = new Client({name:'native host',version:'1'});
    t.after(async () => {
        await client.close();
        await rm(directory,{recursive:true,force:true});
    });
    await client.connect(new StdioClientTransport({command:process.execPath,args:[cli,settings,'--stdio-passthrough','demo']}));
    const {tools} = await client.listTools();
    assert.equal(tools[0].name,'open');
    assert.equal(tools[0]._meta.ui.resourceUri,'ui://fixture/mobile');
    assert.equal(tools.some(tool => tool.name === 'reopen_app'),false);
    const result = await client.callTool({name:'open',arguments:{original:true}});
    assert.equal(result._meta.private,'for app only');
    assert.doesNotMatch(await readFile(trace,'utf8'),/"read"/);
});
