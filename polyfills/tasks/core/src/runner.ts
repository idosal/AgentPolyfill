// Follow open tasks by subscription when possible (C17), with polling for
// recovery (C5, C6). Both paths validate the task and share one transition
// and wake decision. When a task finishes,
// vanishes, expires, or asks for input not seen before (C11), the session is told, through
// `onAnnounce`; what it is told is the host's business (a wake, in Codex).

import { ServerError, type TasksConnection } from './connection.ts';
import type { TaskStream } from './subscriptions.ts';
import { repeatsOpenState, TERMINAL, type TaskState, type TaskStatus } from './protocol.ts';
import type { TaskRecord, TaskStore } from './store.ts';
import { describeError } from './untrusted.ts';

export type RunnerOptions = {
    store: TaskStore;
    /** The connection to a server by its name, opened if need be; nothing if it can't be reached. */
    connection: (server: string) => Promise<TasksConnection | undefined>;
    /** Something changed that the session should be told about (a record's `announce` is set). */
    onAnnounce: (t: TaskRecord) => void;
    accepts?: (conn: TasksConnection) => boolean;
    onChange?: (record: TaskRecord) => void;
    log?: (s: string) => void;
    now?: () => number;
    minPollMs?: number;
    defaultPollMs?: number;
};

const MAX_BACKOFF_MS = 5 * 60 * 1000;
/** The most a task's outstanding questions may weigh. */
export const MAX_INPUT_BYTES = 256 * 1024;
/** setTimeout's limit; a longer interval is waited in steps. */
const MAX_TIMER_MS = 2 ** 31 - 1;

export class TaskRunner {
    readonly #o: RunnerOptions;
    readonly #timers = new Map<string, NodeJS.Timeout>();
    readonly #failures = new Map<string, number>();
    readonly #polls = new Map<string, Promise<TaskRecord | undefined>>();
    readonly #listeners = new Map<string, { conn: TasksConnection; stream?: TaskStream }>();
    #stopped = false;

    constructor(o: RunnerOptions) {
        this.#o = o;
    }

    get #now(): number {
        return (this.#o.now ?? Date.now)();
    }

    /** Polls every open task of the store that isn't followed yet (after a restart, from where each left off: C7). */
    start(): void {
        for (const t of this.#o.store.all())
            if (t.outcome === 'open' && !this.#timers.has(t.id) && !this.#polls.has(t.id)) this.schedule(t.id, 0);
    }

    /** Attach before waiting for the first poll. Keep that poll to cover the gap
     * between creation and acknowledgement, then use infrequent safety reads. */
    follow(id: string, conn: TasksConnection): void {
        const t = this.#o.store.get(id);
        if (this.#stopped || t?.outcome !== 'open') return;
        // One created past `working` has its result, error or questions waiting for the first read.
        this.schedule(id, t.status === 'working' ? undefined : 0);
        this.#listen(t, conn);
    }

    #listen(t: TaskRecord, conn: TasksConnection): void {
        const { id } = t;
        const previous = this.#listeners.get(id);
        if (previous?.conn === conn) return;
        previous?.stream?.close();
        if ((t.fingerprint && conn.fingerprint !== t.fingerprint) || !conn.connected ||
            this.#o.accepts?.(conn) === false || TERMINAL.has(t.status)) return;
        // One attempt per task per connection. Declines never turn into a retry loop.
        const entry: { conn: TasksConnection; stream?: TaskStream } = { conn };
        this.#listeners.set(id, entry);
        const current = () => this.#listeners.get(id) === entry && !this.#stopped;
        const fallback = () => {
            if (!current()) return;
            entry.stream?.close();
            entry.stream = undefined;
            const latest = this.#o.store.get(id);
            if (latest?.outcome !== 'open' || this.#polls.has(id)) return;
            const elapsed = this.#now - Date.parse(latest.checkedAt ?? latest.startedAt);
            this.schedule(id, Math.max(0, this.interval(latest) - elapsed));
        };
        entry.stream = conn.listenTask(t.taskId, state => {
            if (!current()) return;
            const store = this.#o.store;
            store.reload();
            const latest = store.get(id);
            if (latest?.outcome !== 'open' || latest.taskId !== t.taskId || latest.startedAt !== t.startedAt ||
                latest.fingerprint !== t.fingerprint || latest.server !== t.server) return this.stopPolling(id);
            if (!conn.connected || this.#o.accepts?.(conn) === false ||
                Date.parse(state.createdAt) !== Date.parse(t.createdAt) ||
                (state.inputRequests && JSON.stringify(state.inputRequests).length > MAX_INPUT_BYTES)) return fallback();
            if (Date.parse(state.lastUpdatedAt) < Date.parse(latest.lastUpdatedAt) || repeatsOpenState(latest, state)) return;
            // Invalidate an older read in flight. It must not undo a delivered
            // question, completion or cancellation when its response arrives.
            this.#polls.delete(id);
            this.#failures.delete(id);
            this.#apply(latest, state);
        }, fallback);
    }

    schedule(id: string, delayMs?: number): void {
        if (this.#stopped) return;
        clearTimeout(this.#timers.get(id));
        const t = this.#o.store.get(id);
        if (!t || t.outcome !== 'open') return;
        const normal = this.interval(t);
        // Keep a safety read before expiry, subject to the minimum polling interval.
        const expiry = t.ttlMs === null ? Infinity : Date.parse(t.createdAt) + t.ttlMs;
        const safety = Math.max(normal, Math.min(30000, expiry - this.#now));
        const wait = Math.min(MAX_TIMER_MS, delayMs ?? (this.#listeners.get(id)?.stream?.acknowledged ? safety : normal));
        const timer = setTimeout(() => void this.poll(id).catch((e) => this.#o.log?.(`[${id}] poll failed (${describeError(e)})`)), wait);
        timer.unref?.();
        this.#timers.set(id, timer);
    }

    /** The server's interval (C5), with a floor; the default when it gave none. */
    interval(t: TaskRecord): number {
        return Math.max(this.#o.minPollMs ?? 1000, t.pollIntervalMs ?? this.#o.defaultPollMs ?? 5000);
    }

    stopPolling(id: string): void {
        const listener = this.#listeners.get(id);
        this.#listeners.delete(id);
        listener?.stream?.close();
        clearTimeout(this.#timers.get(id));
        this.#timers.delete(id);
        this.#polls.delete(id);
        this.#failures.delete(id);
    }

    /** One `tasks/get` for a task, and what follows from the answer. */
    poll(id: string): Promise<TaskRecord | undefined> {
        if (this.#stopped) return Promise.resolve(undefined);
        const pending = this.#polls.get(id);
        if (pending) return pending;
        clearTimeout(this.#timers.get(id));
        this.#timers.delete(id);
        // A cancellation or shutdown can invalidate the read while either request is pending.
        const current = (): boolean => this.#polls.get(id) === poll;
        const poll = Promise.resolve().then(() => this.#read(id, current)).finally(() => {
            if (current()) this.#polls.delete(id);
        });
        this.#polls.set(id, poll);
        return poll;
    }

    async #read(id: string, current: () => boolean): Promise<TaskRecord | undefined> {
        const store = this.#o.store;
        if (!current()) return store.get(id);
        store.reload();
        const t = store.get(id);
        if (!t || t.outcome !== 'open') { this.stopPolling(id); return t; }
        const log = (s: string) => this.#o.log?.(`[${id}] ${s}`);
        // The TTL backstop: past createdAt + ttlMs, a task that still hasn't finished may be considered unusable.
        if (t.ttlMs !== null && this.#now > Date.parse(t.createdAt) + t.ttlMs + this.interval(t)) {
            log('its time to live has passed with no result');
            return this.#finish(t, 'expired');
        }
        const stillOpen = () => {
            if (!current()) return false;
            store.reload();
            const latest = store.get(id);
            return latest?.outcome === 'open' && latest.taskId === t.taskId &&
                latest.server === t.server && latest.startedAt === t.startedAt && latest.fingerprint === t.fingerprint;
        };
        const conn = await this.#o.connection(t.server);
        if (!stillOpen()) return store.get(id);
        if (!conn) return this.#retry(t, 'the server could not be reached');
        // The task belongs to the server it started on: if that name now leads somewhere else, the task id
        // (which may be a bearer token) is not sent there.
        if (t.fingerprint && conn.fingerprint !== t.fingerprint) {
            log('the server of that name is now reached in another way; the task is left alone');
            return this.#finish(t, 'refused', `the server named ${t.server} in your config is no longer the one the task started on`);
        }
        const permitted = () => this.#o.accepts?.(conn) !== false;
        const withdrawn = () => {
            this.stopPolling(id);
            return this.#retry(t, 'the connection is no longer available');
        };
        if (!permitted()) return withdrawn();
        this.#listen(t, conn);
        let answer;
        try {
            answer = await conn.getTask(t.taskId, t.status);
        } catch (e) {
            if (!stillOpen()) return store.get(id);
            if (!permitted()) return withdrawn();
            if (e instanceof ServerError && e.code === -32602) {
                log('the server no longer knows this task');
                return this.#finish(t, 'gone');
            }
            return this.#retry(t, describeError(e));
        }
        if (!stillOpen()) return store.get(id);
        if (!permitted()) return withdrawn();
        this.#failures.delete(id);
        if ('invalid' in answer) {
            log(`refused the server's answer: ${answer.invalid}`);
            return this.#finish(t, 'refused', answer.invalid);
        }
        if (Date.parse(answer.createdAt) !== Date.parse(t.createdAt))
            return this.#finish(t, 'refused', 'the server reused this task ID for a different task');
        if (answer.inputRequests && JSON.stringify(answer.inputRequests).length > MAX_INPUT_BYTES) {
            log('its questions were larger than this plugin takes');
            return this.#finish(t, 'refused', 'its questions were larger than this plugin takes (256 KB)');
        }
        if (Date.parse(answer.lastUpdatedAt) < Date.parse(t.lastUpdatedAt)) {
            this.schedule(id);
            return t;
        }
        return this.#apply(t, answer);
    }

    #apply(t: TaskRecord, answer: TaskState): TaskRecord {
        const { id } = t;
        const store = this.#o.store;
        const before = t.status;
        const message = t.statusMessage;
        let told = false;
        const updated = store.update(id, (r) => {
            // Another window can have cancelled it since it was read.
            if (r.outcome !== 'open') return;
            r.status = answer.status;
            r.statusMessage = answer.statusMessage;
            r.lastUpdatedAt = answer.lastUpdatedAt;
            r.ttlMs = answer.ttlMs;
            r.pollIntervalMs = answer.pollIntervalMs;
            r.checkedAt = new Date(this.#now).toISOString();
            r.inputRequests = answer.status === 'input_required' ? answer.inputRequests : undefined;
            if (answer.status === 'completed') r.result = answer.result;
            if (answer.status === 'failed') r.error = answer.error;
            if (TERMINAL.has(answer.status)) {
                r.outcome = answer.status as 'completed' | 'failed' | 'cancelled';
                r.announce = 'finished';
                told = true;
            } else if (answer.status === 'input_required') {
                // Only requests not put to the session before (C11).
                const fresh = Object.keys(answer.inputRequests ?? {}).filter((k) => !r.seenKeys.includes(k) && !r.answeredKeys.includes(k));
                if (fresh.length) {
                    r.seenKeys.push(...fresh);
                    r.announce = 'input';
                    told = true;
                }
            }
        });
        if (updated?.outcome !== 'open') this.stopPolling(id);
        if (!updated) return t;
        if (before !== updated.status) this.#o.log?.(`${before} \u2192 ${updated.status}`);
        if (before !== updated.status || updated.outcome !== 'open' || message !== updated.statusMessage) this.#o.onChange?.(updated);
        if (told) this.#o.onAnnounce(updated);
        if (updated.outcome === 'open') this.schedule(id);
        return updated;
    }

    #retry(t: TaskRecord, why: string): TaskRecord {
        const n = (this.#failures.get(t.id) ?? 0) + 1;
        this.#failures.set(t.id, n);
        const delay = Math.min(MAX_BACKOFF_MS, this.interval(t) * 2 ** Math.min(n, 10));
        this.#o.log?.(`[${t.id}] ${why}; trying again in ${Math.round(delay / 1000)} s`);
        this.schedule(t.id, delay);
        return t;
    }

    #finish(t: TaskRecord, outcome: 'expired' | 'gone' | 'refused', why?: string): TaskRecord {
        this.stopPolling(t.id);
        let ended = false;
        const r = this.#o.store.update(t.id, (x) => {
            if (x.outcome !== 'open') return;
            ended = true;
            x.outcome = outcome;
            x.announce = 'finished';
            x.checkedAt = new Date(this.#now).toISOString();
            if (why) x.refused = why;
        });
        if (!r || !ended) return r ?? t;
        this.#o.onChange?.(r);
        this.#o.onAnnounce(r);
        return r;
    }

    stop(): void {
        this.#stopped = true;
        for (const entry of this.#listeners.values()) entry.stream?.close();
        this.#listeners.clear();
        for (const t of this.#timers.values()) clearTimeout(t);
        this.#timers.clear();
        this.#polls.clear();
        this.#failures.clear();
    }
}

export const isTerminal = (s: TaskStatus): boolean => TERMINAL.has(s);
