import { createHash } from 'node:crypto';

// Only the digest of a launch configuration is used to match negative
// results. Credentials and arguments stay out of discovery records.
export function discoveryKey(config: unknown): string {
    return createHash('sha256').update(JSON.stringify(config)).digest('hex');
}

// One instance per adapter. No idle polling or persisted launch arguments.
export class DiscoveryRetry {
    #records = new Map<string, { identity: string; at: number; wait: number }>();
    blocked(name: string, identity: string, now = performance.now()) {
        const record = this.#records.get(name);
        if (!record) return false;
        if (record.identity !== identity || now < record.at) {
            this.clear(name);
            return false;
        }
        return now - record.at < record.wait;
    }
    miss(name: string, identity: string, at = performance.now()) {
        const prior = this.#records.get(name);
        const wait = prior?.identity === identity && at >= prior.at ? Math.min(300_000, prior.wait * 2) : 60_000;
        this.#records.set(name, { identity, at, wait });
    }
    clear(name: string) { this.#records.delete(name); }
}

// Leave the original requests joinable. Remove the timer as soon as they finish.
export async function waitForDiscovery(work: Promise<unknown>, budget = 1500): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    try {
        await Promise.race([work, new Promise<void>(resolve => { timer = setTimeout(resolve, budget); })]);
    } finally { clearTimeout(timer); }
}
