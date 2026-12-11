import type { Context, Plugin } from './opencode.ts';
import { fullStarted } from './bundles.ts';
import { createRuntime } from './runtime.ts';
import { NAMESPACE, NAMESPACE_DESCRIPTION, TOOLS } from './words.ts';
export { NATIVE_EVENTS_TOOL, stateDir, visible, watchPermission, watchTextProblem } from './runtime.ts';

export async function setup(ctx: Context, env: NodeJS.ProcessEnv = process.env) {
    const release = await fullStarted(ctx);
    if (env.MCP_EVENTS_OFF === '1' || ctx.options?.off === true) return release;
    try {
        const service = await createRuntime(ctx, env);
        const registration = await ctx.tool
            .transform((editor) => {
                editor.namespace({ name: NAMESPACE, description: NAMESPACE_DESCRIPTION });
                for (const t of TOOLS)
                    editor.add({
                        ...t,
                        options: { namespace: NAMESPACE, codemode: false },
                        execute: async (input, call) => ({ content: await service.execute(t.name, input, call) })
                    });
            })
            .catch(async (error) => {
                await service.stop();
                throw error;
            });
        return async () => {
            try {
                await registration.dispose();
            } finally {
                try {
                    await service.stop();
                } finally {
                    await release();
                }
            }
        };
    } catch (error) {
        await release();
        throw error;
    }
}

const plugin: Plugin = { id: 'mcp-events', setup: (ctx) => setup(ctx) };
export default plugin;
