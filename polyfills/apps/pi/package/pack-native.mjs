// Make an installable, relocatable package for this platform from the same
// renderer that bundle verification checks. Run build-cell-worker.mjs first.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRenderer } from './build-renderer.mjs';
import { nativeCellBinary } from '../../claude-code/mod/helper/native-cells.mjs';

const pi = fileURLToPath(new URL('../', import.meta.url));
const apps = dirname(resolve(pi));
const {build} = createRequire(resolve(apps, '../events/pi/package.json'))('esbuild');
const out = process.argv[2];
if (!out) throw Error('Pass an output directory for the platform archive.');
const {name, version} = JSON.parse(readFileSync(join(pi, 'package.json'), 'utf8'));
const platform = process.platform + '-' + process.arch;
const temp = mkdtempSync(join(tmpdir(), 'apps-native-'));
const root = join(temp, 'package');
const target = join(root, 'polyfills/apps');
const renderer = join(target, 'claude-code/mod/helper');
try {
  mkdirSync(join(target, 'pi'), {recursive:true});
  await build({entryPoints:[join(pi, 'index.ts')], outfile:join(target, 'pi/index.mjs'),
    bundle:true, target:'node22', platform:'node', format:'esm', tsconfig:join(pi, 'tsconfig.json'), external:['@earendil-works/*']});
  await buildRenderer(renderer, join(root, 'RENDERER_LICENSES.txt'));
  const worker = join(renderer, 'bin', platform, basename(nativeCellBinary));
  mkdirSync(dirname(worker), {recursive:true});
  copyFileSync(nativeCellBinary, worker);
  copyFileSync(join(pi, 'renderer.mjs'), join(target, 'pi/renderer.mjs'));
  copyFileSync(join(apps, 'claude-code/mod/helper/row-frames.mjs'), join(renderer, 'row-frames.mjs'));
  mkdirSync(join(target, 'opencode'));
  for (const file of ['package.json','server.ts','tui.tsx','rpc.ts','native.mjs','sessions.mjs','README.md']) {
    copyFileSync(join(apps, 'opencode', file), join(target, 'opencode', file));
  }
  await build({entryPoints:[join(apps, 'opencode/counter.mjs')], outfile:join(target, 'opencode/counter.mjs'),
    bundle:true, minify:true, target:'node22', platform:'node', format:'esm', tsconfig:join(pi, 'tsconfig.json'),
    banner:{js:'import {createRequire} from "node:module"; const require = createRequire(import.meta.url);'}});
  const notices = resolve(apps, '../../tools/bundle-notices.mjs');
  execFileSync(process.execPath, [notices, join(apps, 'opencode'), '--plugin', 'opencode', '--entry', 'counter.mjs',
    '--out', join(target, 'opencode/THIRD_PARTY_LICENSES.txt'), '--esbuild-from', resolve(apps, '../events/pi')]);
  copyFileSync(join(pi, 'package/README.md'), join(root, 'README.md'));
  copyFileSync(resolve(apps, '../../LICENSE'), join(root, 'LICENSE'));
  copyFileSync(join(apps, 'claude-code/THIRD_PARTY_LICENSES.txt'), join(root, 'HELPER_LICENSES.txt'));
  writeFileSync(join(root, 'package.json'), JSON.stringify({name, version, type:'module', license:'Apache-2.0',
    pi:{extensions:['./polyfills/apps/pi/index.mjs'], prompts:[], skills:[], themes:[]}}, null, 2) + '\n');
  mkdirSync(out, {recursive:true});
  const archive = resolve(out, 'mcp-apps-terminal-' + version + '-' + platform + '.tgz');
  // Git for Windows treats a drive letter in the archive name as a remote host.
  execFileSync('tar', ['-czf', 'platform.tgz', 'package'], {cwd:temp, env:{...process.env, COPYFILE_DISABLE:'1'}});
  copyFileSync(join(temp, 'platform.tgz'), archive);
  console.log(archive);
} finally { rmSync(temp, {recursive:true, force:true}); }
