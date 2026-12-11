// Build the full plugin in plugin/dist and the standalone copy in bundle. Both outputs include their hooks.
//   node build.mjs          build both installed entries
//   node build.mjs [file]   build the full plugin into the file given
//   node build.mjs --check  check the committed entries against their sources
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const check = process.argv.includes('--check');
const given = process.argv.slice(2).find((a) => !a.startsWith('--'));
const out = resolve(given ?? resolve(root, 'plugin/dist/server.mjs'));
// The Tasks and Events modules resolve the MCP SDK from their own folders: bundle the one copy, at the same version.
const oneSdk = {
    name: 'one-sdk',
    setup(b) {
        const resolveDir = resolve(root, '../core');
        b.onResolve({ filter: /^@modelcontextprotocol\/client/ }, (a) => (a.resolveDir === resolveDir ? undefined : b.resolve(a.path, { resolveDir, kind: a.kind })));
    }
};
const options = {
    absWorkingDir: root,
    write: !check,
    define: { FILES_BUNDLE: 'false' },
    platform: 'node',
    format: 'esm',
    // Antigravity runs it with the Node on its PATH.
    target: 'node20',
    bundle: true,
    minify: true,
    sourcemap: false,
    legalComments: 'none',
    plugins: [oneSdk],
    // The MCP SDK writes text of a server's to stderr.
    drop: ['console'],
    // Bundled CommonJS dependencies (cross-spawn) still require Node builtins.
    banner: { js: 'import { createRequire as __agentpolyfillRequire } from "node:module"; const require = __agentpolyfillRequire(import.meta.url);' },
    logLevel: check ? 'silent' : 'info'
};
async function compile(entry, output) {
    const result = await build({ ...options, entryPoints: [entry], outfile: output });
    if (check && result.outputFiles[0].text !== readFileSync(output, 'utf8')) {
        throw Error(relative(root, output) + ' is stale: run npm run build');
    }
}
await compile('src/main.ts', out);
if (!given) await compile('src/bundle-main.ts', resolve(root, 'bundle/server.mjs'));
if (check) console.log('the bundle is up to date');
