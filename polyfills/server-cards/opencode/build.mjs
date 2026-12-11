// Build the installable plugin and the two modules an owner ships.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const check = process.argv.includes('--check');

function verify(file, fresh) {
    if (readFileSync(resolve(root, file), 'utf8') !== fresh) {
        throw Error(file + ' is stale: run npm run build');
    }
    console.log(file + ' is up to date');
}

const entries = [
    ['src/plugin.ts', 'plugin/server.js'],
    ['src/bundled.ts', 'bundle/bundled.mjs'],
    ['src/terminal.ts', 'bundle/terminal.mjs'],
];
for (const [entry, file] of entries) {
    const result = await build({
        absWorkingDir: root,
        entryPoints: [entry],
        outfile: resolve(root, file),
        write: !check,
        platform: 'node',
        format: 'esm',
        target: 'node20',
        bundle: true,
        minify: true,
        sourcemap: false,
        legalComments: 'none',
        banner: { js: 'import { createRequire as __agentpolyfillRequire } from "node:module"; const require = __agentpolyfillRequire(import.meta.url);' },
        logLevel: check ? 'silent' : 'info'
    });
    if (check) verify(file, result.outputFiles[0].text);
}

const { version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const marker = JSON.stringify({ name: 'mcp-cards-opencode', version }) + '\n';
if (check) verify('bundle/version.json', marker);
else writeFileSync(resolve(root, 'bundle/version.json'), marker);
