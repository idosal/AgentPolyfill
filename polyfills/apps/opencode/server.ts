import { Plugin } from '@opencode/plugin';
import { Counter } from './rpc.ts';
import { counterSessions } from './sessions.mjs';

export default Plugin.define({
    id: 'mcp-app-counter',
    async setup(ctx) {
        const sessions = counterSessions();
        const rpc = await ctx.rpc.register(Counter, {
            latest: async raw => sessions.latest((raw as {sessionID:string}).sessionID),
            resource: raw => sessions.resource(raw),
            increment: raw => sessions.increment(raw)
        });
        const registration = await ctx.tool.transform(editor => editor.add({
            name: 'show_app_counter', description: 'Open a counter for the terminal MCP Apps demo.',
            input: {type:'object', properties:{}}, options: {codemode:false},
            async execute(_input, call) {
                const result = await sessions.open(call.sessionID, () => ctx.permission.assert({
                    sessionID:call.sessionID, agent:call.agent,
                    source:{type:'tool', messageID:call.messageID, id:call.id},
                    action:'mcp_app_counter_increment', resources:['counter'], metadata:{tool:'increment'}
                }), call.signal);
                await rpc.events.emit('ready', {sessionID:call.sessionID});
                return {content:'Counter opened at ' + result.structuredContent.count + '. Use /mcp-app to view it.'};
            }
        }));
        const watching = new AbortController();
        const deleted = (async () => {
            for await (const event of ctx.event.subscribe({types:['session.deleted'], signal:watching.signal})) {
                await sessions.remove(event.data.sessionID);
            }
        })();
        // Stop accepting calls if the session lifecycle stream disappears.
        void deleted.then(() => sessions.close(), () => sessions.close());
        return async () => {
            watching.abort();
            await sessions.close();
            await Promise.all([deleted.catch(() => {}), registration.dispose(), rpc.dispose()]);
        };
    }
});
