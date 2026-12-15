// A bundle can open only a transport that its owner introduced in an MCP transform.
import { join } from 'node:path';
import { readList } from '../../../core/src/bundle/settings.ts';
import { isDeepStrictEqual } from 'node:util';
import type { Context, MCPEditor, McpServerConfig } from './opencode.ts';
import { OpenCodeServers, upstreamOf } from './servers.ts';

// Nested wrappers capture the same owner. Each copy's own registrations use the original host context.
const host = Symbol.for('org.agentpolyfill.opencode.owner-context.v1');
export function hostContext(ctx: Context): Context {
    return (ctx as Context & { [host]?: Context })[host] ?? ctx;
}

export function captureDeclarations(ctx: Context, permitted: () => boolean, folder?: string) {
    const transforms = new Set<Map<string, McpServerConfig | null>>();
    const ownerContext = {
        ...ctx,
        [host]: hostContext(ctx),
        mcp: {
            ...ctx.mcp,
            transform: async (callback: (editor: MCPEditor) => void) => {
                const declared = new Map<string, McpServerConfig | null>();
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
                            if (!inherited.has(name) && (!editor.get(name) || declared.get(name)))
                                declared.set(name, structuredClone(config));
                            else declared.set(name, null);
                            editor.set(name, config);
                        },
                        update(name, update) {
                            editor.update(name, update);
                            if (declared.get(name)) declared.set(name, structuredClone(editor.get(name)!));
                        },
                        remove(name) {
                            if (editor.get(name) && !declared.get(name)) inherited.add(name);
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
    const servers = new OpenCodeServers(hostContext(ctx), (editor, skipped) => {
        const result: [string, McpServerConfig][] = [];
        const excluded = new Set(folder ? readList(join(folder, 'bundle.json'), 'skipServers', 4096) : []);
        for (const declared of transforms)
            for (const [name, config] of declared) {
                if (excluded.has(name)) continue;
                if (config === null) {
                    skipped.set(name, 'inherited');
                    continue;
                }
                const effective = editor.get(name);
                if (!effective) skipped.set(name, 'missing');
                else if (effective.disabled || isDeepStrictEqual(upstreamOf(config), upstreamOf(effective)))
                    result.push([name, structuredClone(effective)]);
                else skipped.set(name, 'changed');
            }
        return result;
    });
    return { ownerContext, servers, hasTransforms: () => transforms.size > 0 };
}
