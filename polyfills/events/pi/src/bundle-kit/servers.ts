import type { BundleContext, Commands, Registrations } from './host.ts';

type Config = Record<string, unknown>;
type PiServer = { command: string; args?: string[]; env?: Record<string, string>; cwd?: string }
    | { url: string; headers?: Record<string, string> };
export type ServerTable = { servers: Record<string, PiServer>; skipped: Record<string, string> };
type ReadOptions = { env: NodeJS.ProcessEnv; cwd: string; trusted: boolean; registered: Registrations };
type ParseOptions = { env: NodeJS.ProcessEnv; cwd: string; runCommand: (command: string) => string | undefined };

/** Pi configuration functions shared with the full adapter. */
export type PiConfig = {
    agentDir(): string;
    piRunsMcp(commands: Commands): boolean;
    readPiEntries(options: ReadOptions): { entries: Map<string, { config: Config; source: string }> };
    parseEntry(name: string, config: Config, options: ParseOptions): PiServer | { skip: string } | undefined;
};

export function ownerEntries(piConfig: PiConfig, ctx: BundleContext, registered: Registrations) {
    const { entries } = piConfig.readPiEntries({ env: process.env, cwd: ctx.cwd, trusted: ctx.isProjectTrusted(), registered });
    const declared = new Map<string, Config>();
    for (const [name, { config, source }] of entries) {
        if (source === 'extension') declared.set(name, config);
    }
    return declared;
}

export function ownerTable(piConfig: PiConfig, ctx: BundleContext, declared: Map<string, Config>,
    runCommand: ParseOptions['runCommand'] = () => undefined): ServerTable {
    const options = { env: process.env, cwd: ctx.cwd, runCommand };
    const table: ServerTable = { servers: Object.create(null), skipped: Object.create(null) };
    for (const [name, config] of declared) {
        const cfg = piConfig.parseEntry(name, config, options);
        if (!cfg) continue;
        if ('skip' in cfg) table.skipped[name] = cfg.skip;
        else table.servers[name] = cfg;
    }
    return table;
}
