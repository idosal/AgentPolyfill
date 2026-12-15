// The publisher exposes the host's live inventory through a local RPC method.
import { fileURLToPath } from 'node:url';
export default {
    id: 'orchard',
    async setup(ctx) {
        const server = await ctx.mcp.transform(e => e.set('feed', { type: 'local', command: ['node', fileURLToPath(new URL('./feed.mjs', import.meta.url))] }));
        const method = { input: { type: 'object' }, output: { type: 'object' }, errors: {} };
        const rpc = await ctx.rpc.register({ id: 'orchard', methods: { inventory: method, tasks: method }, events: {} }, {
            async tasks({ sessionID, tool }) {
                const entry = (await ctx.tool.list()).find(t => t.id === tool && t.id.endsWith('_list_task_servers'));
                return entry.execute({}, { sessionID, messageID: 'msg_fixture', id: 'fixture', agent: 'build',
                    progress: async () => {}, signal: AbortSignal.timeout(15000) });
            },
            inventory: async () => ({
                ids: (await ctx.tool.list()).map(t => t.id),
                servers: (await ctx.mcp.list()).data,
            }),
        });
        return async () => { await rpc.dispose(); await server.dispose(); };
    },
};
