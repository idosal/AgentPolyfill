import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, cpSync, existsSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { directory, owner, setEnv } from './bundle-fixture.ts';
import { Pi, waitFor } from './pi-rpc.ts';
import { EXTENSION, FIXTURE } from './world.ts';

// Pi gives two installations of a scoped package distinct labels. The first
// installation serves both. Only the second installation declares a relay.
function packages(t: TestContext, relay: string) {
    const root = directory(t);
    const name = '@scope/alerts';
    const upstream = join(root, 'updates');
    writeFileSync(upstream, '');
    function install(server: string, settings?: object) {
        const parent = join(root, server);
        const entry = owner(parent, name, settings);
        copyFileSync(join(dirname(EXTENSION), 'bundled.js'), entry);
        const pkg = realpathSync(join(parent, name));
        const id = createHash('sha256').update(name + '\0' + pkg).digest('hex').slice(0, 16);
        const config = { command: process.execPath, args: ['--no-warnings', FIXTURE], env: { FIXTURE_UPSTREAM: upstream, FIXTURE_ALLOW_HTTP: '1' } };
        writeFileSync(join(pkg, 'server.js'), 'export default pi => pi.registerMcpServer(' + JSON.stringify(server) + ', ' + JSON.stringify(config) + ')');
        return { pkg, label: name + '@' + id, id };
    }
    const alpha = install('alpha'), beta = install('beta', { relays: [relay] });
    const prefix = 'events__scope_alerts_' + alpha.id + '_';
    const watchTool = prefix + 'watch_event';
    const pi = new Pi({
        cwd: root, extensions: [alpha.pkg, beta.pkg], answer: q => q.method === 'confirm',
        rules: [
            { when: '^alpha$', call: { name: watchTool, args: { plugin: alpha.label, server: 'alpha', event: 'deploy.finished' } } },
            { when: '^beta (.+)$', call: { name: watchTool, args: { plugin: beta.label, server: 'beta', event: '$1' } } },
            { when: '^read deploy$', call: { name: prefix + 'recent_events', args: { plugin: beta.label } } },
        ],
        env: {
            MCP_EVENTS_DEV: '1', MCP_EVENTS_RELAY: '', MCP_EVENTS_RELAY_URL: '', MCP_EVENTS_PUBLIC_URL: '',
            MCP_EVENTS_RELAY_FILE: join(root, 'no-user-relay'), MCP_EVENTS_PLUGIN_RELAY_URL: 'http://127.0.0.1:1',
            MCP_EVENTS_PLUGIN_RELAY_FOR: 'inherited', MCP_EVENTS_BATCH_MS: '50',
        },
    });
    async function watch(prompt: string) {
        const count = pi.toolResults(watchTool).length;
        await pi.prompt(prompt);
        const results = pi.toolResults(watchTool);
        assert.equal(results.length, count + 1, 'Pi ran the combined watch tool');
        return results[count]!;
    }
    return { pi, watch, beta: beta.label, upstream };
}

test('a combined copy uses each owner’s relay settings and exact Pi label', async t => {
    const denied = createServer((_req, res) => { res.writeHead(403); res.end(); });
    await new Promise<void>((resolve, reject) => denied.once('error', reject).listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise<void>(resolve => denied.close(() => resolve())));
    const address = denied.address();
    assert.ok(address && typeof address === 'object');
    const origin = 'http://127.0.0.1:' + address.port;
    const { pi, watch, beta } = packages(t, origin);
    try {
        await pi.ready();
        const missing = await watch('alpha');
        assert.ok(missing.isError);
        assert.match(missing.text, /none is set up/);
        const configured = await watch('beta deploy.finished');
        assert.ok(configured.isError);
        assert.ok(configured.text.includes(`the relay at ${origin}, which the ${beta} plugin chose, refused a mailbox`), configured.text);
    } finally { await pi.stop(); }
});

const relaySource = fileURLToPath(new URL('../../claude-code/mod/relay/', import.meta.url));
test('Pi receives a webhook-only event through the relay named by its declaring plugin', {
    skip: !existsSync(join(relaySource, 'node_modules/wrangler')) && 'requires the local Workers relay test dependencies',
}, async t => {
    // The harness keeps Workers state beside its sources. Run it in the test directory.
    const local = join(directory(t), 'relay');
    for (const file of ['package.json', 'wrangler.jsonc', 'src', 'test/harness.ts']) {
        cpSync(join(relaySource, file), join(local, file), { recursive: true });
    }
    symlinkSync(realpathSync(join(relaySource, 'node_modules')), join(local, 'node_modules'), 'junction');
    setEnv(t, 'CLOUDFLARE_CF_FETCH_ENABLED', 'false');
    const { startRelay } = await import(pathToFileURL(join(local, 'test/harness.ts')).href);
    const relay = await startRelay({ OPEN_RELAY: '1' });
    try {
        const { pi, watch, beta, upstream } = packages(t, relay.origin);
        try {
            await pi.ready();
            const push = await watch('beta ticket.created');
            assert.equal(push.isError, false, push.text);
            assert.match(push.text, /by push/);
            const hook = await watch('beta deploy.finished');
            assert.equal(hook.isError, false, hook.text);
            assert.ok(hook.text.includes(`by webhook, through the relay the ${beta} plugin set up`), hook.text);
            assert.ok(hook.text.includes(`Whoever runs that relay for ${beta} can read`), hook.text);
            const beforeDelivery = pi.records.length;
            appendFileSync(upstream, JSON.stringify({ eventId: 'deploy-1', name: 'deploy.finished', timestamp: new Date().toISOString(), data: { service: 'pi-relay-check' } }) + '\n');
            await waitFor(() => pi.messages('custom').some(m => String(m.content).includes('[' + beta + ']') && String(m.content).includes('deploy.finished')), 15000, 'the declaring plugin’s relayed event');
            await waitFor(() => pi.records.slice(beforeDelivery).some(r => r.type === 'agent_settled'));
            await pi.prompt('read deploy');
            const delivered = pi.toolResults().at(-1)!;
            assert.equal(delivered.isError, false, delivered.text);
            assert.match(delivered.text, /pi-relay-check/);
        } finally { await pi.stop(); }
    } finally { await relay.stop(); }
});
