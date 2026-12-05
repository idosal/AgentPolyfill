// The question before a call, as the server side of the plugin keeps it. OpenCode's own permission prompt shows
// the name of an action and not its text, so the plugin shows its question itself: in the terminal or the Desktop
// window that shows the session the call is from (src/tui.ts, src/gui.ts), never in another.
//
// A question is announced, and taken by the frontend showing its session, which gets a proof that only it can
// answer with, once. One that no frontend takes in `seen` milliseconds is not asked: nobody is there to see it.
// One that is taken and not answered in `answer` milliseconds isn't either. A session's questions are asked one
// after another, in the order the calls came.

import { randomUUID } from 'node:crypto';

export type Action = 'accept' | 'decline' | 'cancel';
export type Outcome = Action | { unavailable: string };
type Open = { ticket: string; proof?: string; title: string; message: string; finish: (o: Outcome) => void; taken: () => void };

export const TIMES = { seen: 90_000, answer: 10 * 60_000 };

export class Questions {
    readonly #open = new Map<string, Open>();
    /** The question each session has last asked, or is asking: the next one waits for it. */
    readonly #queue = new Map<string, Promise<unknown>>();
    readonly #announce: (sessionID: string, ticket: string) => Promise<void>;
    readonly #times: typeof TIMES;
    #stopped = false;

    constructor(announce: (sessionID: string, ticket: string) => Promise<void>, times = TIMES) {
        this.#announce = announce;
        this.#times = times;
    }

    /** The question waiting for a frontend to take it, for a window that has just opened the session. */
    pending(sessionID: string): { ticket?: string } {
        const q = this.#open.get(sessionID);
        return q && !q.proof ? { ticket: q.ticket } : {};
    }

    /** The question, for the frontend that takes it first. It is handed out once. */
    question(sessionID: string, ticket: string): { title?: string; message?: string; proof?: string } {
        const q = this.#open.get(sessionID);
        if (!q || q.ticket !== ticket || q.proof) return {};
        q.proof = randomUUID();
        q.taken();
        return { title: q.title, message: q.message, proof: q.proof };
    }

    reply(sessionID: string, ticket: string, proof: string, action: Action): void {
        const q = this.#open.get(sessionID);
        if (q?.ticket === ticket && q.proof === proof) q.finish(action);
    }

    ask(sessionID: string, title: string, message: string, signal?: AbortSignal): Promise<Outcome> {
        const before = this.#queue.get(sessionID) ?? Promise.resolve();
        const mine = before.then(() => this.#ask(sessionID, title, message, signal));
        const settled = mine.catch(() => {});
        this.#queue.set(sessionID, settled);
        void settled.then(() => this.#queue.get(sessionID) === settled && this.#queue.delete(sessionID));
        return mine;
    }

    #ask(sessionID: string, title: string, message: string, signal?: AbortSignal): Promise<Outcome> {
        if (this.#stopped) return Promise.resolve('cancel');
        if (signal?.aborted) return Promise.resolve('cancel');
        const ticket = randomUUID();
        return new Promise<Outcome>((resolve) => {
            let timer: ReturnType<typeof setTimeout>;
            const finish = (o: Outcome) => {
                clearTimeout(timer);
                signal?.removeEventListener('abort', cancel);
                if (this.#open.get(sessionID)?.ticket === ticket) this.#open.delete(sessionID);
                resolve(o);
            };
            const cancel = () => finish('cancel');
            const wait = (ms: number, why: string) => {
                clearTimeout(timer);
                timer = setTimeout(() => finish({ unavailable: why }), ms);
            };
            wait(this.#times.seen, 'no OpenCode terminal or window showing this session took the question');
            signal?.addEventListener('abort', cancel, { once: true });
            this.#open.set(sessionID, { ticket, title, message, finish, taken: () => wait(this.#times.answer, 'the question was not answered in time') });
            this.#announce(sessionID, ticket).catch(() => finish({ unavailable: 'OpenCode could not send the question to its terminal or window' }));
        });
    }

    /** Every open question is answered "cancel", and none is asked from here on. */
    stop(): void {
        this.#stopped = true;
        for (const q of [...this.#open.values()]) q.finish('cancel');
    }
}
