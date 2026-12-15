// Each catalog belongs to one negotiated connection. Even two connections to
// the same executable can have different capabilities, sessions and accounts.
import type { Client, Transport } from '@modelcontextprotocol/client';
import { LocalError } from './untrusted.ts';

// Include every SDK-validated field in approval comparisons. Symbol keys
// participate in deep equality and stay out of JSON and model-facing schemas.
export const TOOL_DEFINITION = Symbol('approved tool definition');

type Page<T> = { tools: T[]; ttlMs?: unknown };

export class ToolCatalog<T extends { name: string }> {
    #pending?: Promise<T[]>;
    #cached?: T[];
    #expires = 0;
    #generation = 0;
    #read: () => Promise<Page<T>>;

    #cacheable = true;
    #subscribe?: () => void;

    constructor(transport: Transport, read: () => Promise<Page<T>>,
        client?: Pick<Client, 'getServerCapabilities' | 'getNegotiatedProtocolVersion' | 'listen'>) {
        // Only an advertised, cacheable modern catalog needs a stream. No
        // extra work on zero-TTL reads. Don't delay the first list for an
        // acknowledgement or reuse entries across a subscription gap.
        if (client && (client.getNegotiatedProtocolVersion() ?? '') >= '2026-07-28' &&
            client.getServerCapabilities()?.tools?.listChanged === true) {
            this.#cacheable = false;
            this.#subscribe = () => {
                this.#subscribe = undefined;
                void client.listen({ toolsListChanged: true }, { timeout: 5000 }).then(subscription => {
                    this.#cacheable = true;
                    return subscription.closed;
                }).catch(() => {}).finally(() => {
                    this.#cacheable = false;
                    this.#cached = undefined;
                });
            };
        }
        this.#read = read;
        const receive = transport.onmessage;
        transport.onmessage = (msg, extra) => {
            if ('method' in msg && msg.method === 'notifications/tools/list_changed') {
                this.#generation++;
                this.#cached = undefined;
            }
            receive?.(msg, extra);
        };
        // Keep SDK aggregation, per-page validation and HTTP header filtering.
        // Stop before sending a second request with the same cursor, even if
        // the server changes the contents of the page each time.
        const send = transport.send.bind(transport);
        const seen = new Set<string>();
        transport.send = async (msg, options) => {
            if ('method' in msg && msg.method === 'tools/list') {
                const cursor = msg.params?.cursor;
                if (cursor === undefined) seen.clear();
                else {
                    if (typeof cursor !== 'string' || !cursor || cursor.length > 8192 || seen.has(cursor)) {
                        throw new LocalError('Invalid or repeated tools/list cursor');
                    }
                    seen.add(cursor);
                }
            }
            return send(msg, options);
        };
    }

    read(force = false): Promise<T[]> {
        // An approval can arrive during discovery. Its validation must start
        // after the approval, even when an earlier list is still in flight.
        if (this.#pending) return force ? this.#pending.then(() => this.read(true)) : this.#pending;
        if (!force && this.#cached && performance.now() < this.#expires) return Promise.resolve(this.#cached);
        this.#cached = undefined;
        const pending = this.#refresh().finally(() => { this.#pending = undefined; });
        this.#pending = pending;
        return pending;
    }

    async #refresh() {
        for (let attempt = 0; attempt < 2; attempt++) {
            const start = performance.now(), generation = this.#generation;
            const { tools, ttlMs } = await this.#read();
            if (generation !== this.#generation) continue;
            if (new Set(tools.map(t => t.name)).size !== tools.length) throw new LocalError('Duplicate tool name in tools/list');
            if (typeof ttlMs === 'number' && Number.isSafeInteger(ttlMs) && ttlMs > 0) {
                if (!this.#cacheable) {
                    this.#subscribe?.();
                    return tools;
                }
                this.#expires = start + Math.min(ttlMs, 30000);
                this.#cached = tools;
            }
            return tools;
        }
        throw new LocalError('The tool list changed during discovery. Try again.');
    }
}
