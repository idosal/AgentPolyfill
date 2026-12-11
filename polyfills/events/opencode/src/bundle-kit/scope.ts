import type { Context, ToolCallContext, ToolInfo, ToolResult } from './opencode.ts';
import type { OpenCodeServers } from './servers.ts';

export type RuntimeScope = {
    owner: string;
    /** Exported OpenCode id and package.json name (the id when the package has no name). */
    id: string;
    name: string;
    /** Installed package root and copy directory, when the member supplies its package location. */
    root?: string;
    folder?: string;
    namespace: string;
    base: string;
    servers: Pick<OpenCodeServers, 'table' | 'applied'>;
    active(): boolean;
};

export type Runtime = {
    execute(name: string, input: unknown, call: ToolCallContext): Promise<string>;
    stop(): Promise<void>;
};

export type OwnerScope = RuntimeScope & {
    ctx: Context;
    /** Lazy per-owner runtime, for surfaces that provide start. */
    service(): Promise<Runtime>;
};

export type BundleSurface = {
    tools: readonly Pick<ToolInfo, 'name' | 'description' | 'input'>[];
    description: string;
    serve(scopes: readonly OwnerScope[], name: string, input: unknown, call: ToolCallContext): Promise<string | ToolResult>;
    start?(ctx: Context, env: NodeJS.ProcessEnv, scope: RuntimeScope): Promise<Runtime>;
};

export function permissionContext(ctx: Context, owner: string): Context {
    // Evaluate the exact pending request, including names with escaped characters.
    const pending = new Set<readonly string[]>();
    return {
        ...ctx,
        event: {
            async *subscribe(options) {
                for await (const event of ctx.event.subscribe(options)) {
                    const data = event.data as { metadata?: { declaringPlugin?: string } } | undefined;
                    if (event.type !== 'permission.asked' || data?.metadata?.declaringPlugin === owner) yield event;
                }
            }
        },
        permission: {
            ...ctx.permission,
            async assert(input) {
                pending.add(input.resources);
                try {
                    await ctx.permission.assert({ ...input, metadata: { ...input.metadata, declaringPlugin: owner } });
                } finally {
                    pending.delete(input.resources);
                }
            },
            hook: (name, cb) =>
                ctx.permission.hook(name, (ev) => {
                    if ([...pending].some((resources) => ev.resources.some((r) => resources.includes(r)))) return cb(ev);
                })
        }
    } satisfies Context;
}
