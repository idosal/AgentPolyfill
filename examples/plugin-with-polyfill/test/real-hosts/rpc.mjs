import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';

// Codex and Muse both expose a newline-delimited JSON-RPC inventory before the first turn.
export async function withRpc(c, args, inspect) {
    if (!c.quiet) console.log('$', c.bin, ...args);
    const child = spawn(c.bin, args, { cwd: c.root, env: c.env, stdio: ['pipe', 'pipe', 'pipe'] });
    const closed = once(child, 'close');
    const timer = setTimeout(() => child.kill('SIGKILL'), 65000);
    const reader = createInterface({ input: child.stdout });
    let stderr = '', id = 0;
    child.stderr.on('data', buf => { stderr = (stderr + buf).slice(-16000); });
    const send = msg => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
    // One reader must dispatch every reply. Concurrent calls may complete in
    // either order, interleaved with server requests in the opposite direction.
    const pending = new Map();
    let failure;
    function fail(error) {
        failure ??= error;
        for (const op of pending.values()) op.reject(failure);
        pending.clear();
    }
    child.stdin.on('error', fail);
    child.on('error', fail);
    reader.on('close', () => fail(Error('RPC stream ended before reply: ' + stderr)));
    reader.on('line', line => {
        try {
            const msg = JSON.parse(line);
            if (msg.method === 'mcpServer/elicitation/request' && c.elicit) {
                send({ id: msg.id, result: c.elicit(msg.params) });
                return;
            }
            if (msg.method === 'error' || msg.method === 'mcpServer/startupStatus/updated' && msg.params?.status === 'failed') c.problem(JSON.stringify(msg));
            if (msg.method) return;
            const op = pending.get(msg.id);
            if (!op) return;
            pending.delete(msg.id);
            if (msg.error) op.reject(Error(op.method + ': ' + JSON.stringify(msg.error)));
            else op.resolve(msg.result);
        } catch (error) { fail(error); }
    });
    function rpc(method, params) {
        if (failure) return Promise.reject(failure);
        return new Promise((resolve, reject) => {
            pending.set(++id, { method, resolve, reject });
            send({ id, method, params });
        });
    }
    try {
        await rpc('initialize', { clientInfo: { name: 'inventory', version: '1' }, capabilities: { experimentalApi: true } });
        send({ method: 'initialized' });
        await inspect(rpc);
    } finally {
        child.stdin.end();
        const stop = setTimeout(() => child.kill(), 1500);
        try { await closed; } finally { clearTimeout(timer); clearTimeout(stop); }
    }
}
