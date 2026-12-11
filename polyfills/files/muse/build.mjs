// Builds the standalone Muse plugin and the launcher and hooks a publisher carries in lib/files.
// The build check compares both sets of shipped files byte for byte.
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
const options = {
    absWorkingDir: root,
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
};
const full = await build({
    ...options, outdir: out,
    entryPoints: { server: 'src/server.ts', 'user-prompt-submit': 'src/prompt-hook.ts', 'show-question': 'src/question-hook.ts' }
});
const folder = resolve(root, 'bundle');
const bundled = await build({
    ...options, outdir: folder, entryPoints: { 'files-bundle': 'src/bundled.ts' }
});
const { name, version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const extra = [
    { path: resolve(folder, 'version.json'), text: JSON.stringify({ name, version }, null, 2) + '\n' },
    ...['prompt', 'question'].map(kind => ({ path: resolve(folder, 'files-' + kind + '.mjs'), text: "import './files-bundle.mjs';\n" }))
];
if (check) {
    const stale = [...full.outputFiles, ...bundled.outputFiles, ...extra].filter(f => {
        try { return readFileSync(f.path, 'utf8') !== f.text; }
        catch { return true; }
    });
    if (stale.length) {
        console.error(stale.map(f => f.path).join('\n') + ' is stale: run npm run build');
        process.exit(1);
    }
    console.log('plugin/dist and bundle are up to date');
} else {
    mkdirSync(folder, { recursive: true });
    for (const f of extra) writeFileSync(f.path, f.text);
}
