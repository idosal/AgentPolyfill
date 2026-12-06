import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';

// Codex and Muse both expose a newline-delimited JSON-RPC inventory before the first turn.
export async function withRpc(c, args, inspect) {
    console.log('$', c.bin, ...args);
    const child = spawn(c.bin, args, { cwd: c.root, stdio: ['pipe', 'pipe', 'pipe'] });
    const closed = once(child, 'close');
    const timer = setTimeout(() => child.kill('SIGKILL'), 65000);
    const reader = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    let stderr = '', id = 0;
    child.stderr.on('data', buf => { stderr = (stderr + buf).slice(-16000); });
    const send = msg => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
    async function rpc(method, params) {
        send({ id: ++id, method, params });
        for (;;) {
            const line = await reader.next();
            if (line.done) throw Error(method + ' ended before reply: ' + stderr);
            const msg = JSON.parse(line.value);
            if (msg.method === 'error' || msg.method === 'mcpServer/startupStatus/updated' && msg.params?.status === 'failed') c.problem(JSON.stringify(msg));
            if (msg.method || msg.id !== id) continue;
            if (msg.error) throw Error(method + ': ' + JSON.stringify(msg.error));
            return msg.result;
        }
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
