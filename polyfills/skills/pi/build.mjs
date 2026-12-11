// Pi loads the full extension and the relocatable copy from separate packages.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));
const options = {
    absWorkingDir: root,
    entryNames: '[name]',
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
};
const outdir = process.argv[2] && resolve(process.argv[2]);
await build({ ...options, entryPoints: ['src/index.ts'], outdir: outdir || resolve(root, 'extension/dist') });
const bundleDir = outdir || resolve(root, 'bundle');
await build({ ...options, entryPoints: ['src/bundled.ts'], outdir: bundleDir });
const { name, version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
writeFileSync(resolve(bundleDir, 'version.json'), JSON.stringify({ name, version }) + '\n');
