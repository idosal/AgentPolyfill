// How an MCP server is reached, as a host's configuration reader hands it to the Tasks client.
// The same shapes as polyfills/events/core/src/upstream.ts.

import type { HeadersHelper } from './headers-helper.ts';

export type StdioUpstream = { command: string; args?: string[]; env?: Record<string, string>; cwd?: string };
export type HttpUpstream = { url: string; headers?: Record<string, string>; headersHelper?: HeadersHelper };
export type UpstreamConfig = (StdioUpstream | HttpUpstream) & {
    /** Codex's own tool rules for this server: only these tools, and never these. */
    enabledTools?: string[];
    disabledTools?: string[];
};
export type ServerTable = { servers: Record<string, UpstreamConfig>; skipped: Record<string, string> };

export function isHttp(cfg: UpstreamConfig): cfg is HttpUpstream & UpstreamConfig {
    return typeof (cfg as HttpUpstream).url === 'string';
}

/** Whether the host would offer this tool of the server at all. */
export function toolAllowed(cfg: UpstreamConfig, tool: string): boolean {
    if (cfg.enabledTools && !cfg.enabledTools.includes(tool)) return false;
    return !cfg.disabledTools?.includes(tool);
}

/** Merge owner-scoped inventories, including declarations the host skipped. */
export function mergeServerTables(members: readonly { owner: string; table: ServerTable }[]): {
    table: ServerTable;
    sourceOf: (presented: string) => { owner: string; name: string } | undefined;
} {
    const declarations = members.map(({ owner, table }) => ({
        owner, table, names: new Set([...Object.keys(table.servers), ...Object.keys(table.skipped)])
    }));
    const counts = new Map<string, number>();
    for (const { names } of declarations) {
        for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
    }

    const table: ServerTable = { servers: Object.create(null), skipped: Object.create(null) };
    const origins = new Map<string, { owner: string; name: string }>();
    for (const { owner, table: member, names } of declarations) {
        for (const name of names) {
            const presented = counts.get(name) === 1 ? name : `${owner}/${name}`;
            if (origins.has(presented)) throw new Error(`Ambiguous Tasks server name: ${presented}`);
            origins.set(presented, { owner, name });
            if (Object.hasOwn(member.servers, name)) table.servers[presented] = member.servers[name]!;
            if (Object.hasOwn(member.skipped, name)) table.skipped[presented] = member.skipped[name]!;
        }
    }
    return { table, sourceOf: presented => origins.get(presented) };
}
