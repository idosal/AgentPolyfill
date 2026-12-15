// The publisher exposes the host's live inventory through a local RPC method.
import { fileURLToPath } from 'node:url';
export default {
    id: 'orchard',
    async setup(ctx) {
        const server = await ctx.mcp.transform(e => e.set('feed', { type: 'local', command: ['node', fileURLToPath(new URL('./feed.mjs', import.meta.url))] }));
        const method = { input: { type: 'object' }, output: { type: 'object' }, errors: {} };
        const rpc = await ctx.rpc.register({ id: 'orchard', methods: { inventory: method, list: method }, events: {} }, {
            async list({ sessionID, tool }) {
                if (!/^(tasks|files|events|skills)_[0-9a-f]{20}_list_(task_servers|servers|event_types|skills)$/.test(tool))
                    throw Error('Expected a bundled listing tool');
                const entry = (await ctx.tool.list()).find(t => t.id === tool);
                if (!entry) throw Error('Missing tool ' + tool);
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
