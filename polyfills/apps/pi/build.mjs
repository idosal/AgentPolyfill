// Build the relocatable Pi extension and the helper that it starts.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const helper = resolve(root, '../claude-code/mod/helper');
const modules = process.env.PI_APPS_BUILD_MODULES ?? join(helper, 'node_modules');
const bundler = resolve(root, '../../events/pi');
const {build, transform} = createRequire(join(bundler, 'package.json'))('esbuild');
const check = process.argv.includes('--check');
const read = path => readFileSync(path, 'utf8');
const json = value => JSON.stringify(value, null, 2) + '\n';
const version = JSON.parse(read(join(root, 'package.json'))).version;
const outputs = new Map();
const notes = new Set();
const options = {absWorkingDir:root, bundle:true, platform:'node', format:'esm', target:'node22',
    nodePaths:[modules], minify:true, write:false, metafile:true, logLevel:'silent'};

async function compile(entry, destination, extra) {
    const result = await build({...options, entryPoints:[entry], ...extra});
    outputs.set(destination, result.outputFiles[0].contents);
    for (const input of Object.keys(result.metafile.inputs)) {
        const match = input.match(/(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)\//);
        if (match) notes.add(match[1]);
    }
}

await compile('src/bundled.ts', 'bundled.js', {external:['@earendil-works/*']});
await compile(join(helper, 'helper.mjs'), 'renderer/helper.mjs', {
    banner:{js:'import {createRequire as nodeRequire} from "node:module"; const require = nodeRequire(import.meta.url);'},
    plugins:[{name:'renderer-files', setup(build) {
        build.onResolve({filter:/^playwright-core$/}, () => ({path:'./playwright/index.mjs', external:true}));
        build.onResolve({filter:/^\.\/cell-frame\.mjs$/}, () => ({path:'./cell-frame.mjs', external:true}));
    }}],
});
for (const name of ['cell-frame','strips-worker']) {
    await compile(join(helper, name + '.mjs'), 'renderer/' + name + '.mjs', {});
}

// Playwright publishes these CommonJS bundles with __dirname-relative runtime
// lookups. Preserve that layout, including its browser registry and notices.
const pw = join(modules, 'playwright-core');
for (const file of ['index.js','index.mjs','package.json','browsers.json','lib/bootstrap.js','lib/coreBundle.js',
    'lib/utilsBundle.js','lib/utilsBundle.js.LICENSE','ThirdPartyNotices.txt']) {
    const bytes = readFileSync(join(pw, file));
    // Minify only the two prebuilt driver modules. Preserve function/class
    // names, CommonJS paths, notices and the lazy renderer process boundary.
    const shrink = file === 'lib/coreBundle.js' || file === 'lib/utilsBundle.js';
    const source = shrink ? (await transform(bytes, {
        target: 'node22', platform: 'node', minify: true, keepNames: true,
        charset: 'utf8', legalComments: 'eof',
    })).code : bytes;
    outputs.set('renderer/playwright/' + file, source);
}
notes.add('playwright-core');
const host = read(join(helper, 'host/host.js'));
outputs.set('renderer/host/host.js', host);
for (const match of host.matchAll(/^\s*\/\/ node_modules\/((?:@[^/]+\/)?[^/]+)\//gm)) notes.add(match[1]);

const lock = JSON.parse(read(join(helper, 'package-lock.json')));
const scratch = mkdtempSync(join(tmpdir(), 'apps-pi-notices-'));
try {
    // The notice generator reads esbuild inputs. Include the packages already
    // compiled into the browser host and the separately loaded driver as well.
    symlinkSync(resolve(modules), join(scratch, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
    const imports = [];
    for (const name of [...notes].sort()) {
        const file = 'node_modules/' + name + '/package.json';
        if (JSON.parse(read(join(scratch, file))).version !== lock.packages['node_modules/' + name]?.version) {
            throw Error('Install the locked renderer dependencies before building: ' + name);
        }
        imports.push('import "./' + file + '";');
    }
    writeFileSync(join(scratch, 'notices.js'), imports.join('\n'));
    execFileSync(process.execPath, [resolve(root, '../../../tools/bundle-notices.mjs'), scratch,
        '--plugin', '.', '--entry', 'notices.js', '--bundle', 'bundled.js and renderer', '--esbuild-from', bundler]);
    outputs.set('THIRD_PARTY_LICENSES.txt', readFileSync(join(scratch, 'THIRD_PARTY_LICENSES.txt')));
} finally { rmSync(scratch, {recursive:true, force:true}); }

outputs.set('LICENSE', readFileSync(resolve(root, '../../../LICENSE')));
outputs.set('version.json', json({name:'mcp-apps-pi', version}));
const files = ['README.md', ...outputs.keys()].map(to => ({
    from:'bundle/' + to, to, sha256:createHash('sha256').update(outputs.get(to) ?? readFileSync(join(root, 'bundle', to))).digest('hex'),
}));
const manifest = {extension:'apps', host:'pi', version, folder:'vendor/apps', files,
    entry:{json:[{file:'package.json', path:['pi','extensions'], append:'./{folder}/bundled.js'}]}};
function emit(path, contents) {
    if (check) {
        if (!readFileSync(path).equals(Buffer.from(contents))) throw Error(relative(root, path) + ' differs from a fresh build.');
    } else {
        mkdirSync(dirname(path), {recursive:true});
        writeFileSync(path, contents);
    }
}
for (const [file, bytes] of outputs) emit(join(root, 'bundle', file), bytes);
emit(join(root, 'bundle-manifest.json'), json(manifest));
console.log((check ? 'Verified ' : 'Built ') + files.length + ' Pi Apps bundle files.');
