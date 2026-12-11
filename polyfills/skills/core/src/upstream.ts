// How to reach one MCP server, as a host adapter read it from the host's own
// configuration: a local command, or a URL with the headers to send. Each
// adapter has its own reader (codex/src/config.ts reads Codex's config.toml,
// pi/src/pi-config.ts Pi's mcp.json, opencode/src/config.ts OpenCode's
// configuration); this is what they hand to the connection (wire.ts).

export type StdioUpstream = { command: string; args?: string[]; env?: Record<string, string>; cwd?: string };
/**
 * A command of the user's that prints a JSON object of headers, run through a shell before each
 * connection (Claude Code's `headersHelper`; no adapter here reads one from its host's
 * configuration today). `fromRepo`: it came from the project's `.mcp.json`.
 */
export type HeadersHelper = { command: string; cwd: string; fromRepo: boolean };
export type HttpUpstream = { url: string; headers?: Record<string, string>; headersHelper?: HeadersHelper };
export type UpstreamConfig = StdioUpstream | HttpUpstream;
/** The servers to look at, by the host's name for each, and the ones left alone with the reason. */
export type ServerTable = { servers: Record<string, UpstreamConfig>; skipped: Record<string, string> };

export function isHttp(cfg: UpstreamConfig): cfg is HttpUpstream {
    return typeof (cfg as HttpUpstream).url === 'string';
}

export type TableMember = { owner: string; table: ServerTable };

/** Include skipped declarations in name resolution so a diagnostic still identifies its owner. */
export function mergeServerTables(members: readonly TableMember[]) {
    const counts = new Map<string, number>();
    for (const { table } of members) {
        for (const name of new Set([...Object.keys(table.servers), ...Object.keys(table.skipped)])) {
            counts.set(name, (counts.get(name) ?? 0) + 1);
        }
    }

    const sources = new Map<string, { owner: string; name: string }>();
    const table: ServerTable = { servers: Object.create(null), skipped: Object.create(null) };
    for (const { owner, table: member } of members) {
        for (const name of new Set([...Object.keys(member.servers), ...Object.keys(member.skipped)])) {
            const presented = counts.get(name) === 1 ? name : `${owner}/${name}`;
            if (sources.has(presented)) throw new Error(`Ambiguous presented server name ${JSON.stringify(presented)}`);
            sources.set(presented, { owner, name });
            if (Object.hasOwn(member.servers, name)) table.servers[presented] = member.servers[name]!;
            if (Object.hasOwn(member.skipped, name)) table.skipped[presented] = member.skipped[name]!;
        }
    }
    return { table, sourceOf: (presented: string) => sources.get(presented) };
}
