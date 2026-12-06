// Build both Hermes helpers and keep the installed Python modules and version marker in sync.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const check = process.argv.includes('--check');
const shared = {
    '_bundle_kit.py': '../../../tools/hermes/shared/_bundle_kit.py',
    '_bundle_choice.py': '../../../tools/hermes/shared/_bundle_choice.py',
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
const options = {
    absWorkingDir: root,
    entryPoints: ['src/helper.ts'],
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
};
const stale = [];
for (const folder of ['plugin', 'bundle']) {
    const file = folder + '/dist/helper.mjs';
    const result = await build({ ...options, outfile: resolve(root, file),
        define: { BUNDLED_FILES: String(folder === 'bundle') } });
    if (check && result.outputFiles[0].text !== readFileSync(resolve(root, file), 'utf8')) stale.push(file);
}

function asset(file, bytes) {
    if (!check) writeFileSync(resolve(root, file), bytes);
    else if (!readFileSync(resolve(root, file)).equals(Buffer.from(bytes))) stale.push(file);
}

for (const [name, source] of Object.entries(shared)) {
    asset('plugin/' + name, readFileSync(resolve(root, source)));
}
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json')));
asset('bundle/version.json', JSON.stringify({ name: pkg.name, version: pkg.version }, null, 2) + '\n');
asset('bundle/__init__.py', readFileSync(resolve(root, 'src/bundled.py')));
if (stale.length) {
    console.error(`stale: ${stale.join(', ')}: run npm run build`);
    process.exit(1);
}
if (check) console.log('plugin/ and bundle/ are up to date');
