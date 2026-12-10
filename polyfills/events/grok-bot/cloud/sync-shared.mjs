// Copies the modules this Worker shares with the rest of the repository into src/shared/, so this
// folder builds on its own (Cloudflare's Deploy button copies only this folder). Edit the
// originals, then run `npm run sync`; `npm run check` fails when a copy has drifted.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const shared = [
    ['../worker/src/mcp-client.ts', 'mcp-client.ts', 'polyfills/events/grok-bot/worker/src/mcp-client.ts'],
    ['../worker/src/crypto.ts', 'crypto.ts', 'polyfills/events/grok-bot/worker/src/crypto.ts'],
    ['../worker/src/mcp-server.ts', 'mcp-server.ts', 'polyfills/events/grok-bot/worker/src/mcp-server.ts'],
    ['../../claude-code/mod/relay/src/limits.ts', 'limits.ts', 'polyfills/events/claude-code/mod/relay/src/limits.ts'],
];
const check = process.argv.includes('--check');
for (const [from, to, original] of shared) {
    // A copy of this folder on its own (made by the Deploy button) has no originals to compare.
    try { readFileSync(resolve(here, from)); } catch { if (check) { console.log(`No ${original} here; src/shared is used as is.`); break; } throw new Error(`Missing ${original}`); }
    const text = `// Copied from ${original} by sync-shared.mjs. Edit the original.\n` + readFileSync(resolve(here, from), 'utf8');
    const out = resolve(here, 'src/shared', to);
    if (check) {
        let current = '';
        try { current = readFileSync(out, 'utf8'); } catch {}
        if (current !== text) throw new Error(`src/shared/${to} differs from ${from}: run npm run sync`);
    } else {
        mkdirSync(dirname(out), { recursive: true });
        writeFileSync(out, text);
    }
}
