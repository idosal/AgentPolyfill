// Bundles the helper, with the shared client (../core), into plugin/dist/helper.mjs, and copies the shared Hermes
// modules (tools/hermes/shared) into plugin/, so the folder is installed on its own. plugin/ is committed;
// `node build.mjs --check` fails when it is stale.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const check = process.argv.includes('--check');
const shared = {
    '_helper.py': '../../../tools/hermes/shared/_helper.py',
    '_servers.py': '../../../tools/hermes/shared/_servers.py',
    '_portable.py': '../../events/hermes/plugin/_portable.py'
};
// The Tasks modules resolve the MCP SDK from their own folder: bundle the one copy, at the same version.
const oneSdk = {
    name: 'one-sdk',
    setup(b) {
        const resolveDir = resolve(root, '../core');
        b.onResolve({ filter: /^@modelcontextprotocol\/client/ }, (a) => (a.resolveDir === resolveDir ? undefined : b.resolve(a.path, { resolveDir, kind: a.kind })));
    }
};
const result = await build({
    absWorkingDir: root,
    entryPoints: ['src/helper.ts'],
    outfile: resolve(root, 'plugin/dist/helper.mjs'),
    write: !check,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    bundle: true,
    minify: true,
    legalComments: 'none',
    plugins: [oneSdk],
    // The MCP SDK writes text of a server's to stderr, which is the gateway's log.
    drop: ['console'],
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    logLevel: check ? 'silent' : 'info'
});
const stale = [];
if (check && result.outputFiles[0].text !== readFileSync(resolve(root, 'plugin/dist/helper.mjs'), 'utf8')) stale.push('plugin/dist/helper.mjs');
for (const [name, source] of Object.entries(shared)) {
    const from = readFileSync(resolve(root, source), 'utf8');
    if (!check) writeFileSync(resolve(root, 'plugin', name), from);
    else if (readFileSync(resolve(root, 'plugin', name), 'utf8') !== from) stale.push(`plugin/${name}`);
}
if (stale.length) {
    console.error(`stale: ${stale.join(', ')}: run npm run build`);
    process.exit(1);
}
if (check) console.log('plugin/ is up to date');
