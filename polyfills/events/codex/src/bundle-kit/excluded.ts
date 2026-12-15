import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainThread } from 'node:worker_threads';
import { excludedLauncher } from './inventory.ts';
import { createInterface } from 'node:readline';
import { versions } from './startup.ts';

type Json = Record<string, unknown>;
const object = (value: unknown): Json => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {};

// A fully excluded copy must still answer Codex and its existing SessionStart
// hook. Load the SDK and the family only when this launch can actually serve.
export function serveExcluded(url: string, family: string, version: string): boolean {
    if (!isMainThread || process.argv.length !== 3 || process.argv[2] !== '--bundled' || process.env.AGENTPOLYFILL_PAIR) return false;
    let name: string | undefined;
    try {
        const entry = realpathSync(fileURLToPath(url));
        if (entry !== realpathSync(process.argv[1]!)) return false;
        const home = realpathSync(process.env.CODEX_HOME?.trim() || join(process.env.HOME || homedir(), '.codex'));
        name = excludedLauncher(entry, home, family);
    } catch { return false; }
    if (!name) return false;
    const client = createInterface({ input: process.stdin, crlfDelay: Infinity });
    client.on('line', line => {
        if (line.length > 4 * 1024 * 1024) return;
        let m: Json;
        try { m = object(JSON.parse(line)); } catch { return; }
        if (typeof m.id !== 'string' && typeof m.id !== 'number') return;
        const params = object(m.params);
        const send = (reply: Json) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, ...reply }) + '\n');
        // Match the full adapters. Method-not-found on server/discover selects legacy initialize.
        if (m.method === 'initialize') {
            const revision = String(params.protocolVersion);
            send({ result: { protocolVersion: versions.includes(revision) ? revision : '2025-06-18',
                capabilities: { tools: {} }, serverInfo: { name, version } } });
        } else if (m.method === 'tools/list') send({ result: { tools: [] } });
        else if (m.method === 'ping') send({ result: {} });
        else if (m.method === 'tools/call' && (family === 'events' || family === 'tasks') && params.name === family + '_session_start')
            send({ result: { content: [{ type: 'text', text: '' }], isError: false } });
        else send({ error: { code: -32601, message: 'Method not found' } });
    });
    return true;
}
