// Bundles the helper, with the shared Events client (../core), into
// plugin/dist/helper.js, so the installed plugin folder runs on its own, with no
// node_modules and nothing outside it. plugin/dist/ is committed; test/plugin-test.ts
// fails when it is stale.
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const outdir = process.argv[2] ? resolve(process.argv[2]) : resolve(root, 'plugin', 'dist');
// A fixed working directory and a pinned esbuild keep paths and output stable.
await build({
    absWorkingDir: root,
    entryPoints: { helper: 'src/launch.ts' },
    entryNames: '[name]',
    outdir,
    platform: 'node',
    format: 'esm',
    // Node 20 is the oldest the MCP SDK runs on.
    target: 'node20',
    bundle: true,
    minify: true,
    sourcemap: false,
    // Bundled CommonJS dependencies (cross-spawn) still require Node builtins.
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    logLevel: 'info'
});
// The installed folder has no package.json above dist/, and Node before 20.19 (or 22.7) takes a .js file
// for CommonJS without one.
const { name, version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
await writeFile(join(outdir, 'package.json'), JSON.stringify({ name, version, type: 'module' }, null, 2) + '\n');
