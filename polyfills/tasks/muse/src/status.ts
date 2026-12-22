// Muse and Grok check a handle on demand. Buffer only the latest state and
// consume it after the normal owner checks. A buffered question cannot
// authorize an answer or cancellation.
import type { TasksConnection } from '../../core/src/connection.ts';
import type { TaskStream } from '../../core/src/subscriptions.ts';
import { repeatsOpenState, TERMINAL, type TaskState } from '../../core/src/protocol.ts';

const HOUR = 3600000;
/** The most handles one session or connector keeps. */
export const MAX_HANDLES = 64;
/** With that many, a handle whose server last answered about it longer ago than this gives way to a new job. */
export const IDLE_MS = HOUR;
/** What `run_task` says about its handle. */
export const HANDLE_LIFE = 'Keep its handle: it works for the time limit the publisher sets for the job, or, without one, until 7 days after the last check.';

/**
 * When a handle expires, by the state the server has just given: while the job runs, at the time limit it sets
 * (counted from the job's creation), and a week from now where it sets none. A finished job is kept ten minutes at most.
 */
export function handleExpiry(state: TaskState, now = Date.now()): number {
    const limit = state.ttlMs === null ? now + 7 * 24 * HOUR : Date.parse(state.createdAt) + state.ttlMs;
    return TERMINAL.has(state.status) ? Math.min(limit, now + HOUR / 6) : limit;
}

/**
 * A task as it is known once it has been created. The answer that creates one says only its status, so one
 * that starts past `working` is read for its result, error or questions. If that read fails, the handle is
 * followed like any other: without them it is neither finished nor waiting.
 */
export async function createdTask(wire: TasksConnection, seed: TaskState): Promise<TaskState> {
    if (seed.status === 'working') return seed;
    const read = await wire.getTask(seed.taskId, seed.status).catch(() => undefined);
    return read && !('invalid' in read) && Date.parse(read.createdAt) === Date.parse(seed.createdAt) ? read : { ...seed, status: 'working' };
}

export function pendingStatus(wire: TasksConnection, initial: TaskState) {
    let latest: TaskState | undefined;
    if (!TERMINAL.has(initial.status)) {
        let stream: TaskStream | undefined;
        stream = wire.listenTask(initial.taskId, state => {
            if (initial.taskId !== state.taskId || Date.parse(initial.createdAt) !== Date.parse(state.createdAt)) {
                latest = undefined;
                return stream?.close();
            }
            if (Date.parse(state.lastUpdatedAt) < Date.parse((latest ?? initial).lastUpdatedAt)) return;
            latest = state;
            if (TERMINAL.has(state.status)) stream?.close();
        }, () => {});
    }
    return (current: TaskState) => {
        const state = latest;
        latest = undefined;
        if (state && state.taskId === current.taskId && Date.parse(state.createdAt) === Date.parse(current.createdAt)
            && Date.parse(state.lastUpdatedAt) >= Date.parse(current.lastUpdatedAt) && !repeatsOpenState(current, state)) return state;
    };
}
