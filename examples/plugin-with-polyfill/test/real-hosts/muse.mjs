import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { command, owner, repo, short, tools } from './common.mjs';
import { withRpc } from './rpc.mjs';
export const takeover = 'files';
const expected = { ...tools, events: [...tools.events, 'list_events', 'wait_for_event', 'prepare_watch', 'read_notice', 'stop_watch'],
    tasks: ['cancel_task', 'check_task', 'list_task_tools', 'reply_to_task_choice', 'reply_to_task_text', 'run_task'], ard: ['ard_copy_discover'] };
export function prepare(c) {
    c.validate(() => command(c.bin, ['plugins', 'validate', c.installed]));
    command(c.bin, ['plugins', 'install', c.installed]); command(c.bin, ['plugins', 'approve', owner]);
    if (!c.auto) console.log('Muse ARD serves discovery only.');
}
export async function inspect(c, full) {
    if (full) {
        command(c.bin, ['plugins', 'install', join(repo, 'polyfills/files/muse/plugin')]); command(c.bin, ['plugins', 'approve', 'mcp-files']);
    }
    await withRpc(c, ['serve', '--provider', 'echo', '--trust-workspace', '--disable-shell'], async rpc => {
        // Muse validates UUIDv7 command IDs. Give each phase a distinct command.
        const commandId = '01936a6d-52e4-7000-8000-00000000000' + ({ bundled: 1, takeover: 2, recovery: 3 })[c.phase];
        const { session } = await rpc('session/start', { commandId, workspaceRoot: c.root });
        let rows = [];
        const names = name => rows.find(s => s.name === name)?.tools ?? [];
        const key = f => `plugin:${owner}:${short(f)}-copy`;
        const deadline = Date.now() + 25000;
        do {
            ({ servers: rows } = await rpc('mcpServer/readInventory', { sessionId: session.sessionId, includeTools: true }));
            if (c.families.every(f => (full && f === takeover ? names('plugin:mcp-files:files') : names(key(f))).length)) break;
            await delay(200);
        } while (Date.now() < deadline);
        c.unique('server', rows.map(s => s.name)); c.unique('tool', rows.flatMap(s => (s.tools ?? []).map(n => s.name + '/' + n)));
        for (const r of rows) if (r.error || /failed|error/i.test(r.state)) c.problem(JSON.stringify(r));
        for (const f of c.families) c.family(f, names(key(f)), full && f === takeover ? [] : expected[f]);
        if (!full && names('plugin:mcp-files:files').length) c.problem('full Files tools remained after removal');
        if (full) c.full(takeover, names('plugin:mcp-files:files'), expected.files);
        if (c.auto) {
            let skills = [];
            do {
                skills = JSON.parse(command(c.bin, ['skills', 'list', '--json'])).skills.map(skill => skill.name);
                if (skills.some(s => s.startsWith('skills-copy:plugin:' + owner + ':feed:'))) break;
                await delay(250);
            } while (Date.now() < deadline);
            c.expect('native skill listing', skills.filter(s => s.startsWith('skills-copy:plugin:' + owner + ':feed:')).join('\n'), /planting/);
        }
    });
}

export function restore(c) {
    command(c.bin, ['plugins', 'remove', 'mcp-files']);
}
