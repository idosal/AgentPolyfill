import type { Family } from '../../../core/src/bundle/index.ts';
import type { View } from './view.ts';

export type Json = Record<string, unknown>;
export type Emit = (output: Json) => Promise<void>;
export type Surface = 'cli' | 'app' | 'ide' | 'unknown';
export type Result = { text: string; isError?: boolean };
export type Tool = { name: string; description: string; inputSchema: Json; annotations?: Json };
export type HookInput = { conversationId?: unknown; workspacePaths?: unknown; transcriptPath?: unknown; toolCall?: { name?: unknown; args?: unknown } };
type Verdict = { deny: string } | ({ digest: string; meta?: Record<string, string> } & ({ ask: string } | { pass: string }));
export type Handler = (args: Json, input: HookInput) => Promise<Verdict> | Verdict;
export type LocalLock = { claim(id: string): { owner: boolean }; release(): void };
export type Host = {
    configPath(env?: NodeJS.ProcessEnv): string;
    readConfig(file: string): { config: { mcpServers: Json } } | { error: string };
    writePrivate(path: string, text: string): void;
    localLock(dir: string, label: string): LocalLock;
    conversationId(value: unknown): string | undefined;
    callDigest(tool: string, args: Json): string;
    ownArgs(args: Json): Json;
    readHookInput(): Promise<unknown>;
    surfaceOf(path: unknown): Surface;
    identify(input: HookInput, tools: string[], server: string): { tool: string; args: Json } | undefined;
    answerHook(input: HookInput, rules: Record<string, Handler>, dir: string, now: number, server: string): Promise<Json>;
    revokeConversation(dir: string, id: string): void;
    redeemConversation(dir: string, name: string, args: Json, server: string, digest?: string):
        { ok: false; why: string } | { ok: true; conversationId: string; surface: Surface; generation?: string };
    serve(options: {
        name: string; title: string; version: string; instructions: string; endAfterList: boolean;
        tools(): readonly Tool[]; call(name: string, args: Json): Promise<Result>; onClose(): void;
    }): { close(): void };
};

export type Options = {
    family: Family;
    serverKey: string;
    flag: string;
    tools: readonly Tool[];
    /** Optional sentences describing the operation in the approval card and App notice. */
    questionDetail?(owner: string): string;
    appDetail?(owner: string): string;
    /** This family lists MCP servers declared by participating plugins. */
    pluginServers?: boolean;
    settingsKeys?: readonly string[];
    settingsDefaults?(settingsDir: string): NodeJS.ProcessEnv;
    /** Optional family setting whose value 'off' disables plugin discovery. */
    pluginsSwitch?: string;
};

export type OwnerScope = {
    name: string;
    id: string;
    pluginRoot: string;
    copyFolder: string;
    servers: Json;
    skipped: Record<string, string>;
    stateFolder: string;
    settings: NodeJS.ProcessEnv;
    configFile: string;
};
export type Call = {
    name: string; args: Json; conversationId: string; surface: Surface;
    /** Recheck live permissions before reconnecting a background service. */
    currentScopes(): OwnerScope[];
    conversationEnabled(id: string): boolean;
};
export type Service = {
    version: string;
    instructions: string;
    handlers(publisher: string, owners: OwnerScope[]): Record<string, Handler>;
    /** Recompute an operation-specific ticket digest when approval also binds settings or endpoints. */
    ticketDigest?(name: string, args: Json, owners: OwnerScope[]): string;
    serveOwners(owners: OwnerScope[], call: Call): Promise<Result>;
    preInvocation?(view: View, id: string, canServeAsked: boolean, emit: Emit): Promise<void>;
    background?: { owners(): string[]; tick(owner: string): void; stop(owner: string): Promise<void> };
};
