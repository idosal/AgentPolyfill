// The SDK probes a subclass of its stdio transport in place. Keep that transport
// reachable until connect settles: during negotiation client.close() cannot yet
// reach the child. Only a legacy peer that exits on discovery needs a second pipe.
type Pipe = { close(): Promise<void> };
type Mode = 'auto' | 'legacy';

export class LocalOpening {
    #pipe?: Pipe;
    #cancelled = false;

    own(pipe: Pipe): void {
        this.#pipe = pipe;
    }

    async cancel(): Promise<void> {
        this.#cancelled = true;
        await this.#dispose();
    }

    async #dispose(): Promise<void> {
        const pipe = this.#pipe;
        this.#pipe = undefined;
        await pipe?.close().catch(() => {});
    }

    async run(timeoutMs: number, open: (mode: Mode, remaining: number) => Promise<void>): Promise<void> {
        this.#cancelled = false;
        const until = performance.now() + timeoutMs;
        try {
            try {
                await open('auto', timeoutMs);
            } catch (error) {
                await this.#dispose();
                const remaining = Math.floor(until - performance.now());
                // SDK 2.4 has one error code for several negotiation failures. A
                // malformed or incompatible response must never trigger a downgrade.
                if (this.#cancelled || remaining <= 0 || !(error instanceof Error) ||
                    !('code' in error) || error.code !== 'ERA_NEGOTIATION_FAILED' ||
                    !error.message.startsWith('Version negotiation failed: the connection closed during the server/discover probe')) throw error;
                await open('legacy', remaining);
            }
            if (this.#cancelled) throw Error('The connection was closed during startup.');
            this.#pipe = undefined; // the connected client now owns it
        } finally {
            if (this.#pipe) await this.#dispose();
        }
    }
}

// The SDK drops unknown extension settings. Capture the raw capabilities during
// negotiation so a successful probe need not be repeated. Bind each wrapper to
// the handler at read time since the SDK replaces and chains its handlers.
export function watchCapabilities<M, E>(
    transport: { onmessage?: (msg: M, extra?: E) => void },
    capture: (caps: Record<string, unknown>) => void
): void {
    let inner = transport.onmessage;
    Object.defineProperty(transport, 'onmessage', {
        configurable: true,
        get() {
            const bound = inner;
            if (!bound) return undefined;
            return (msg: M, extra?: E) => {
                const caps = (msg as { result?: { capabilities?: unknown } }).result?.capabilities;
                if (caps && typeof caps === 'object' && !Array.isArray(caps)) capture(caps as Record<string, unknown>);
                bound(msg, extra);
            };
        },
        set(fn: typeof inner) { inner = fn; }
    });
}
