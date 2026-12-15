import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, symlinkSync } from 'node:fs';
import { call as filesCall } from '../../../../polyfills/files/antigravity/test/bundle-fixture.mjs';
import { dirname, join } from 'node:path';
import { client, choice } from '../../../../polyfills/ard/antigravity/test/bundle-fixture.mjs';
import { command, owner, repo, tools } from './common.mjs';
export const takeover = 'events';
const keys = { ard: 'ar', events: 'ev', files: 'fi', skills: 'sk', 'server-cards': 'sc' };
const rows = c => JSON.parse(command(c.bin, ['plugin', 'list', '--json']));
export function prepare(c) {
    const paths = ['antigravity-cli/builtin', 'config/node_modules/sidecar_sdk'];
    for (const path of paths) {
        const from = join(process.env.AGY_RUNTIME, path), to = join(c.home, '.gemini', path);
        if (existsSync(from)) { mkdirSync(dirname(to), { recursive: true }); symlinkSync(from, to); }
    }
    c.validate(() => command(c.bin, ['plugin', 'validate', '--strict', c.installed]));
    command(c.bin, ['plugin', 'install', c.installed]);
    if (c.auto) return;
    const row = rows(c).find(r => r.name === owner && r.enabled);
    choice(row, process.env, 'on');
    console.log('Antigravity ARD enabled with the installed server --choice on. Inventory uses the App launcher context for ARD and Cards.');
}
export async function inspect(c, full) {
    if (full) command(c.bin, ['plugin', 'install', join(repo, 'polyfills/events/antigravity/plugin')]);
    const inventory = rows(c);
    c.unique('plugin', inventory.map(r => r.name));
    if (!full && inventory.some(r => r.name === 'mcp-events' && r.enabled)) c.problem('full Events remained enabled after removal');
    const row = inventory.find(r => r.name === owner && r.enabled);
    if (!row) throw Error(JSON.stringify(inventory));
    c.unique('server', row.mcpServers);
    console.log('Antigravity listed server keys:', row.mcpServers.join(', '));
    const all = [];
    async function list(row, key, surface) {
        if (!row?.mcpServers.includes(key)) throw Error('missing ' + key + ': ' + JSON.stringify(row));
        const mcp = await client(row, process.env, key, surface);
        try {
            const ids = await mcp.tools();
            all.push(...ids.map(n => [row.name, key, n].join('_')));
            if (c.auto && key === 'ev') c.expect('list_event_types', await mcp.call('list_event_types', {}, randomUUID()), /harvest\.ready/);
            if (c.auto && key === 'fi') c.expect('list_file_servers', await filesCall(mcp, row, process.env, randomUUID(), 'list_file_servers'), /feed: tools: harvest/);
            return ids;
        } finally { await mcp.close(); }
    }
    for (const f of c.families) {
        try { c.family(f, await list(row, keys[f], ['ard', 'server-cards'].includes(f) ? 'app' : 'cli'), full && f === takeover ? [] : tools[f]); }
        catch (e) { c.problem(f + ': ' + e.message); }
    }
    if (full) c.full(takeover, await list(inventory.find(r => r.name === 'mcp-events' && r.enabled), 'events', 'cli'), tools.events);
    c.unique('tool', all);
}

export function restore(c) {
    command(c.bin, ['plugin', 'uninstall', 'mcp-events']);
}
