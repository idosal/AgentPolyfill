// Build the installed plugin and the copy carried by a publisher's plugin.
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOOLS, INSTRUCTIONS } from './src/words.ts';

const root = fileURLToPath(new URL('.', import.meta.url));
const check = process.argv.includes('--check');
const output = process.argv.slice(2).find(arg => arg !== '--check');
const full = output ? resolve(output) : join(root, 'plugin/dist');
const copy = output ? join(full, 'bundle') : join(root, 'bundle');

function asset(file, bytes) {
    if (check) {
        if (!readFileSync(file).equals(Buffer.from(bytes))) throw Error(file + ' is stale: run npm run build');
    } else {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, bytes);
    }
}
for (const [entry, target] of [['src/helper.ts', full], ['src/bundled-helper.ts', join(copy, 'dist')]]) {
    const outfile = join(target, 'helper.mjs');
    const result = await build({
        absWorkingDir: root, entryPoints: [entry], outfile, platform: 'node', format: 'esm',
        target: 'node20', bundle: true, minify: true, sourcemap: false, write: false,
        banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' }
    });
    asset(outfile, result.outputFiles[0].contents);
}

asset(join(full, 'words.json'), JSON.stringify({ tools: TOOLS, instructions: INSTRUCTIONS }, null, 2) + '\n');
const pkg = JSON.parse(readFileSync(join(root, 'package.json')));
asset(join(copy, 'version.json'), JSON.stringify({ name: pkg.name, version: pkg.version }, null, 2) + '\n');
asset(join(copy, '__init__.py'), readFileSync(join(root, 'src/bundled.py')));
for (const name of ['_helper.py', '_servers.py', '_portable.py', '_bundle_kit.py', '_bundle_choice.py']) {
    const source = name === '_portable.py' ? '../../events/hermes/plugin' : '../../../tools/hermes/shared';
    const bytes = readFileSync(join(root, source, name));
    if (name.startsWith('_bundle')) asset(join(copy, name), bytes);
    else if (!output) asset(join(root, 'plugin', name), bytes);
}
if (check) console.log('Standalone plugin and bundled copy match their sources.');
