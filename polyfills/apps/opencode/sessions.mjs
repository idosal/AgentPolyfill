import { randomUUID } from 'node:crypto';
import { openCounter } from './counter.mjs';

// A panel can outlive the original call while the person is reviewing an action.
export function counterSessions(connect = openCounter) {
    const sessions = new Map();
    let closed = false;
    function bound({sessionID, receipt}) {
        const item = sessions.get(sessionID);
        if (!item?.app || item.receipt !== receipt) throw Error('Open the latest counter in this session.');
        return item;
    }
    async function remove(sessionID) {
        const item = sessions.get(sessionID);
        sessions.delete(sessionID);
        await item?.app?.close();
    }
    return {
        async open(sessionID, approve, signal) {
            if (closed) throw Error('The counter has closed.');
            const previous = sessions.get(sessionID);
            const item = {receipt:randomUUID(), approve, app:undefined};
            sessions.set(sessionID, item);
            try {
                await previous?.app?.close();
                const app = await connect();
                if (sessions.get(sessionID) !== item || signal?.aborted) {
                    await app.close();
                    throw Error('The counter has closed.');
                }
                item.app = app;
                return app.result;
            } catch (error) {
                if (sessions.get(sessionID) === item) sessions.delete(sessionID);
                throw error;
            }
        },
        latest(sessionID) {
            const item = sessions.get(sessionID);
            if (!item?.app) return {};
            const {definition, result, tools} = item.app;
            return {receipt:item.receipt, definition, result, tools};
        },
        resource(request) { return bound(request).app.resource(request.method); },
        async increment(request) {
            await bound(request).approve();
            return bound(request).app.increment();
        },
        remove,
        async close() {
            closed = true;
            await Promise.all([...sessions.keys()].map(remove));
        }
    };
}
