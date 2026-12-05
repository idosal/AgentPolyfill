// Bundles the plugin, with the shared client (../core), into plugin/dist/: server.mjs (its MCP server),
// user-prompt-submit.mjs and show-question.mjs (its hooks), so the folder runs on its own. plugin/dist/ is
// committed; `node build.mjs --check` (and the tests) fail when it is stale.
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const check = process.argv.includes('--check');
const out = resolve(root, 'plugin/dist');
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
    entryPoints: { server: 'src/server.ts', 'user-prompt-submit': 'src/prompt-hook.ts', 'show-question': 'src/question-hook.ts' },
    outdir: out,
    outExtension: { '.js': '.mjs' },
    write: !check,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    bundle: true,
    minify: true,
    legalComments: 'none',
    plugins: [oneSdk],
    // The MCP SDK writes text of a server's to stderr.
    drop: ['console'],
    banner: { js: 'import { createRequire as __agentpolyfillRequire } from "node:module"; const require = __agentpolyfillRequire(import.meta.url);' },
    logLevel: check ? 'silent' : 'info'
});
if (check) {
    const stale = result.outputFiles.filter((f) => {
        try {
            return readFileSync(f.path, 'utf8') !== f.text;
        } catch {
            return true;
        }
    });
    if (stale.length) {
        console.error('plugin/dist is stale: run npm run build');
        process.exit(1);
    }
    console.log('plugin/dist is up to date');
}
