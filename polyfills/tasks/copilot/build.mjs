import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pkg from './package.json' with { type: 'json' };

const root = fileURLToPath(new URL('.', import.meta.url));
const options = {
    absWorkingDir: root,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    bundle: true,
    minify: true,
    external: ['@github/copilot-sdk/extension'],
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' }
};
const outfile = resolve(process.argv[2] ?? resolve(root, 'plugin/extensions/mcp-tasks/extension.mjs'));
await build({ ...options, entryPoints: ['src/extension.ts'], outfile });
if (!process.argv[2]) {
    const outdir = resolve(root, 'dist');
    await build({ ...options, target: 'node22', entryPoints: { bundle: 'src/bundled.ts', choice: 'src/choice-cli.ts' },
        outExtension: { '.js': '.mjs' }, outdir });
    writeFileSync(resolve(outdir, 'release.json'), JSON.stringify({
        extension: pkg.name, host: 'copilot', version: pkg.version
    }, null, 2) + '\n');
}
