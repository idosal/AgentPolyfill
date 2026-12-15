import { cpSync } from 'node:fs';
import { join } from 'node:path';
import { command, owner, repo, short, tools, write } from './common.mjs';
import { withRpc } from './rpc.mjs';
export const takeover = 'events';
export function prepare(c) {
    write(join(process.env.CODEX_HOME, 'config.toml'), 'check_for_update_on_startup = false\nmodel_provider = "fixture"\n[model_providers.fixture]\nname = "Local"\nbase_url = "http://127.0.0.1:1/v1"\nwire_api = "responses"\nrequires_openai_auth = false\n[analytics]\nenabled = false\n[feedback]\nenabled = false\n');
    cpSync(join(repo, 'polyfills/events/codex/plugin'), join(c.market, 'mcp-events'), { recursive: true });
    write(join(c.market, '.agents/plugins/marketplace.json'), { name: 'local-bundles', plugins: [owner, 'mcp-events'].map(name => ({ name,
        source: { source: 'local', path: './' + name }, category: 'Developer Tools', policy: { installation: 'AVAILABLE' } })) });
    command(c.bin, ['plugin', 'marketplace', 'add', c.market]);
    command(c.bin, ['plugin', 'add', owner + '@local-bundles']);
    if (c.auto) return;
    command(process.execPath, [join(process.env.CODEX_HOME, 'plugins/cache/local-bundles', owner, '1.0.0/lib/ard/helper.js'), '--choice', 'on']);
    console.log('Codex ARD enabled with the installed helper --choice on.');
}
export async function inspect(c, full) {
    if (full) command(c.bin, ['plugin', 'add', 'mcp-events@local-bundles']);
    await withRpc(c, ['app-server'], async rpc => {
        const { thread } = await rpc('thread/start', { cwd: c.root, ephemeral: true, approvalPolicy: 'on-request', sandbox: 'read-only' });
        if (c.auto) {
            const checks = [
                ['events', 'list_event_types', /harvest\.ready/], ['tasks', 'list_task_servers', /feed: offers Tasks/],
                ['files', 'describe_file_tool', /harvest/], ['skills', 'list_skills', /planting/],
            ];
            for (const [family, tool, expected] of checks) {
                const result = await rpc('mcpServer/tool/call', { threadId: thread.id, server: owner + '-' + family, tool, arguments: family === 'files' ? { server: 'feed', tool: 'harvest' } : {} });
                if (result.isError) throw Error(JSON.stringify(result.content));
                c.expect(tool, result.content.map(item => item.text).join('\n'), expected);
            }
            // A guessed app-only action must fail before an approval or publisher call.
            for (const [family, tool] of [['tasks', 'start_task'], ['files', 'call_file_tool']]) {
                const result = await rpc('mcpServer/tool/call', { threadId: thread.id, server: owner + '-' + family, tool,
                    arguments: { server: 'feed', tool: 'refresh_view', arguments: {} } });
                if (!result.isError || !result.content.some(item => item.text?.includes('no tool named refresh_view'))) {
                    throw Error(tool + ' did not reject the app-only action: ' + JSON.stringify(result.content));
                }
                c.note(tool + ' blocked the app-only action');
            }
        }
        const rows = [];
        let cursor;
        do {
            const page = await rpc('mcpServerStatus/list', { threadId: thread.id, cursor });
            rows.push(...page.data); cursor = page.nextCursor;
        } while (cursor);
        c.unique('server', rows.map(r => r.name));
        c.schemas(rows.map(r => r.tools));
        c.unique('tool', rows.flatMap(r => Object.values(r.tools).map(t => 'mcp__' + r.name.replaceAll('-', '_') + '__' + t.name)));
        for (const r of rows) if (r.error) c.problem(JSON.stringify(r));
        const names = name => Object.values(rows.find(r => r.name === name)?.tools ?? {}).map(t => t.name);
        for (const f of c.families) c.family(f, names(owner + '-' + short(f)), full && f === takeover ? [] : tools[f]);
        if (!full && names('mcp-events').length) c.problem('full Events tools remained after removal');
        if (full) c.full(takeover, names('mcp-events'), tools.events);
    });
}

export function restore(c) {
    command(c.bin, ['plugin', 'remove', 'mcp-events@local-bundles']);
}
