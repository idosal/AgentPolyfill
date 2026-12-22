import { setTimeout as delay } from 'node:timers/promises';
import type { UpstreamConfig } from '../../core/src/upstream.ts';
import { errorCode, secrets } from '../../core/src/untrusted.ts';
import { EventsConnection, EventsError, type Occurrence, type PublisherAccess } from '../../core/src/events-client.ts';

/** Answers that end the wait: the publisher has no such event, or not for this caller. Any other failure may pass. */
const REFUSED = new Set<unknown>([EventsError.NotFound, EventsError.Forbidden, EventsError.Unsupported, -32602, -32601]);
const refused = (e: unknown) => REFUSED.has(errorCode(e)) || [401, 403].includes((e as { status?: number })?.status ?? 0);
const MAX_BACKOFF_MS = 30000;

export async function nextOccurrence(url: string | UpstreamConfig, source: string, name: string, signal: AbortSignal, publisherAccess?: PublisherAccess): Promise<Occurrence | undefined> {
    const started = Date.now();
    const wire = new EventsConnection(source, typeof url === 'string' ? { url } : url, {publisherAccess});
    const stop = () => { void wire.close(); };
    signal.addEventListener('abort', stop, { once: true });
    try {
        signal.throwIfAborted();
        await wire.connect(10000);
        signal.throwIfAborted();
        const names = (await wire.list()).filter(e => e.delivery.includes('poll')).map(e => e.name);
        if (!names.includes(name) && !(await wire.find(name))?.delivery.includes('poll')) throw Error('Choose an advertised event from this source: ' + JSON.stringify(names));
        let cursor: string | null = null;
        // What the publisher replays first counts only if it is as new as this watch. After that its cursor
        // says what is new: its clock may be behind this one.
        let replaying = true;
        // A publisher without replay gives no cursor: it is asked from now on each time, and may give an event again.
        const old = new Set<string>();
        let backoff = 1000;
        while (!signal.aborted) {
            let page: Awaited<ReturnType<typeof wire.poll>>;
            try {
                if (!wire.connected) await wire.connect(10000);
                page = await wire.poll({ name, arguments: {}, cursor, maxEvents: 1 });
            } catch (e) {
                signal.throwIfAborted();
                publisherAccess?.check();
                if (refused(e)) throw e;
                await delay(backoff, undefined, { signal });
                backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
                continue;
            }
            backoff = 1000;
            signal.throwIfAborted();
            const match = page.events.find(e => e.name === name && e.eventId && !old.has(e.eventId) && (!replaying || Date.parse(e.timestamp) >= started));
            if (match) {
                publisherAccess?.check();
                return publisherAccess ? secrets.scrubDeep(match) : match;
            }
            const before = old.size;
            for (const e of page.events) if (old.size < 10000) old.add(e.eventId);
            cursor = page.cursor ?? null;
            if (!page.hasMore) replaying = false;
            // More is waiting: at once, unless this page brought nothing new.
            else if (old.size > before) continue;
            await delay(Math.min(2147483647, Math.max(1000, page.nextPollMs ?? 5000)), undefined, { signal });
        }
    } finally {
        signal.removeEventListener('abort', stop);
        await wire.close();
    }
}
