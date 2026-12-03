// Bundles the mod's helper process into mod/dist/, so an installed copy runs with
// no node_modules. mod/ is what gets installed, and mod/dist/ is committed; test/bundle-test.ts fails when it is stale.
import { build } from 'esbuild';
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const outdir = process.argv[2] ? resolve(process.argv[2]) : resolve(root, 'mod', 'dist');
// A fixed working directory and a pinned esbuild keep paths and output stable.
await build({
    absWorkingDir: root,
    entryPoints: ['src/helper.ts'],
    entryNames: '[name]',
    outdir,
    platform: 'node',
    format: 'esm',
    // Node 20 is the oldest the MCP SDK runs on; Bun runs the same bundle.
    target: 'node20',
    bundle: true,
    minify: true,
    sourcemap: false,
    // Bundled CommonJS dependencies (e.g. cross-spawn) still require Node builtins.
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    logLevel: 'info'
});
// The installed folder has no package.json above dist/, and Node before 20.19 (or 22.7) takes a .js file
// for CommonJS without one.
await writeFile(join(outdir, 'package.json'), '{ "type": "module" }\n');
