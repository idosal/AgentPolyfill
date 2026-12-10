import { randomUUID } from 'node:crypto';

type Selection = {
    source: string;
    publisher: string;
    uri: string;
    reference?: string;
    manifest: string;
    identity: string;
};

// Grok owns the permission card. This receipt pins exactly what its read call may fetch.
export class PendingPublicReads {
    private entries = new Map<string, { selection: Selection; expires: number }>();
    private readonly clock: () => number;
    constructor(clock = Date.now) { this.clock = clock; }

    prepare(selection: Selection) {
        const now = this.clock();
        for (const [id, entry] of this.entries) {
            if (entry.expires <= now) this.entries.delete(id);
        }
        if (this.entries.size >= 256) throw Error('Too many pending guide reads. Try again after five minutes.');
        const request = randomUUID();
        this.entries.set(request, { selection, expires: now + 300_000 });
        const { source, publisher, uri, reference } = selection;
        return { source, publisher, uri, ...(reference && { reference }), request };
    }

    take(args: Record<string, unknown>): Selection {
        const id = args.request;
        if (typeof id !== 'string') throw Error('Prepare a fresh guide read.');
        const entry = this.entries.get(id);
        if (!entry || entry.expires <= this.clock()) throw Error('Prepare a fresh guide read.');
        const selection = entry.selection;
        if (args.source !== selection.source || args.publisher !== selection.publisher || args.uri !== selection.uri || args.reference !== selection.reference)
            throw Error('Use the exact publisher and files from the prepared read.');
        this.entries.delete(id);
        return selection;
    }

    clear() { this.entries.clear(); }
}
