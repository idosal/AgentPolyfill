// The full extension and the relocatable package entry each include the shared Events client.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));
await build({
    absWorkingDir: root,
    entryPoints: ['src/index.ts', 'src/bundled.ts'],
    entryNames: '[name]',
    outdir: process.argv[2] ? resolve(process.argv[2]) : resolve(root, 'extension', 'dist'),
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
