// The part of OpenCode's V2 server plugin API (`@opencode/plugin`, 2.4.1) this
// plugin uses, written out so the plugin needs nothing from OpenCode at run
// time. See the package's promise declarations for the full interfaces.

export type Json = Record<string, unknown>;
export type Registration = { dispose(): Promise<void> };

/** An MCP server as OpenCode's configuration holds it (`Mcp.ServerConfig`). */
export type McpServerConfig =
    | { type: 'local'; command: readonly string[]; cwd?: string; environment?: Record<string, string>; disabled?: boolean }
    | { type: 'remote'; url: string; headers?: Record<string, string>; oauth?: unknown; disabled?: boolean };

export type McpStatus = { status: 'connected' | 'pending' | 'disabled' | 'failed' | 'needs_auth' | string };
export type McpServerInfo = { name: string; status: McpStatus | string; title?: string; integrationID?: string };

export type MCPEditor = {
    list(): readonly (readonly [string, McpServerConfig])[];
    get(name: string): McpServerConfig | undefined;
    set(name: string, config: McpServerConfig): void;
    update(name: string, update: (config: McpServerConfig) => void): void;
    remove(name: string): void;
};

/** What a tool's executor is told about the call. */
export type ToolCallContext = { sessionID: string; agent: string; messageID: string; id: string; signal: AbortSignal };
export type ToolResult = { content: string; metadata?: Json };
export type ToolInfo = {
    name: string;
    description: string;
    /** A JSON Schema object. */
    input: Json;
    options?: { namespace?: string; codemode?: boolean };
    execute(input: unknown, context: ToolCallContext): Promise<ToolResult>;
};
export type ToolEditor = {
    namespace(ns: { name: string; description: string }): void;
    add(tool: ToolInfo): void;
};

export type PermissionAssert = {
    sessionID: string;
    agent?: string;
    action: string;
    resources: string[];
    save?: string[];
    metadata?: Json;
    source?: { type: 'tool'; messageID: string; id: string };
};

export type SyntheticInput = {
    sessionID: string;
    text: string;
    description?: string;
    metadata?: Json;
    delivery?: 'steer' | 'queue';
    resume?: boolean;
};

/** A skill as OpenCode lists it (`Skill.Info`). `path` is a file, or `skill://<id>/…` for a skill that has none on disk. */
export type SkillInfo = { id: string; name: string; description?: string; autoinvoke?: boolean; path: string; content: string };
export type SkillEditor = {
    list(): readonly SkillInfo[];
    get(id: string): SkillInfo | undefined;
    add(skill: SkillInfo): void;
    update(id: string, update: (skill: SkillInfo) => void): void;
    remove(id: string): void;
};

/** A tool call about to run (`ctx.tool.hook("execute.before")`); `tool` is its effective name. */
export type ToolExecuteBefore = { tool: string; readonly info?: { name?: string; options?: { namespace?: string } }; readonly sessionID: string; readonly agent: string; readonly messageID: string; readonly id: string; input: unknown };

export type ToolExecuteAfter = ToolExecuteBefore & { readonly codemode: boolean } & (
    | { status: 'error' }
    | { status: 'completed'; result: { content: unknown; output?: { content?: unknown; directory?: unknown }; metadata?: Json } }
);

export type SessionPromptHook = { readonly sessionID: string; readonly messageID: string; prompt: { text: string } };

/** Primary request only. OpenCode keeps the sources of its system instructions in metadata. */
export type SessionContextHook = {
    readonly sessionID: string;
    tools: Record<string, unknown>;
    system: { type: 'text'; text: string; metadata?: { experimental?: { instructions?: { key: string; text: string }[] } } }[];
    messages: { id?: string; role: string; content: { type: string; text?: string }[] }[];
};

export type Context = {
    app: { version: string };
    location: { directory: string; workspaceID?: string; project: { id: string; directory: string; canonical: string } };
    options: Json;
    mcp: {
        list(): Promise<{ data: McpServerInfo[] }>;
        transform(callback: (editor: MCPEditor) => void): Promise<Registration>;
        reload(): Promise<void>;
    };
    tool: {
        list(): Promise<readonly { id: string }[]>;
        transform(callback: (editor: ToolEditor) => void): Promise<Registration>;
        hook(name: 'execute.after', callback: (event: ToolExecuteAfter) => void | Promise<void>): Promise<Registration>;
        hook(name: 'execute.before', callback: (event: ToolExecuteBefore) => void | Promise<void>): Promise<Registration>;
    };
    skill: {
        transform(callback: (editor: SkillEditor) => void): Promise<Registration>;
        reload(): Promise<void>;
    };
    permission: {
        assert(input: PermissionAssert): Promise<void>;
        hook(name: 'evaluate', callback: (event: { readonly action: string; readonly resources: readonly string[]; effect: 'allow' | 'ask' | 'deny'; message?: string }) => void | Promise<void>): Promise<Registration>;
    };
    /** Durable JSON values, the plugin's own (one store for every project). */
    storage: { get(key: string): Promise<unknown>; set(key: string, value: any): Promise<void> };
    event: { subscribe(options?: { types?: string[]; signal?: AbortSignal }): AsyncIterable<{ type: string; data?: unknown }> };
    session: {
        get(input: { sessionID: string }): Promise<{ parentID?: string } | { data?: { parentID?: string } }>;
        synthetic(input: SyntheticInput): Promise<{ id: string }>;
        hook(name: 'context', callback: (event: SessionContextHook) => void | Promise<void>): Promise<Registration>;
        hook(name: 'prompt', callback: (event: SessionPromptHook) => void | Promise<void>): Promise<Registration>;
    };
};

export type Plugin = { id: string; setup(ctx: Context): Promise<(() => Promise<void> | void) | void> };
