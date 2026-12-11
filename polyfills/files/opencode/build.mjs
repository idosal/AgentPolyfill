// Bundles the plugin, with the shared client (../core), into plugin/: server.js (OpenCode's server), tui.js (its
// terminal), rpc.js (what both share) and gui.cjs (Desktop's experimental GUI entry point). The folder runs on its
// own. The two entries for an owner's bundled copy and its version marker go in bundle/.
// OpenCode provides its own plugin modules.
//
//   node build.mjs            build both the full plugin and the copy
//   node build.mjs folder     build the full plugin into the given folder
//   node build.mjs --check    compare the shipped entries with the sources
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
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
const copy = resolve(root, 'bundle');
const nodeBuild = {
    ...common,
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
};
const results = await Promise.all([
    build({ ...nodeBuild, entryPoints: { server: 'src/plugin.ts', tui: 'src/tui.ts', rpc: 'src/rpc.ts' }, outdir: out }),
    // Desktop loads one CommonJS bundle and provides its own GUI and Solid modules.
    build({ ...common, entryPoints: ['src/gui.ts'], outfile: resolve(out, 'gui.cjs'), platform: 'browser', format: 'cjs', external: ['@opencode/plugin/gui', '@opencode/plugin/rpc', 'solid-js'] })
]);
if (!given) {
    results.push(await build({ ...nodeBuild, entryPoints: { bundled: 'src/bundled.ts', terminal: 'src/bundle-terminal.ts' },
        outdir: copy, outExtension: { '.js': '.mjs' } }));
}
const { name, version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const marker = { path: resolve(copy, 'version.json'), text: JSON.stringify({ name, version }) + '\n' };
if (!check && !given) writeFileSync(marker.path, marker.text);
if (check) {
    const stale = [...results.flatMap((r) => r.outputFiles), ...(given ? [] : [marker])].filter((f) => {
        try {
            return readFileSync(f.path, 'utf8') !== f.text;
        } catch {
            return true;
        }
    });
    if (stale.length) {
        console.error(`OpenCode build is stale (${stale.map((f) => relative(out, f.path)).join(', ')}): run npm run build`);
        process.exit(1);
    }
    console.log(given ? 'Full plugin is up to date' : 'plugin/ and bundle/ are up to date');
}
