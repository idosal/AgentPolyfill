// Bundles the Skills over MCP stdio server into dist/. Run from the repository root: node plugins/grok-bot/build.mjs [--check]
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url));
const { build } = createRequire(resolve(root, 'polyfills/skills/codex/package.json'))('esbuild');
const entries = [
    ['skills', 'polyfills/skills/muse', 'src/reference.ts'],
];
for (const [name, dir, entry] of entries) {
    const out = resolve(root, 'plugins/grok-bot/dist', name + '.mjs');
    const built = await build({ absWorkingDir: resolve(root, dir), entryPoints: [entry], platform: 'node', target: 'node22',
        format: 'esm', bundle: true, minify: true, write: false, preserveSymlinks: true, legalComments: 'none',
        banner: { js: 'import {createRequire} from "node:module";const require=createRequire(import.meta.url);' } });
    const text = built.outputFiles[0].text;
    if (process.argv.includes('--check')) {
        if (readFileSync(out, 'utf8') !== text) throw Error('Rebuild ' + out);
    } else {
        mkdirSync(dirname(out), { recursive: true });
        writeFileSync(out, text);
    }
}
// The bundle carries the same third-party code as the Muse Skills server, so it ships the same notices.
for (const [from, to] of [['polyfills/skills/muse/plugin/THIRD_PARTY_LICENSES.txt', 'THIRD_PARTY_LICENSES.txt'], ['LICENSE', 'LICENSE']]) {
    const text = readFileSync(resolve(root, from), 'utf8');
    const out = resolve(root, 'plugins/grok-bot', to);
    if (process.argv.includes('--check')) {
        if (readFileSync(out, 'utf8') !== text) throw Error('Rebuild ' + out);
    } else writeFileSync(out, text);
}
