// Keep Chrome concurrency independent of the number of live results in a conversation.
export class SnapshotQueue {
    #running = new Map();
    #waiting = new Map();
    #closed = false;

    enqueue(item, render) {
        if (this.#closed) return false;
        if (this.#running.has(item) || this.#waiting.has(item)) return true;
        if (this.#waiting.size >= 8) return false;
        this.#waiting.set(item, render);
        this.#drain();
        return true;
    }

    #drain() {
        while (!this.#closed && this.#running.size < 2 && this.#waiting.size) {
            const [item, render] = this.#waiting.entries().next().value;
            this.#waiting.delete(item);
            const controller = new AbortController();
            this.#running.set(item, controller);
            void this.#run(item, render, controller);
        }
    }

    async #run(item, render, controller) {
        try {
            await render(controller.signal);
        } catch {
            if (!controller.signal.aborted) console.error('Result thumbnail unavailable.');
        } finally {
            this.#running.delete(item);
            this.#drain();
        }
    }

    cancel(item) {
        this.#waiting.delete(item);
        this.#running.get(item)?.abort();
    }

    close() {
        this.#closed = true;
        this.#waiting.clear();
        for (const controller of this.#running.values()) controller.abort();
    }
}
