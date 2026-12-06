// A bundle can open only a transport that its owner introduced in an MCP transform.
import { isDeepStrictEqual } from 'node:util';
import type { Context, MCPEditor, McpServerConfig } from './opencode.ts';
import { OpenCodeServers, upstreamOf } from './config.ts';

export function captureDeclarations(ctx: Context, permitted: () => boolean) {
    const transforms = new Set<Map<string, McpServerConfig>>();
    const ownerContext = {
        ...ctx,
        mcp: {
            ...ctx.mcp,
            transform: async (callback: (editor: MCPEditor) => void) => {
                const declared = new Map<string, McpServerConfig>();
                transforms.add(declared);
                const registration = await ctx.mcp.transform((editor) => {
                    declared.clear();
                    if (!permitted()) return callback(editor);
                    const inherited = new Set<string>();
                    callback({
                        ...editor,
                        list: () => editor.list(),
                        get: (name) => editor.get(name),
                        set(name, config) {
                            if (!inherited.has(name) && (!editor.get(name) || declared.has(name)))
                                declared.set(name, structuredClone(config));
                            editor.set(name, config);
                        },
                        update(name, update) {
                            editor.update(name, update);
                            if (declared.has(name)) declared.set(name, structuredClone(editor.get(name)!));
                        },
                        remove(name) {
                            if (editor.get(name) && !declared.has(name)) inherited.add(name);
                            declared.delete(name);
                            editor.remove(name);
                        }
                    });
                });
                return {
                    dispose: async () => {
                        transforms.delete(declared);
                        await registration.dispose();
                    }
                };
            }
        }
    };
    const servers = new OpenCodeServers(ctx, (editor) => {
        const result: [string, McpServerConfig][] = [];
        for (const declared of transforms)
            for (const [name, config] of declared) {
                const effective = editor.get(name);
                if (effective && (effective.disabled || isDeepStrictEqual(upstreamOf(config), upstreamOf(effective)))) {
                    result.push([name, structuredClone(effective)]);
                }
            }
        return result;
    });
    return { ownerContext, servers };
}
