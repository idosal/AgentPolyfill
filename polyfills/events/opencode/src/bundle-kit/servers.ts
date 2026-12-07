// MCP transports and their effective status in OpenCode.
//
// OpenCode gives a plugin its MCP configuration through `ctx.mcp.transform`,
// whose editor lists every server after OpenCode merged its configuration files
// (and after any other plugin's transforms). This plugin registers one transform
// that only reads: it never sets, updates or removes a server. `ctx.mcp.list()`
// says how OpenCode's own connection to each one stands.

import { ownerLabel } from './settings.ts';
import type { Context, MCPEditor, McpServerConfig, McpServerInfo } from './opencode.ts';

export type UpstreamConfig =
    | { command: string; args?: string[]; env?: Record<string, string>; cwd?: string }
    | { url: string; headers?: Record<string, string>; headersHelper?: { command: string; cwd: string; fromRepo: boolean } };
type Exclusion = 'inherited' | 'missing' | 'changed';
function exclusionReason(name: string, exclusion: Exclusion) {
    const label = '"' + ownerLabel(name) + '"';
    switch (exclusion) {
        case 'inherited': return `OpenCode already defines ${label} in project or personal configuration or an earlier plugin, so this copy skips the name (check opencode.json and run opencode mcp list).`;
        case 'missing': return `OpenCode has no effective MCP entry for ${label} after applying plugin changes (run opencode mcp list).`;
        case 'changed': return `OpenCode has a different transport for ${label} after applying plugin changes (run opencode mcp list).`;
    }
}
type Declared = (editor: MCPEditor, skipped: Map<string, Exclusion>) => (readonly [string, McpServerConfig])[];
export type ServerTable = { servers: Record<string, UpstreamConfig>; skipped: Record<string, string>; retry?: boolean; unclaimed?: string[] };


/** A value OpenCode would fill in from a variable or a file when it loads its configuration, left unfilled. */
const UNRESOLVED = /\{(env|file):[^}]*\}/;

const statusOf = (s: McpServerInfo['status']) => (typeof s === 'string' ? s : s?.status);

/** One server's OpenCode configuration as an upstream transport, or why it is left alone. */
export function upstreamOf(cfg: McpServerConfig, status?: string): UpstreamConfig | { skip: string } {
    if (cfg.disabled) return { skip: 'its MCP entry is disabled' };
    if (status === 'disabled') return { skip: 'OpenCode reports it as turned off' };
    if (cfg.type === 'local') {
        const [command, ...args] = cfg.command;
        if (!command) return { skip: 'it has no command' };
        const env = cfg.environment ?? {};
        if ([command, ...args, ...Object.values(env)].some((v) => UNRESOLVED.test(v))) return { skip: 'its configuration holds a value OpenCode fills in that this plugin was not given' };
        return { command, args, ...(Object.keys(env).length ? { env: { ...env } } : {}), ...(cfg.cwd ? { cwd: cfg.cwd } : {}) };
    }
    if (cfg.type === 'remote') {
        const headers = cfg.headers ?? {};
        if ([cfg.url, ...Object.values(headers)].some((v) => UNRESOLVED.test(v))) return { skip: 'its configuration holds a value OpenCode fills in that this plugin was not given' };
        return { url: cfg.url, ...(Object.keys(headers).length ? { headers: { ...headers } } : {}) };
    }
    return { skip: 'its entry describes a kind of server this copy does not know' };
}

/** Reads OpenCode's MCP configuration. Each call reads it as it is now. */
export class OpenCodeServers {
    #configs: (readonly [string, McpServerConfig])[] = [];
    #ctx: Context;
    #registered?: Promise<unknown>;
    #declared?: Declared;
    #reported = new Set<string>();
    #unconfirmed?: { warned: boolean };

    constructor(ctx: Context, declared?: Declared) {
        this.#ctx = ctx;
        this.#declared = declared;
    }

    /**
     * Waits until OpenCode has applied its MCP configuration to this location. While a location's
     * plugins are being set up, the editor lists no servers yet; OpenCode then connects them and
     * says so (`mcp.status.changed`). Resolves at once when servers are listed, and after
     * `timeoutMs` in any case (a location with no MCP servers at all).
     */
    async applied(timeoutMs = 30000): Promise<void> {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), timeoutMs);
        const hasServers = async () => {
            const table = this.#declared ? await this.#ownerTable(this.#declared, 'readiness') : await this.table();
            return Object.keys(table.servers).length > 0;
        };
        try {
            const events = this.#ctx.event.subscribe({ types: ['mcp.status.changed', 'config.updated'], signal: ac.signal });
            if (await hasServers()) return;
            for await (const _ of events) if (await hasServers()) return;
        } catch {
            // aborted (the time is up), or no event stream: go on with what is there
        } finally {
            clearTimeout(timer);
            ac.abort();
        }
    }

    async table(): Promise<ServerTable> {
        if (this.#declared) return this.#ownerTable(this.#declared);
        // A transform that only looks: OpenCode replays it whenever it rebuilds its MCP configuration.
        this.#registered ??= this.#ctx.mcp.transform((editor) => {
            this.#configs = editor.list().map(([name, cfg]) => [name, structuredClone(cfg) as McpServerConfig] as const);
        });
        await this.#registered;
        let statuses: McpServerInfo[] = [];
        try {
            // Reading the list also makes OpenCode apply the transforms registered so far.
            statuses = (await this.#ctx.mcp.list()).data;
        } catch {
            // the statuses only refine the table
        }
        return this.#table(this.#configs, statuses);
    }

    async #ownerTable(declared: Declared, purpose: 'lookup' | 'readiness' = 'lookup'): Promise<ServerTable> {
        // Only a lookup started after a failure can report it. Readiness probes
        // run while OpenCode is still applying the configuration.
        const previousFailure = purpose === 'lookup' ? this.#unconfirmed : undefined;
        // Append the reader after the current transforms. Only the owner's keys are read.
        let configs: (readonly [string, McpServerConfig])[] | undefined;
        const exclusions = new Map<string, Exclusion>();
        let table: ServerTable = { servers: Object.create(null), skipped: Object.create(null) };
        let lookup = 'mcp.transform';
        try {
            const registration = await this.#ctx.mcp.transform(editor => {
                exclusions.clear();
                configs = undefined;
                configs = declared(editor, exclusions);
            });
            try {
                lookup = 'mcp.list';
                const statuses = await this.#ctx.mcp.list().catch(() => {
                    // Status only refines transports the editor has already confirmed.
                    if (configs) return { data: [] };
                    throw Error();
                });
                if (!Array.isArray(statuses?.data)) throw Error();
                lookup = 'mcp.transform';
                if (!configs) throw Error();
                table = this.#table(configs, statuses.data);
                for (const [name, reason] of Object.entries(table.skipped))
                    table.skipped[name] = `The copy skips "${ownerLabel(name)}" because ${reason} (run opencode mcp list).`;
                for (const [name, reason] of exclusions) {
                    if (Object.hasOwn(table.servers, name) || Object.hasOwn(table.skipped, name)) continue;
                    (table.unclaimed ??= []).push(name);
                    table.skipped[name] = exclusionReason(name, reason);
                }
                if (!configs.length && exclusions.size) table.retry = true;
            } finally { await registration.dispose(); }
        } catch {
            table = { servers: Object.create(null), skipped: Object.create(null), retry: true };
            const why = `OpenCode could not confirm the MCP configuration through ${lookup} (run opencode mcp list).`;
            table.skipped['(MCP inventory)'] = why;
            this.#unconfirmed ??= { warned: false };
            if (previousFailure === this.#unconfirmed && !previousFailure.warned) {
                previousFailure.warned = true;
                process.stderr.write(why + '\n');
            }
            return table;
        }
        this.#unconfirmed = undefined;
        for (const why of Object.values(table.skipped)) {
            if (this.#reported.has(why)) continue;
            this.#reported.add(why);
            process.stderr.write(why + '\n');
        }
        return table;
    }

    #table(configs: (readonly [string, McpServerConfig])[], statuses: McpServerInfo[]) {
        const table: ServerTable = { servers: Object.create(null), skipped: Object.create(null) };
        for (const [name, cfg] of configs) {
            const status = statusOf(statuses.find((s) => s.name === name)?.status ?? '');
            const u = upstreamOf(cfg, status);
            if ('skip' in u) table.skipped[name] = u.skip;
            else table.servers[name] = u;
        }
        return table;
    }
}
