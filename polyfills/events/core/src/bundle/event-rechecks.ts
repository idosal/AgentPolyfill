import { DiscoveryRetry, discoveryKey, waitForDiscovery } from './discovery.ts';

/** `defer` says the server is to be asked again: it offers no events now, or (`unreachable`) it could not be asked. */
type Probe = (key: string, defer: (at?: number, unreachable?: boolean) => void, retry: boolean) => Promise<void>;

// Each adapter supplies its own eligible servers and permission checks. A server
// that offers no events, or could not be reached, is looked at again when a tool
// asks about it, and by itself while a saved watch waits for it.
export class EventRechecks {
    #retry = new DiscoveryRetry();
    #checks = new Map<string, { key: string; probe: Probe; unreachable: boolean }>();
    #pending = new Map<string, Promise<void>>();

    readonly #unavailable: { name: string }[];
    constructor(unavailable: { name: string }[] = []) { this.#unavailable = unavailable; }

    async start(name: string, cfg: unknown, probe: Probe) {
        const key = discoveryKey([name, cfg]);
        const defer = (at?: number, unreachable = false) => {
            this.#checks.set(name, { key, probe, unreachable });
            this.#retry.miss(name, key, at ?? Date.now());
        };
        await probe(key, defer, false);
    }

    /** From an adapter's timer: asks the servers that saved watches wait for again, as often as the back-off allows. */
    revisit(servers: Iterable<string>) {
        for (const server of servers) this.refresh('watch_event', { server }).catch(() => {});
    }

    async refresh(tool: unknown, args: unknown) {
        if (tool !== 'list_event_types' && tool !== 'watch_event') return;
        const only = (args as { server?: unknown } | null)?.server;
        if (tool === 'watch_event' && !only) return;
        const jobs: Promise<void>[] = [];
        for (const [name, check] of this.#checks) {
            if (only !== undefined && name !== only) continue;
            const { key, probe, unreachable } = check;
            let work = this.#pending.get(name);
            if (!work) {
                if (this.#retry.blocked(name, key, Date.now())) continue;
                // A previous try may have failed to connect. This one replaces its diagnostic.
                const old = this.#unavailable.find(row => row.name === name);
                let negative = false;
                work = probe(key, (_at, away = false) => { negative = true; check.unreachable = away; }, true).catch(error => {
                    negative = true;
                    throw error;
                }).finally(() => {
                    this.#pending.delete(name);
                    if (old && this.#unavailable.includes(old)) this.#unavailable.splice(this.#unavailable.indexOf(old), 1);
                    if (negative) this.#retry.miss(name, key, Date.now());
                    else { this.#checks.delete(name); this.#retry.clear(name); }
                });
                this.#pending.set(name, work);
            }
            // The whole list is not kept waiting for a server that is still away.
            jobs.push(unreachable && only === undefined ? waitForDiscovery(work) : work);
        }
        await Promise.all(jobs);
    }
}
