import { DiscoveryRetry, discoveryKey } from './discovery.ts';

type Probe = (key: string, defer: (at?: number) => void, retry: boolean) => Promise<void>;

// Each adapter supplies its own eligible servers and permission checks. Only
// a negative extension negotiation opts a server in for later discovery.
export class EventRechecks {
    #retry = new DiscoveryRetry();
    #checks = new Map<string, { key: string; probe: Probe }>();
    #pending = new Map<string, Promise<void>>();

    readonly #unavailable: { name: string }[];
    constructor(unavailable: { name: string }[] = []) { this.#unavailable = unavailable; }

    async start(name: string, cfg: unknown, probe: Probe) {
        const key = discoveryKey([name, cfg]);
        const defer = (at?: number) => {
            this.#checks.set(name, { key, probe });
            this.#retry.miss(name, key, at ?? Date.now());
        };
        await probe(key, defer, false);
    }

    async refresh(tool: unknown, args: unknown) {
        if (tool !== 'list_event_types' && tool !== 'watch_event') return;
        const only = (args as { server?: unknown } | null)?.server;
        if (tool === 'watch_event' && !only) return;
        const jobs: Promise<void>[] = [];
        for (const [name, { key, probe }] of this.#checks) {
            if (only !== undefined && name !== only) continue;
            let work = this.#pending.get(name);
            if (!work) {
                if (this.#retry.blocked(name, key, Date.now())) continue;
                // A previous retry may have failed to connect. Replace its diagnostic.
                const old = this.#unavailable.findIndex(row => row.name === name);
                if (old >= 0) this.#unavailable.splice(old, 1);
                let negative = false;
                work = probe(key, () => { negative = true; }, true).catch(error => {
                    negative = true;
                    throw error;
                }).finally(() => {
                    this.#pending.delete(name);
                    if (negative) this.#retry.miss(name, key, Date.now());
                    else { this.#checks.delete(name); this.#retry.clear(name); }
                });
                this.#pending.set(name, work);
            }
            jobs.push(work);
        }
        await Promise.all(jobs);
    }
}
