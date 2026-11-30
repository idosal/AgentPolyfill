import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';

test('installing a publisher changes discover_skills without changing the Grok connector definition',
    { skip: process.platform !== 'darwin', timeout: 20000 }, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'grok-contract-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const server = join(dir, 'muse/plugin/dist/server.mjs');
    const registry = join(dir, 'grok-bot/owner-login/registry.mjs');
    const profile = join(dir, 'profile.json');
    const roster = join(dir, 'connected');
    const secret = randomBytes(32).toString('hex');
    await mkdir(dirname(server), { recursive:true });
    await mkdir(dirname(registry), { recursive:true });
    await copyFile(new URL('../../polyfills/skills/muse/plugin/dist/server.mjs', import.meta.url), server);
    await writeFile(profile, '{"sources":{}}');
    // Only the owner registry is substituted. The released MCP server runs as installed.
    // The simulated publisher challenges every request, so the test needs no third-party login.
    await writeFile(registry, [
        "import { existsSync } from 'node:fs';",
        "export async function openOwnerRegistry() {",
        "  const labels = () => existsSync(process.env.TEST_ROSTER) ? ['test'] : [];",
        "  return { labels, discoveredLabels: labels, title: () => 'Test publisher', resource: () => 'https://publisher.example/mcp?login',",
        "    identity: () => 'test-connection', signal: () => undefined, catalogOrigin: () => undefined,",
        "    fetch: async () => new Response(null, { status:401, headers:{'WWW-Authenticate':'Bearer'} }),",
        "    connectorKey: process.env.TEST_KEY, close() {} };",
        "}"
    ].join('\n'));
    const proc = spawn(process.execPath, [server, '--http', '--owner-approval', '--grok-owner-login',
        '--config', profile, '--follow-grok', 'test-observer'], {
        env: { ...process.env, PORT:'0', TEST_KEY:secret, TEST_ROSTER:roster, AGENTPOLYFILL_GROK_COMPANION:'1', AGENTPOLYFILL_GROK_CAPABILITY_TRACE:'1' }, stdio:['pipe','pipe','pipe']
    });
    const exited = once(proc, 'close');
    let diagnostic = '';
    proc.stderr.on('data', chunk => { diagnostic += chunk.toString(); });
    const statuses = createInterface({ input:proc.stdout })[Symbol.asyncIterator]();
    async function status() {
        proc.stdin.write('status\n');
        const message = JSON.parse((await statuses.next()).value);
        assert.equal(message.event, 'publisher-status');
        return message.publishers;
    }
    try {
        const lines = createInterface({input:proc.stderr});
        let endpoint;
        for await (const line of lines) {
            const port = line.match(/Listening on 127\.0\.0\.1:(\d+)/)?.[1];
            if (port) { endpoint = 'http://127.0.0.1:' + port + '/mcp'; break; }
        }
        assert.ok(endpoint, 'reader listened');
        async function rpc(method, params) {
            const response = await fetch(endpoint, {method:'POST', headers:{
                'content-type':'application/json', authorization:'Bearer ' + secret
            }, body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}), signal:AbortSignal.timeout(3000)});
            const reply = await response.json();
            assert.ok(reply.result, reply.error?.message);
            return reply.result;
        }
        const init = {protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'test',version:'1'}};
        const definition = async () => [await rpc('initialize', init), await rpc('tools/list', {})];
        const discover = async () => JSON.parse((await rpc('tools/call',
            {name:'discover_skills',arguments:{}})).content[0].text);
        const installed = await definition();
        assert.deepEqual(await status(), []);
        assert.equal((await discover())[0].status, 'unbound');
        await rpc('initialize', {...init, capabilities:{elicitation:{form:{},url:{}}, private:'do-not-record'}});
        await rpc('tools/list', {_meta:{'io.modelcontextprotocol/clientCapabilities':{elicitation:{url:{}}}}});
        await writeFile(roster, 'connected');
        assert.deepEqual(await definition(), installed);
        assert.deepEqual(await status(), [{title:'Test publisher', host:'publisher.example',
            error:'This publisher requires authorization on the reader connection.'}]);
        assert.deepEqual(await discover(), [{source:'test',error:'This publisher requires authorization on the reader connection.'}]);
        assert.ok(!diagnostic.includes(secret) && !diagnostic.includes('do-not-record'));
        const observed = diagnostic.split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line));
        assert.ok(observed.some(r => r.method === 'initialize' && r.form && r.url));
        assert.ok(observed.some(r => r.method === 'tools/list' && !r.form && r.url));
        assert.ok(observed.every(r => Object.keys(r).sort().join(',') === 'event,form,method,url,version'));
    } finally {
        proc.kill();
        await exited;
    }
});
