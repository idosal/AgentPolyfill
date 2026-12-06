// Inspect the registered tools and answer one transfer through OpenCode's own RPC, without a model turn.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { waitFor, World } from '../../../../tools/opencode/harness.ts';
import { ORDERS, serveFiles } from '../../codex/test/fixture-files-server.mjs';
import { digest, install, names, namespace, repo } from './copy-fixture.ts';

const owner = 'acme-deploys';
const prefix = namespace(owner) + '_';
const fixture = await serveFiles();
const dir = mkdtempSync(join(tmpdir(), 'opencode-files-copy-'));
try {
    const server = { type: 'remote' as const, url: fixture.url, oauth: false as const };
    const source = `
        export default { id: '${owner}', async setup(ctx) {
            const declaration = await ctx.mcp.transform(e => e.set('shop', ${JSON.stringify(server)}));
            const method = { input: { type: 'object' }, output: { type: 'object' }, errors: {} };
            const probe = await ctx.rpc.register({
                id: 'files-fixture', methods: { inventory: method, list: method, transfer: method }, events: {}
            }, {
                async inventory() { return { version: ctx.app.version, ids: (await ctx.tool.list()).map(t => t.id) }; },
                list: input => execute('list_servers', {}, input),
                transfer: input => execute('call_tool', { server: 'shop', tool: 'export_orders', arguments: { note: 'October' } }, input)
            });
            async function execute(name, args, { sessionID }) {
                const tool = (await ctx.tool.list()).find(t => t.id === '${prefix}' + name);
                return tool.execute(args, { sessionID, messageID: 'msg_fixture', id: 'fixture', agent: 'build',
                    progress: async () => {}, signal: AbortSignal.timeout(15000) });
            }
            return async () => { await probe.dispose(); await declaration.dispose(); };
        } };
    `;
    const installed = install(dir, owner, source, ['events', 'files']);
    for (const full of [false, true]) {
        const world = new World({
            plugins: full ? [installed, join(repo, 'polyfills/files/opencode/plugin')] : [installed],
            mcp: { personal: server }, permissions: [{ action: 'shop_export_orders', resource: '*', effect: 'ask' }],
            env: { OPENCODE_DB: ':memory:', OPENCODE_DISABLE_FFF: '1', OPENCODE_DISABLE_FILEWATCHER: '1',
                BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0', HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: 'localhost,127.0.0.1' }
        });
        const location = '?location[directory]=' + encodeURIComponent(world.project);
        const rpc = async <T>(method: string, input: object) =>
            (await world.api<{ output: T }>('POST', '/api/rpc/' + method + location, { input })).output;
        try {
            await world.start();
            const sessionID = await world.createSession();
            await world.api('GET', '/api/skill' + location);
            const data = await waitFor(async () => {
                const inventory = await rpc<{ ids: string[]; version: string }>('files-fixture/inventory', {});
                if (inventory.ids.includes('shop_export_orders') && inventory.ids.includes(full ? 'mcp_files_call_file_tool' : prefix + 'call_tool')) return inventory;
            }, 15000, 'Files tool inventory');
            assert.deepEqual(data.ids.filter(id => id.startsWith(prefix)).sort(), full ? [] : names.map(n => prefix + n).sort());
            assert.equal(data.ids.filter(id => id.startsWith('mcp_files_')).length, full ? 3 : 0);
            assert.equal(data.ids.filter(id => id.startsWith('events_' + digest(owner).slice(0, 20) + '_')).length, 6);
            if (!full) {
                const listed = await rpc<{ content: string }>('files-fixture/list', { sessionID });
                assert.match(listed.content, /^- shop: tools: .*export_orders/m);
                assert.doesNotMatch(listed.content, /personal|vendor\/events/);

                const dialog = 'files-' + digest(owner).slice(0, 20) + '-dialog/';
                const transfer = rpc<{ content: string }>('files-fixture/transfer', { sessionID });
                // The RPC caller and the simulated frontend run together against the same real session.
                const [, result] = await Promise.all([(async () => {
                    const ticket = await waitFor(async () => (await rpc<{ ticket?: string }>(dialog + 'pending', { sessionID })).ticket, 10000, 'transfer question');
                    const question = await rpc<{ message: string; proof: string }>(dialog + 'question', { sessionID, ticket });
                    assert.match(question.message, /"note": "October"/);
                    assert.equal(fixture.calls().length, 0);
                    await rpc(dialog + 'reply', { sessionID, ticket, proof: question.proof, action: 'accept' });
                    const permission = await waitFor(async () => (await world.permissions(sessionID))[0], 10000, 'server tool permission');
                    assert.equal(permission.action, 'shop_export_orders');
                    assert.equal(fixture.calls().length, 0);
                    await world.reply(sessionID, permission.id, 'once');
                })(), transfer]);
                const path = /^- saved: "([^"]+)"/m.exec(result.content)?.[1];
                assert.ok(path && path.startsWith(join(world.env.XDG_DATA_HOME!, 'opencode/mcp-files/bundled/owners', digest(owner), 'downloads') + sep), result.content);
                assert.equal(readFileSync(path, 'utf8'), ORDERS);
                assert.equal(fixture.calls().length, 1);
            }
            assert.deepEqual(world.llmRequests(), []);
            console.log(`OpenCode ${data.version}: ${full ? '3 full Files tools, 0 copy tools' : '3 bundled Files tools, only shop listed, 1 approved transfer'}, 6 Events tools, 0 model calls.`);
        } catch (error) {
            console.error(world.log().slice(-4000));
            throw error;
        } finally { await world.stop(); }
    }
} finally {
    fixture.close();
    rmSync(dir, { recursive: true, force: true });
}
