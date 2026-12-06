// Both entries carry the Tasks client. Pi supplies its own extension packages.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));
const output = process.argv[2];
for (const [entry, folder] of [['index', 'extension/dist'], ['bundled', 'bundle']]) {
    await build({
        absWorkingDir: root,
        entryPoints: ['src/' + entry + '.ts'],
        outfile: resolve(output ?? resolve(root, folder), entry + '.js'),
        platform: 'node',
        format: 'esm',
        target: 'node22',
        bundle: true,
        minify: true,
        sourcemap: false,
        external: ['@earendil-works/*'],
        // Bundled CommonJS dependencies (cross-spawn) still require Node builtins.
        banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
        logLevel: 'info'
    });
}
