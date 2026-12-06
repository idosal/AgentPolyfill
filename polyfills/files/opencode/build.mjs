// Bundles the plugin, with the shared client (../core), into plugin/: server.js (OpenCode's server), tui.js (its
// terminal), rpc.js (what both share) and gui.cjs (Desktop's experimental GUI entry point). The folder runs on its
// own, with no node_modules and nothing outside it. OpenCode provides its own plugin modules. plugin/ is committed;
// `node build.mjs --check` (and the tests) fail when it is stale.
//
//   node build.mjs [folder]   build into plugin/, or into the folder given
//   node build.mjs --check    fail if plugin/ is not what the sources build
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { relative, resolve } from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));
const check = process.argv.includes('--check');
const given = process.argv.slice(2).find((a) => !a.startsWith('--'));
const out = resolve(given ?? resolve(root, 'plugin'));
// The Tasks modules resolve the MCP SDK from their own folder: bundle the one copy, at the same version.
const oneSdk = {
    name: 'one-sdk',
    setup(b) {
        const resolveDir = resolve(root, '../core');
        b.onResolve({ filter: /^@modelcontextprotocol\/client/ }, (a) => (a.resolveDir === resolveDir ? undefined : b.resolve(a.path, { resolveDir, kind: a.kind })));
    }
};
const common = { absWorkingDir: root, bundle: true, minify: true, sourcemap: false, legalComments: 'none', write: !check, logLevel: check ? 'silent' : 'info' };
const results = await Promise.all([
    build({
        ...common,
        entryPoints: { server: 'src/plugin.ts', tui: 'src/tui.ts', rpc: 'src/rpc.ts' },
        outdir: out,
        platform: 'node',
        format: 'esm',
        // OpenCode runs plugins in its own runtime (Bun).
        target: 'node22',
        external: ['@opencode/plugin', '@opencode/plugin/*'],
        plugins: [oneSdk],
        // The MCP SDK writes text of a server's to stderr, which is OpenCode's own terminal.
        drop: ['console'],
        // Bundled CommonJS dependencies (cross-spawn) still require Node builtins.
        banner: { js: 'import { createRequire as __agentpolyfillRequire } from "node:module"; const require = __agentpolyfillRequire(import.meta.url);' }
    }),
    // Desktop loads one CommonJS bundle and provides its own GUI and Solid modules.
    build({ ...common, entryPoints: ['src/gui.ts'], outfile: resolve(out, 'gui.cjs'), platform: 'browser', format: 'cjs', external: ['@opencode/plugin/gui', '@opencode/plugin/rpc', 'solid-js'] })
]);
if (check) {
    const stale = results.flatMap((r) => r.outputFiles).filter((f) => {
        try {
            return readFileSync(f.path, 'utf8') !== f.text;
        } catch {
            return true;
        }
    });
    if (stale.length) {
        console.error(`plugin/ is stale (${stale.map((f) => relative(out, f.path)).join(', ')}): run npm run build`);
        process.exit(1);
    }
    console.log('plugin/ is up to date');
}
