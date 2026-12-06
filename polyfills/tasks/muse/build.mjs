import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const { build } = createRequire(new URL('../../skills/codex/package.json', import.meta.url))('esbuild');
const output = new URL('./bundle/tasks-bundle.mjs', import.meta.url);
const result = await build({
    absWorkingDir: fileURLToPath(new URL('.', import.meta.url)), entryPoints: ['src/bundled.ts'],
    platform: 'node', target: 'node22', format: 'esm', bundle: true, minify: true, write: false,
    preserveSymlinks: true, banner: { js: 'import {createRequire} from "node:module";const require=createRequire(import.meta.url);' }
});
const bytes = result.outputFiles[0].contents;
if (process.argv.includes('--check')) {
    if (!readFileSync(output).equals(bytes)) throw Error('Rebuild ' + fileURLToPath(output));
} else writeFileSync(output, bytes);
