// Bundles the extension, with the shared client (../core), into plugin/extensions/mcp-files/extension.mjs, so the
// installed folder runs on its own. Copilot provides its own SDK module. The bundle is committed;
// `node build.mjs --check` (and the tests) fail when it is stale.
//
//   node build.mjs [file]    build the bundle, or into the file given
//   node build.mjs --check   fail if the committed bundle is not what the sources build
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const check = process.argv.includes('--check');
const given = process.argv.slice(2).find((a) => !a.startsWith('--'));
const out = resolve(given ?? resolve(root, 'plugin/extensions/mcp-files/extension.mjs'));
// The Tasks and Events modules resolve the MCP SDK from their own folders: bundle the one copy, at the same version.
const oneSdk = {
    name: 'one-sdk',
    setup(b) {
        const resolveDir = resolve(root, '../core');
        b.onResolve({ filter: /^@modelcontextprotocol\/client/ }, (a) => (a.resolveDir === resolveDir ? undefined : b.resolve(a.path, { resolveDir, kind: a.kind })));
    }
};
const result = await build({
    absWorkingDir: root,
    entryPoints: ['src/extension.ts'],
    outfile: out,
    write: !check,
    platform: 'node',
    format: 'esm',
    // Copilot runs an extension with its own Node.
    target: 'node20',
    bundle: true,
    minify: true,
    sourcemap: false,
    legalComments: 'none',
    external: ['@github/copilot-sdk/extension'],
    plugins: [oneSdk],
    // The MCP SDK writes text of a server's to stderr.
    drop: ['console'],
    // Bundled CommonJS dependencies (cross-spawn) still require Node builtins.
    banner: { js: 'import { createRequire as __agentpolyfillRequire } from "node:module"; const require = __agentpolyfillRequire(import.meta.url);' },
    logLevel: check ? 'silent' : 'info'
});
if (check) {
    if (result.outputFiles[0].text !== readFileSync(out, 'utf8')) {
        console.error('plugin/extensions/mcp-files/extension.mjs is stale: run npm run build');
        process.exit(1);
    }
    console.log('the bundle is up to date');
}
