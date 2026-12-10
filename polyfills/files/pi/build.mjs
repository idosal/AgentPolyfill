// Bundles the extension, with the shared client (../core), into extension/dist/index.js, so the installed
// folder runs on its own, with no node_modules and nothing outside it. Pi's own packages stay imports: Pi maps
// them to its own copies when it loads an extension. extension/dist/ is committed; test/bundle-test.ts fails
// when it is stale.
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
// The Tasks modules resolve the MCP SDK from their own folder: bundle the one copy, at the same version.
const oneSdk = {
    name: 'one-sdk',
    setup(b) {
        const resolveDir = resolve(root, '../core');
        b.onResolve({ filter: /^@modelcontextprotocol\/client/ }, (a) => (a.resolveDir === resolveDir ? undefined : b.resolve(a.path, { resolveDir, kind: a.kind })));
    }
};
await build({
    absWorkingDir: root,
    entryPoints: ['src/index.ts'],
    entryNames: '[name]',
    outdir: process.argv[2] ? resolve(process.argv[2]) : resolve(root, 'extension', 'dist'),
    platform: 'node',
    format: 'esm',
    target: 'node22',
    bundle: true,
    minify: true,
    sourcemap: false,
    external: ['@earendil-works/*'],
    plugins: [oneSdk],
    // The MCP SDK writes text of a server's to stderr, which is Pi's own terminal.
    drop: ['console'],
    // Bundled CommonJS dependencies (cross-spawn) still require Node builtins.
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    logLevel: 'info'
});
