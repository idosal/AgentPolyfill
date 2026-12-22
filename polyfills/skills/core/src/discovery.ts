import { DiscoveryRetry, waitForDiscovery } from '../../../events/core/src/bundle/discovery.ts';
export { discoveryKey } from '../../../events/core/src/bundle/discovery.ts';

export const RECHECK_MS = 60_000;

// Only register names after the host has applied its publisher and user filters.
// Work is scoped to one app. Never share catalogs, credentials or promises
// between instances, even when two publishers use identical names.
export class SkillChecks {
    readonly eligible = new Set<string>();
    readonly pending = new Map<string, Promise<void>>();
    readonly retry = new DiscoveryRetry();
    run(name: string, fn: () => Promise<void>): Promise<void> {
        const joining = this.pending.get(name);
        if (joining) return joining;
        const work = Promise.resolve().then(fn).finally(() => this.pending.delete(name));
        this.pending.set(name, work);
        return work;
    }
    async list(only: string | undefined, fn: (name: string) => Promise<void>) {
        const names = only === undefined ? [...this.eligible] : this.eligible.has(only) ? [only] : [];
        const work = Promise.all(names.map(name => this.run(name, () => fn(name))));
        if (only !== undefined) await work;
        else await waitForDiscovery(work);
        return this.progress(only);
    }
    progress(only?: string) {
        const names = [...this.pending.keys()].filter(name => only === undefined || name === only);
        return names.length ? 'Still checking ' + names.map(name => JSON.stringify(name)).join(', ') + '. List skills again for updates.' : '';
    }
    clearNotes(name: string, app: { unavailable: { name: string }[]; without: string[]; skipped?: string[] }) {
        for (const list of [app.without, app.skipped ?? []]) {
            const i = list.indexOf(name);
            if (i >= 0) list.splice(i, 1);
        }
        for (let i = app.unavailable.length - 1; i >= 0; i--) if (app.unavailable[i]!.name === name) app.unavailable.splice(i, 1);
    }
}

/** What follows a server's line in list_skills when its last listing failed; `why` is describeError's text. */
export const listFailure = (why: string | undefined) =>
    why === undefined ? '' : ` Its skills could not be listed (${why}), so some may be missing here. List skills again to retry.`;

export function partialStatus(status: string, pending: string) {
    if (!pending) return status;
    return [status.replace(/^None of your (?:configured )?MCP servers[^\n]*\n?/, ''), pending].filter(Boolean).join('\n');
}
