import { createHash } from 'node:crypto';
import type { ServerResponse } from 'node:http';

export type LiveCatalog = {
    describe(): Promise<string>;
    revision(): string;
};
export const digest = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 20);

// The reader negotiates the 2025 Streamable HTTP revisions. A capable client
// can leave an authenticated GET open to receive catalog invalidations.
export function catalogStream(catalog: LiveCatalog, trace = false, interval = 500) {
    const listeners = new Set<ServerResponse>();
    let last: string | undefined;
    let listed: string | undefined;
    const revision = () => { try { return catalog.revision(); } catch { return 'unavailable'; } };
    const record = (event: string, hash?: string) => {
        if (trace) process.stderr.write(JSON.stringify({ at: Date.now(), event, roster: revision(), listeners: listeners.size,
            ...(hash && { result: hash }) }) + '\n');
    };
    const message = 'event: message\ndata: {"jsonrpc":"2.0","method":"notifications/tools/list_changed"}\n\n';
    const timer = setInterval(() => {
        if (!listeners.size && !trace) return;
        const now = revision();
        if (last !== undefined && now !== last) {
            for (const res of listeners) if (!res.write(message)) res.destroy();
            record('roster_changed');
        }
        last = now;
    }, interval);
    timer.unref();
    return {
        record,
        listed(value: string) { listed = value; },
        open(res: ServerResponse) {
            if (listeners.size >= 8) { res.writeHead(429, { 'Retry-After': '5' }); res.end(); return; }
            res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform' });
            res.write(': connected\n\n');
            if (last === undefined) last = revision();
            listeners.add(res);
            record('stream_open');
            // A stateless client can close its GET after listing tools and
            // reconnect after a roster change. Bring that stream up to date.
            if (listed !== undefined && listed !== revision()) {
                res.write(message);
                record('reconnect_invalidation');
            }
            const heartbeat = setInterval(() => { if (!res.write(': keepalive\n\n')) res.destroy(); }, 20_000);
            heartbeat.unref();
            res.once('close', () => { clearInterval(heartbeat); listeners.delete(res); record('stream_close'); });
        },
        close() {
            clearInterval(timer);
            for (const res of listeners) res.end();
            listeners.clear();
        }
    };
}
