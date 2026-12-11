// Bundles the plugin's MCP server into mod/dist/helper.js, with the shared Skills
// core (../core) inside it, so the installed plugin folder runs on its own with no
// node_modules. mod/dist/ is committed; test/helper-test.ts fails when it is stale.
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const outdir = process.argv[2] ? resolve(process.argv[2]) : resolve(root, 'mod', 'dist');
// A fixed working directory and a pinned esbuild keep paths and output stable.
const options = {
    absWorkingDir: root,
    platform: 'node',
    format: 'esm',
    // Node 20 is the oldest the MCP SDK runs on.
    target: 'node20',
    bundle: true,
    minify: true,
    sourcemap: false,
    // Bundled CommonJS dependencies (e.g. cross-spawn) still require Node builtins.
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    logLevel: 'info'
};
await build({ ...options, entryPoints: ['src/helper.ts'], outdir });
// The installed folder has no package.json above dist/, and Node before 20.19 (or 22.7) takes a .js file
// for CommonJS without one.
await writeFile(join(outdir, 'package.json'), '{ "type": "module" }\n');

// A separately built entry keeps the standalone plugin independent of an owner's launcher.
const bundle = process.argv[2] ? join(outdir, 'bundle') : join(root, 'bundle');
await build({ ...options, entryPoints: ['src/bundled.ts'], outfile: join(bundle, 'helper.js') });
const { name, version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
await writeFile(join(bundle, 'package.json'), JSON.stringify({ name, version, type: 'module' }, null, 2) + '\n');
