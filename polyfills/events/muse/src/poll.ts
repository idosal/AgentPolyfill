import { setTimeout as delay } from 'node:timers/promises';
import type { UpstreamConfig } from '../../core/src/upstream.ts';
import { secrets } from '../../core/src/untrusted.ts';
import { EventsConnection, type Occurrence, type PublisherAccess } from '../../core/src/events-client.ts';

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
        if (!names.includes(name)) throw Error('Choose an advertised event from this source: ' + JSON.stringify(names));
        let cursor: string | null = null;
        // Ignore replayed occurrences older than this watch, including on the initial poll.
        while (!signal.aborted) {
            const page = await wire.poll({ name, arguments: {}, cursor, maxEvents: 1 });
            signal.throwIfAborted();
            const match = page.events.find(e => e.name === name && e.eventId && Date.parse(e.timestamp) >= started);
            if (match) {
                publisherAccess?.check();
                return publisherAccess ? secrets.scrubDeep(match) : match;
            }
            if (typeof page.cursor !== 'string' || !page.cursor) throw Error('No usable cursor from publisher.');
            cursor = page.cursor;
            await delay(Math.min(2147483647, Math.max(1000, page.nextPollMs ?? 5000)), undefined, { signal });
        }
    } finally {
        signal.removeEventListener('abort', stop);
        await wire.close();
    }
}
