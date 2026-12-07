import { resolve } from 'node:path';
import type { OwnerScope } from '../../../events/opencode/src/bundle-kit/index.ts';
import type { ServerTable } from '../../../tasks/core/src/upstream.ts';
import { mergeServerTables } from '../../core/src/app.ts';

/** Only the owner's captured transports qualify, and only while OpenCode can use them. */
async function scopedTable(scope: OwnerScope, env: NodeJS.ProcessEnv) {
    const declared = await scope.servers.table();
    if (!Object.keys(declared.servers).length) return { owner: scope.owner, table: declared };
    const { data } = await scope.ctx.mcp.list().catch(() => ({ data: [] }));
    const statuses = new Map(data.map(row => [row.name, typeof row.status === 'string' ? row.status : row.status.status]));
    const names = (value?: string) => value?.split(',').map(name => name.trim()).filter(Boolean) ?? [];
    const only = names(env.MCP_FILES_SERVERS);
    const skip = names(env.MCP_FILES_SKIP);
    const table: ServerTable = { servers: Object.create(null), skipped: Object.assign(Object.create(null), declared.skipped) };
    for (const [name, cfg] of Object.entries(declared.servers)) {
        const status = statuses.get(name);
        if ((only.length && !only.includes(name)) || skip.includes(name)) table.skipped[name] = 'excluded by MCP_FILES_SERVERS / MCP_FILES_SKIP';
        else if (status !== 'connected' && status !== 'pending') table.skipped[name] = 'OpenCode has no working connection to it in this project';
        else if ('url' in cfg) table.servers[name] = cfg;
        else table.servers[name] = {
            ...cfg, cwd: resolve(scope.ctx.location.directory, cfg.cwd ?? '.'),
            ...(cfg.command === 'opencode' ? { env: { BUN_BE_BUN: '1', ...cfg.env } } : {})
        };
    }
    return { owner: scope.owner, table };
}

export async function catalog(scopes: readonly OwnerScope[], env: NodeJS.ProcessEnv) {
    const entries = await Promise.all(scopes.map(scope => scopedTable(scope, env)));
    return mergeServerTables(entries.filter((_, i) => scopes[i]!.active()));
}
