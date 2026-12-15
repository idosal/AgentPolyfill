// Task status is an extension of subscriptions/listen, independent of MCP Events.
// The SDK's core subscription filter doesn't model taskIds. Route our own IDs
// on the negotiated transport, leaving its catalog subscriptions untouched.
import type { Transport } from '@modelcontextprotocol/client';
import { readGetResult, type TaskState } from './protocol.ts';

type Json = Record<string, unknown>;
const object = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);
const KEY = 'io.modelcontextprotocol/subscriptionId';
const PREFIX = 'agentpolyfill-task-status:';
const ACK_MS = 5000;
const MAX_STREAMS = 32;

export type TaskStream = { readonly acknowledged: boolean; close(): void };

export class TaskSubscriptions {
    readonly #transport: Transport;
    readonly #http: boolean;
    readonly #streams = new Map<string, { receive(message: Json): void; end(): void }>();
    #next = 0;
    #unsupported = false;

    constructor(transport: Transport, http: boolean) {
        this.#transport = transport;
        this.#http = http;
    }

    receive(message: unknown): boolean {
        if (!object(message)) return false;
        const params = object(message.params) ? message.params : undefined;
        const key = message.method === undefined ? message.id
            : message.method === 'notifications/cancelled' ? params?.requestId
            : params && object(params._meta) ? params._meta[KEY] : undefined;
        if (typeof key !== 'string' || !key.startsWith(PREFIX) || (message.method !== undefined && message.id !== undefined)) return false;
        // Late traffic for retired IDs must never reach a different consumer.
        this.#streams.get(key)?.receive(message);
        return true;
    }

    listen(taskId: string, meta: Json, update: (task: TaskState) => void, disconnected: () => void): TaskStream | undefined {
        if (this.#unsupported || this.#streams.size >= MAX_STREAMS) return;
        const id = PREFIX + (++this.#next);
        const controller = new AbortController();
        let acknowledged = false;
        const send = this.#transport.send.bind(this.#transport);
        const finish = (remote: boolean, cancel: boolean) => {
            if (!this.#streams.delete(id)) return;
            clearTimeout(timer);
            controller.abort();
            if (cancel && !this.#http) {
                // Cancel the listen request only. Task cancellation is always tasks/cancel.
                void send({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id } }).catch(() => {});
            }
            if (remote) disconnected();
        };
        const end = () => finish(true, false);
        const fallback = () => finish(true, true);
        const timer = setTimeout(fallback, ACK_MS);
        timer.unref?.();
        this.#streams.set(id, { end, receive: message => {
            if (message.method === undefined || message.method === 'notifications/cancelled') {
                if (object(message.error) && message.error.code === -32601) this.#unsupported = true;
                return end();
            }
            const p = message.params;
            if (!object(p)) return fallback();
            if (!acknowledged) {
                const ids = object(p.notifications) && p.notifications.taskIds;
                if (message.method !== 'notifications/subscriptions/acknowledged' ||
                    !Array.isArray(ids) || ids.length !== 1 || ids[0] !== taskId) return fallback();
                acknowledged = true;
                clearTimeout(timer);
                return;
            }
            if (message.method !== 'notifications/tasks') return fallback();
            const state = readGetResult(taskId, p);
            if ('invalid' in state) return fallback();
            try { update(state); } catch { fallback(); }
        } });
        try {
            void send({ jsonrpc: '2.0', method: 'subscriptions/listen', id,
                params: { _meta: meta, notifications: { taskIds: [taskId] } } } as never,
                { requestSignal: controller.signal, onRequestStreamEnd: end }).catch(end);
        } catch { end(); }
        return { get acknowledged() { return acknowledged && !controller.signal.aborted; }, close: () => finish(false, true) };
    }

    shutdown(): void {
        for (const stream of this.#streams.values()) stream.end();
    }
}
