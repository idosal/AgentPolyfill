// Do not hand a credential echoed by a publisher to MCP, its caches or its logs.
// Keep a partial match across stream chunks, including for long-lived SSE.
export function privateResponse(response, secrets) {
    const blocked = () => Error('Publisher response contains private sign-in data.');
    const values = [...new Set(secrets)].filter(Boolean);
    for (const value of [response.statusText, ...response.headers.values()]) {
        if (values.some(secret => value.includes(secret))) {
            response.body?.cancel().catch(() => {});
            throw blocked();
        }
    }
    if (!response.body || !values.length) return response;
    const patterns = values.map(value => {
        const bytes = Buffer.from(value);
        const fallback = new Uint32Array(bytes.length);
        for (let i = 1, n = 0; i < bytes.length; i++) {
            while (n && bytes[i] !== bytes[n]) n = fallback[n-1];
            if (bytes[i] === bytes[n]) n++;
            fallback[i] = n;
        }
        return {bytes, fallback, matched:0};
    });
    let pending = Buffer.alloc(0);
    const filtered = response.body.pipeThrough(new TransformStream({
        transform(chunk, controller) {
            let keep = 0;
            for (const p of patterns) {
                for (const byte of chunk) {
                    while (p.matched && byte !== p.bytes[p.matched]) p.matched = p.fallback[p.matched-1];
                    if (byte === p.bytes[p.matched] && ++p.matched === p.bytes.length) throw blocked();
                }
                keep = Math.max(keep,p.matched);
            }
            const data = pending.length ? Buffer.concat([pending,chunk]) : Buffer.from(chunk.buffer,chunk.byteOffset,chunk.byteLength);
            if (data.length > keep) controller.enqueue(data.subarray(0,data.length-keep));
            pending = Buffer.from(data.subarray(data.length-keep));
        },
        flush(controller) { if (pending.length) controller.enqueue(pending); }
    }));
    return new Response(filtered, {status:response.status, statusText:response.statusText, headers:response.headers});
}
