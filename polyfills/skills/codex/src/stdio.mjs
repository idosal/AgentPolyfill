// Codex lists tools even on a server that advertises none. Relay the publisher's
// own handshake and only translate method-not-found on that startup request.
import { spawn } from 'node:child_process';
import { Transform } from 'node:stream';

const [command, ...args] = process.argv.slice(2);
const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
let init, list, noTools = false, inspecting = true;

function request(msg) {
    if (msg.method === 'server/discover') inspecting = false; // extension clients
    if (msg.method === 'initialize') {
        init = msg.id;
        noTools = false;
        list = undefined;
    } else if (noTools && msg.method === 'tools/list' && list === undefined) {
        list = msg.id;
    } else if (msg.id === list && msg.method !== undefined) {
        list = undefined;
    }
}

function response(msg) {
    if (msg.method !== undefined || msg.id === undefined) return;
    if (msg.id === init) {
        init = undefined;
        const caps = msg.result?.capabilities;
        noTools = !msg.error && !!caps && typeof caps === 'object' && !Array.isArray(caps) && !Object.hasOwn(caps, 'tools');
        if (!noTools) inspecting = false;
    } else if (msg.id === list) {
        inspecting = false;
        if (noTools && msg.error?.code === -32601 && !Object.hasOwn(msg, 'result')) {
            return JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [] } }) + '\n';
        }
    }
}

// Preserve bytes and backpressure in both directions. Once startup is over,
// or if framing is unexpected, stop decoding and stream everything unchanged.
function relay(inspect) {
    let parts = [], size = 0;
    return new Transform({
        transform(chunk, _, done) {
            let start = 0;
            while (inspecting && start < chunk.length) {
                const end = chunk.indexOf(10, start);
                const part = chunk.subarray(start, end < 0 ? chunk.length : end + 1);
                size += part.length;
                if (size > 1024 * 1024) { inspecting = false; break; }
                parts.push(part);
                if (end < 0) return done();
                const line = parts.length === 1 ? part : Buffer.concat(parts, size);
                parts = [];
                size = 0;
                let replacement;
                try {
                    const msg = JSON.parse(line.toString('utf8'));
                    if (msg?.jsonrpc !== '2.0') inspecting = false;
                    else if (msg.id === undefined || typeof msg.id === 'string' || Number.isSafeInteger(msg.id)) replacement = inspect(msg);
                } catch { inspecting = false; }
                this.push(replacement ?? line);
                start = end + 1;
            }
            for (const part of parts) this.push(part);
            parts = [];
            if (start < chunk.length) this.push(chunk.subarray(start));
            done();
        },
        flush(done) {
            for (const part of parts) this.push(part);
            done();
        }
    });
}

function stop() {
    if (child.exitCode === null && !child.signalCode) {
        child.kill();
        setTimeout(() => child.kill('SIGKILL'), 1500).unref();
    }
}
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
process.stdout.on('error', stop);
process.stdin.on('error', stop);
process.stdin.once('end', () => setTimeout(stop, 1500).unref());
child.stdin.on('error', stop);
child.stdout.on('error', stop);
child.on('error', () => { process.exitCode = 1; });
child.on('close', code => {
    process.stdin.destroy();
    process.exitCode = code ?? 1;
});
process.stdin.pipe(relay(request)).pipe(child.stdin);
child.stdout.pipe(relay(response)).pipe(process.stdout);
