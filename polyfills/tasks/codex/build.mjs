// Bundles the helper, with the shared Tasks client (../core), into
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
const options = {
    absWorkingDir: root,
    entryNames: '[name]',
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
};
await build({ ...options, entryPoints: ['src/helper.ts'], outdir });
// The installed folder has no package.json above dist/, and Node before 20.19 (or 22.7) takes a .js file
// for CommonJS without one.
await writeFile(join(outdir, 'package.json'), '{ "type": "module" }\n');

// A single output argument builds only the full plugin, as when checking its shipped files.
if (!process.argv[2] || process.argv[3]) {
    const copy = process.argv[3] ? resolve(process.argv[3]) : join(root, 'bundle');
    await build({ ...options, entryPoints: { helper: 'src/bundled.ts' }, outdir: copy });
    const { name, version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
    await writeFile(join(copy, 'package.json'), JSON.stringify({ name, version, type: 'module' }, null, 2) + '\n');
}
