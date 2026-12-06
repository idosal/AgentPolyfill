import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
// The Tasks modules resolve the MCP SDK from their own folder: bundle the one copy, at the same version.
const oneSdk = {
    name: 'one-sdk',
    setup(b) {
        const resolveDir = resolve(root, '../core');
        b.onResolve({ filter: /^@modelcontextprotocol\/client/ }, (a) => (a.resolveDir === resolveDir ? undefined : b.resolve(a.path, { resolveDir, kind: a.kind })));
    }
};
const [destination, ...extra] = process.argv.slice(2);
const check = destination === '--check';
if (extra.length || (destination?.startsWith('-') && !check)) throw Error('Usage: node build.mjs [--check | output-folder]');

const entries = [
    ['src/index.ts', 'extension/dist', 'index.js'],
    ['src/bundled.ts', 'bundle', 'bundled.js'],
];
for (const [entry, folder, file] of entries) {
    const outfile = destination && !check ? resolve(destination, file) : resolve(root, folder, file);
    const result = await build({
        absWorkingDir: root,
        entryPoints: [entry],
        outfile,
        write: !check,
        platform: 'node',
        format: 'esm',
        target: 'node22',
        bundle: true,
        minify: true,
        sourcemap: false,
        external: ['@earendil-works/*'],
        plugins: [oneSdk],
        // The MCP SDK writes text of a server's to stderr, which is Pi's own terminal.
        drop: ['console'],
        // Bundled CommonJS dependencies (cross-spawn) still require Node builtins.
        banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
        logLevel: 'info'
    });
    if (check && !Buffer.from(result.outputFiles[0].contents).equals(await readFile(outfile))) {
        throw Error(file + ' is stale. Run npm run build.');
    }
}
if (check) console.log('Both Pi entry points match the build.');
