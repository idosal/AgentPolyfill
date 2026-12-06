import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));
const check = process.argv.includes('--check');
const entries = {
    'plugin/server.js': 'src/plugin.ts',
    'bundle/bundled.mjs': 'src/bundles.ts',
    'bundle/terminal.mjs': 'src/bundle-tui.ts'
};
for (const [file, entry] of Object.entries(entries)) {
    const out = resolve(root, file);
    const result = await build({
        absWorkingDir: root,
        entryPoints: [entry],
        outfile: out,
        write: !check,
        platform: 'node',
        format: 'esm',
        // OpenCode runs plugins in its own runtime (Bun); the bundle keeps to what Node 20 has too.
        target: 'node20',
        bundle: true,
        minify: true,
        sourcemap: false,
        legalComments: 'none',
        // Bundled CommonJS dependencies (cross-spawn) still require Node builtins.
        banner: { js: 'import { createRequire as __agentpolyfillRequire } from "node:module"; const require = __agentpolyfillRequire(import.meta.url);' },
        logLevel: check ? 'silent' : 'info'
    });
    if (check) {
        const fresh = result.outputFiles[0].text;
        const committed = readFileSync(out, 'utf8');
        if (fresh !== committed) {
            console.error(file + ' is stale: run npm run build');
            process.exit(1);
        }
        console.log(file + ' is up to date');
    }
}
