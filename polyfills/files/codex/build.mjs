// Bundles the helper, with the shared client (../core) and what it uses of the Tasks plugin's, into
// plugin/dist/helper.js, so the installed plugin folder runs on its own, with no node_modules and nothing
// outside it. plugin/dist/ is committed; test/plugin-test.ts fails when it is stale.
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const outdir = process.argv[2] ? resolve(process.argv[2]) : resolve(root, 'plugin', 'dist');
// The Tasks modules resolve the MCP SDK from their own folder: bundle the one copy, at the same version.
const oneSdk = {
    name: 'one-sdk',
    setup(b) {
        const resolveDir = resolve(root, '../core');
        b.onResolve({ filter: /^@modelcontextprotocol\/client/ }, (a) => (a.resolveDir === resolveDir ? undefined : b.resolve(a.path, { resolveDir, kind: a.kind })));
    }
};
// A fixed working directory and a pinned esbuild keep paths and output stable.
const options = {
    absWorkingDir: root,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    bundle: true,
    minify: true,
    sourcemap: false,
    plugins: [oneSdk],
    // The MCP SDK writes text of a server's to stderr.
    drop: ['console'],
    // Bundled CommonJS dependencies (cross-spawn) still require Node builtins.
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    logLevel: 'info'
};
await build({ ...options, entryPoints: ['src/helper.ts'], outdir });
// The installed folder has no package.json above dist/, and Node before 20.19 (or 22.7) takes a .js file
// for CommonJS without one.
await writeFile(join(outdir, 'package.json'), '{ "type": "module" }\n');

const copy = process.argv[2] ? join(outdir, 'bundle') : join(root, 'bundle');
await build({ ...options, entryPoints: ['src/bundled.ts'], outfile: join(copy, 'helper.js') });
const { name, version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
await writeFile(join(copy, 'package.json'), JSON.stringify({ name, version, type: 'module' }, null, 2) + '\n');
