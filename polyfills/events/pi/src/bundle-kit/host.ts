import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

// Each adapter supplies the context and tool definitions of its installed Pi SDK.
export type BundleContext = Pick<ExtensionContext, 'cwd' | 'hasUI' | 'isProjectTrusted'> & {
    ui: Pick<ExtensionContext['ui'], 'select' | 'notify'>;
};
export type Registrations = { name: string; extensionPath: string; config: unknown }[];
export type Commands = { name: string; sourceInfo?: { path?: string } }[];

export type PiHost<C extends BundleContext> = {
    events: ExtensionAPI['events'];
    getMcpServers(): Registrations;
    getCommands(): Commands;
    getAllTools(): { name: string; sourceInfo: { path: string } }[];
    on(event: 'session_start', handler: (event: unknown, ctx: C) => void): () => void;
    on(event: 'session_shutdown', handler: () => void | Promise<void>): () => void;
    on(event: 'mcp_servers_change', handler: (event: { servers: Registrations }) => Promise<void>): () => void;
    on(event: 'before_agent_start', handler: (event: { systemPromptOptions: { sections: Record<string, string | undefined> } }) => void): () => void;
    on(event: 'input', handler: (event: { source: string; text: string }, ctx: C) => Promise<{ action: 'handled' } | undefined>): () => void;
};
