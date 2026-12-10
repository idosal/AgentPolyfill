// Build the relocatable renderer and its dependency notices in the package staging area.
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const helper = resolve(root, '../claude-code/mod/helper');
const modules = join(helper, 'node_modules');
const bundler = resolve(root, '../../events/pi');
const {build} = createRequire(join(bundler, 'package.json'))('esbuild');
const read = path => readFileSync(path, 'utf8');

export async function buildRenderer(renderer, notices) {
  const outputs = new Map();
  const notes = new Set();
  const options = {absWorkingDir:root, bundle:true, platform:'node', format:'esm', target:'node22',
      nodePaths:[modules], minify:true, write:false, metafile:true, logLevel:'silent'};

  async function compile(entry, destination, extra) {
      const result = await build({...options, entryPoints:[entry], ...extra});
      outputs.set(destination, result.outputFiles[0].contents);
      for (const input of Object.keys(result.metafile.inputs)) {
          const match = input.replaceAll('\\', '/').match(/(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)\//);
          if (match) notes.add(match[1]);
      }
  }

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
      outputs.set('renderer/playwright/' + file, readFileSync(join(pw, file)));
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
          '--plugin', '.', '--entry', 'notices.js', '--bundle', 'renderer', '--esbuild-from', bundler]);
      outputs.set('THIRD_PARTY_LICENSES.txt', readFileSync(join(scratch, 'THIRD_PARTY_LICENSES.txt')));
  } finally { rmSync(scratch, {recursive:true, force:true}); }
  for (const [name, bytes] of outputs) {
    const file = name === 'THIRD_PARTY_LICENSES.txt' ? notices : join(renderer, name.slice('renderer/'.length));
    mkdirSync(dirname(file), {recursive:true});
    writeFileSync(file, bytes);
  }
}
