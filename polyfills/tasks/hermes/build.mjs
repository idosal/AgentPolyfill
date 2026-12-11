import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const check = process.argv.includes('--check');
const stale = [];
function asset(name, contents) {
    const path = resolve(root, name);
    if (check) {
        if (!readFileSync(path).equals(Buffer.from(contents))) stale.push(name);
    } else {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, contents);
    }
}
for (const folder of ['plugin', 'bundle']) {
    const outfile = folder + '/dist/helper.mjs';
    const result = await build({
        absWorkingDir: root, entryPoints: ['src/helper.ts'], outfile, write: false,
        platform: 'node', format: 'esm', target: 'node22', bundle: true, minify: true,
        define: { BUNDLED_TASKS: String(folder === 'bundle') },
        banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' }
    });
    asset(outfile, result.outputFiles[0].contents);
}
for (const name of ['_helper.py', '_servers.py', '_bundle_kit.py', '_bundle_choice.py']) {
    const folder = name.startsWith('_bundle') ? 'bundle' : 'plugin';
    asset(folder + '/' + name, readFileSync(resolve(root, '../../../tools/hermes/shared', name)));
}
asset('plugin/_portable.py', readFileSync(resolve(root, '../../events/hermes/plugin/_portable.py')));
// The setup command installs a single Python entry point for bundled Tasks.
asset('bundle/__init__.py', ['plugin/_task_tools.py', 'src/bundled.py']
    .map(file => readFileSync(resolve(root, file), 'utf8')).join('\n'));
const { name, version } = JSON.parse(readFileSync(resolve(root, 'package.json')));
asset('bundle/version.json', JSON.stringify({ name, version }, null, 2) + '\n');
asset('LICENSE', readFileSync(resolve(root, '../../../LICENSE')));
if (stale.length) throw Error('Rebuild stale files: ' + stale.join(', '));
