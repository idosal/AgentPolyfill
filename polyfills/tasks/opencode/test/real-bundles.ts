// Drive OpenCode's plugin and dialog APIs in a throwaway location. No prompt is submitted.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { World, waitFor } from '../../../../tools/opencode/harness.ts';
import { dialogId, hash, install, jobs, namespace, repo, toolNames } from './copy-fixture.ts';

const dir = mkdtempSync(join(tmpdir(), 'installed-tasks-'));
const owner = 'acme-deploys';
const log = join(dir, 'upstream.jsonl');
try {
    writeFileSync(log, '');
    const root = install(dir, owner, `
        export default { id: 'acme-deploys', async setup(ctx) {
            const servers = await ctx.mcp.transform(e => e.set('jobs', ${JSON.stringify(jobs(log))}));
            const method = { input: { type: 'object' }, output: { type: 'object' }, errors: {} };
            const probe = await ctx.rpc.register({ id: 'task-fixture', methods: { tools: method, run: method }, events: {} }, {
                async tools() { return { version: ctx.app.version, ids: (await ctx.tool.list()).map(t => t.id) }; },
                async run({ tool, args, sessionID }) {
                    const entry = (await ctx.tool.list()).find(t => t.id === tool);
                    return entry.execute(args, { sessionID, messageID: 'msg_fixture', id: 'fixture', agent: 'build',
                        progress: async () => {}, signal: AbortSignal.timeout(15000) });
                }
            });
            return async () => { await probe.dispose(); await servers.dispose(); };
        } }`, ['events', 'tasks']);
    const copy = namespace(owner) + '_';
    for (const full of [false, true]) {
        const world = new World({ plugins: full ? [root, join(repo, 'polyfills/tasks/opencode/plugin')] : [root],
            mcp: { personal: jobs(log) }, env: {
                OPENCODE_DB: ':memory:', OPENCODE_DISABLE_FFF: '1', OPENCODE_DISABLE_FILEWATCHER: '1',
                BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0', HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: 'localhost,127.0.0.1'
            } });
        try {
            await world.start();
            const sessionID = await world.createSession();
            const location = '?location[directory]=' + encodeURIComponent(world.project);
            const rpc = async <T>(method: string, input: object) =>
                (await world.api<{ output: T }>('POST', '/api/rpc/' + method + location, { input })).output;
            await world.api('GET', '/api/skill' + location);
            const expected = toolNames.map(n => (full ? 'mcp_tasks_' : copy) + n);
            const { ids, version } = await waitFor(async () => {
                const info = await rpc<{ ids: string[]; version: string }>('task-fixture/tools', {});
                return info.ids.includes(expected[0]!) && info.ids.includes('jobs_echo') && info;
            }, 15000, 'the installed Tasks tools');
            assert.deepEqual(ids.filter(n => n.startsWith(copy) || n.startsWith('mcp_tasks_')).sort(), expected);
            assert.equal(ids.filter(n => n.startsWith('events_' + hash(owner).slice(0, 20) + '_')).length, 6);
            if (!full) {
                const run = (name: string, args: object) => rpc<{ content: string }>('task-fixture/run', { tool: copy + name, args, sessionID });
                const listed = await run('list_task_servers', {});
                assert.match(listed.content, /^- jobs: offers Tasks/m);
                assert.doesNotMatch(listed.content, /personal|vendor\/events/);
                const dialog = dialogId(owner) + '/';
                for (const action of ['decline', 'accept']) {
                    const [reply] = await Promise.all([run('start_task', { server: 'jobs', tool: 'echo', arguments: { text: 'review this' } }),
                        (async () => {
                            const ticket = await waitFor(async () => (await rpc<{ ticket?: string }>(dialog + 'pending', { sessionID })).ticket, 10000, 'Tasks approval');
                            const question = await rpc<{ proof: string; message: string }>(dialog + 'question', { sessionID, ticket });
                            assert.match(question.message, /jobs[\s\S]*echo[\s\S]*"text": "review this"/);
                            assert.doesNotMatch(readFileSync(log, 'utf8'), /"method":"tools\/call"/);
                            await rpc(dialog + 'reply', { sessionID, ticket, proof: question.proof, action });
                        })()]);
                    assert.match(reply.content, action === 'decline' ? /not to start/ : /answered at once/);
                }
                assert.equal(readFileSync(log, 'utf8').split('\n').filter(l => l.includes('"method":"tools/call"')).length, 1);
            }
            assert.deepEqual(world.llmRequests(), []);
            console.log(`OpenCode ${version}: ${full ? '7 full Tasks tools, 0 bundled' : '7 bundled Tasks tools, only jobs listed, 1 decline and 1 approval'}, 6 Events tools, 0 model calls.`);
        } catch (error) {
            console.error(world.log().slice(-3500));
            throw error;
        } finally { await world.stop(); }
    }
} finally { rmSync(dir, { recursive: true, force: true }); }
