// Build the standalone plugin and the Files copy, or check their committed bytes with --check.
// A positional filename builds only the standalone extension at that path.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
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
const options = {
    absWorkingDir: root,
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
};
const full = await build({ ...options, define: { 'import.meta.filesLabel': 'undefined' }, entryPoints: ['src/extension.ts'], outfile: out });
const outputs = full.outputFiles ?? [];
if (!given) {
    const copy = await build({
        ...options, define: { 'import.meta.filesLabel': '"Files"' },
        entryPoints: ['src/bundled.ts'], outfile: resolve(root, 'bundle/bundle.mjs'),
        target: 'node22'
    });
    // Keep the settings command's status and diagnostics.
    const choice = await build({ ...options, entryPoints: ['src/choice.ts'], outfile: resolve(root, 'bundle/choice.mjs'), drop: [], target: 'node22' });
    outputs.push(...copy.outputFiles ?? [], ...choice.outputFiles ?? []);
    const { name, version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
    const path = resolve(root, 'bundle/release.json');
    const text = JSON.stringify({ extension: name, host: 'copilot', version }, null, 2) + '\n';
    if (check) outputs.push({ path, text });
    else writeFileSync(path, text);
}
if (check) {
    for (const file of outputs) {
        if (file.text !== readFileSync(file.path, 'utf8')) throw Error(file.path + ' is stale: run npm run build');
    }
    console.log('the bundle is up to date');
}
