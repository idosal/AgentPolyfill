import { resolve } from 'node:path';
import { mergeServerTables, type ServerTable } from '../../core/src/upstream.ts';
import { secrets } from '../../core/src/untrusted.ts';
import type { Context, RuntimeScope } from '../../../events/opencode/src/bundle-kit/index.ts';
import type { dialogs } from './bundle-dialog.ts';

export type Member = { scope: RuntimeScope; ctx: Context; ui: Awaited<ReturnType<typeof dialogs>> };

async function inventory({ scope, ctx }: Member) {
    const table: ServerTable = await scope.servers.table();
    if (!Object.keys(table.servers).length) return { owner: scope.id, table };
    const { data } = await ctx.mcp.list();
    const statuses = new Map(data.map(({ name, status }) => [name, typeof status === 'string' ? status : status.status]));
    for (const [name, cfg] of Object.entries(table.servers)) {
        if (!['connected', 'pending'].includes(statuses.get(name) ?? '')) {
            delete table.servers[name];
            table.skipped[name] = 'OpenCode has not enabled a usable connection to this server';
        } else if ('url' in cfg) {
            if (URL.canParse(cfg.url)) {
                const url = new URL(cfg.url);
                secrets.add(url.username, url.password, ...url.searchParams.values());
            }
            secrets.add(...Object.values(cfg.headers ?? {}));
        } else {
            cfg.cwd = resolve(ctx.location.directory, cfg.cwd ?? '.');
            secrets.add(...Object.values(cfg.env ?? {}));
        }
    }
    return { owner: scope.id, table };
}

export async function catalog(members: Map<string, Member>) {
    const active = [...members.values()].filter(m => m.scope.active());
    const entries = await Promise.all(active.map(inventory));
    const { table, sourceOf } = mergeServerTables(entries.filter((_, i) => active[i]!.scope.active()));
    const sources = Object.fromEntries(Object.keys(table.servers).map(name => {
        const source = sourceOf(name)!;
        return [name, JSON.stringify([members.get(source.owner)!.scope.name, source.owner, source.name])];
    }));
    const scopes = new Map(active.map(({ scope }) => [scope.id, scope]));
    return { table, sources, sourceOf, allowed: (name: string) => scopes.get(sourceOf(name)?.owner ?? '')?.active() === true };
}
