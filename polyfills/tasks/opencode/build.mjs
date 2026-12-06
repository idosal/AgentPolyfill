import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));
const nodeOptions = {
    absWorkingDir: root,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    bundle: true,
    minify: true,
    external: ['@opencode/plugin/*', '@opencode/plugin'],
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' }
};
await build({
    ...nodeOptions,
    entryPoints: ['src/server.ts', 'src/tui.ts', 'src/rpc.ts'],
    outdir: resolve(process.argv[2] ?? resolve(root, 'plugin'))
});

// Desktop loads one CommonJS bundle and provides its own GUI and Solid modules.
await build({
    absWorkingDir: root,
    entryPoints: ['src/gui.ts'],
    outfile: resolve(process.argv[2] ?? resolve(root, 'plugin'), 'gui.cjs'),
    platform: 'browser',
    format: 'cjs',
    bundle: true,
    minify: true,
    external: ['@opencode/plugin/gui', '@opencode/plugin/rpc', 'solid-js']
});

// An explicit output directory builds the four standalone plugin exports.
if (!process.argv[2]) {
    const outdir = resolve(root, 'bundle');
    await build({
        ...nodeOptions,
        entryPoints: { bundled: 'src/bundled.ts', terminal: 'src/bundle-terminal.ts' },
        outExtension: { '.js': '.mjs' }, outdir
    });
    const { name, version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
    writeFileSync(resolve(outdir, 'version.json'), JSON.stringify({ name, version }) + '\n');
}
