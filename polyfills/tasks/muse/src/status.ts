// Muse and Grok check a handle on demand. Buffer only the latest state and
// consume it after the normal owner checks. A buffered question cannot
// authorize an answer or cancellation.
import type { TasksConnection } from '../../core/src/connection.ts';
import type { TaskStream } from '../../core/src/subscriptions.ts';
import { repeatsOpenState, TERMINAL, type TaskState } from '../../core/src/protocol.ts';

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
