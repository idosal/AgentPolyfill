import type { Family } from '../../../core/src/bundle/family.ts';

export type Json = Record<string, unknown>;
export type Connection =
    | { command: string; args?: string[]; cwd?: string; env?: Record<string, string> }
    | { url: string; headers?: Record<string, string> };
type Row = { owner: string; root: string; servers: Json[]; hooks: Json[] };

/** Operations supplied by the shared Muse adapter. */
export interface MuseHost {
    findMuse(env: NodeJS.ProcessEnv): string | undefined;
    museConfigDir(env: NodeJS.ProcessEnv): string;
    museManaged(muse: string, env: NodeJS.ProcessEnv): string | undefined;
    projectOverrides(cwd: string): string[] | undefined;
    serverChoice(env: NodeJS.ProcessEnv): { only?: string[] };
    museProfileEnvironment(env: NodeJS.ProcessEnv, config: string, plugins: string): NodeJS.ProcessEnv;
    inspectPlugins(env: NodeJS.ProcessEnv, muse: string, config: string, plugins: string, owners: string[], approvals: Json): Iterable<Row>;
    declaration(cap: Json, root: string, owner: string, data: string, env: NodeJS.ProcessEnv): Json | undefined;
    sameTarget(setting: unknown, entry: Json): boolean;
    parseMuseServer(entry: Json, cwd: string, isSelf?: (arg: string) => boolean): Connection | { skip: string } | undefined;
}

export interface CopyOptions {
    version: string;
    /** An additional sentence explaining what enabling this family's tools permits. */
    description?: (owner: string, on: boolean) => string;
    /** An alternate decline phrase before the owner's name. */
    decline?: string;
    /** Additional approved hooks. The kit always requires the preference prompt hook. */
    hooks?: Readonly<Record<string, { event: string; tool?: string }>>;
    /** Text listing that includes inventory warnings in its answer. */
    listing?: string;
    skipSetting?: string;
    isSelf?: (arg: string) => boolean;
}

export interface Member {
    owner: string;
    root: string;
    base: string;
    version: string;
    ask: boolean;
    combine: boolean;
    permitted: boolean;
    table: { servers: Record<string, Connection>; skipped: Record<string, string>; pluginNames: string[] };
}

export interface OwnerScope {
    owner: string;
    id: string;
    root: string;
    folder: string;
    dataDir: string;
    state: string;
    servers: Record<string, Connection>;
    skipped?: Record<string, string>;
    ask: boolean;
}

export type Tool = { name: string; description: string; inputSchema: Json; annotations?: Json };
export type TextService = {
    instructions: string;
    tools(): readonly Tool[];
    call(name: string, args: Json, meta: Json): Promise<{ text: string; isError?: boolean }>;
    close(): void | Promise<void>;
};
export type Registration = {
    name: string;
    title: string;
    version: string;
    tools: readonly string[];
    onClose(): void;
};
/** A family with its own MCP initialization or result types can attach its native transport. */
export type Service = TextService | { listen(registration: Registration): void; close(): void | Promise<void> };
export type Listener = (options: Omit<TextService, 'close'> & {
    name: string; title: string; version: string; endAfterList?: boolean; onClose(): void;
}) => unknown;

export type BundleOptions = CopyOptions & {
    executable: string;
    tools: readonly string[];
    serve(scopes: OwnerScope[], session: string, release: (owner: string) => Promise<void>): Service | Promise<Service>;
    hook?(event: string, input: Json, session: string, members: Member[]): Promise<unknown>;
};

export type Copy = { family: Family; options: CopyOptions };
