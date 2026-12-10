// Exercise the archive after extraction without the checkout on its module path.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const archive = resolve(process.argv[2]);
const temp = mkdtempSync(join(tmpdir(), 'apps-native-install-'));
try {
  copyFileSync(archive, join(temp, 'platform.tgz'));
  execFileSync('tar', ['-xzf', 'platform.tgz'], {cwd:temp});
  const root = join(temp, 'package');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json')));
  assert.ok(existsSync(join(root, pkg.pi.extensions[0])));
  const apps = join(root, 'polyfills/apps');
  const load = path => import(pathToFileURL(join(apps, path)).href);
  const {rendererSetupMessage} = await load('pi/renderer.mjs');
  assert.equal(rendererSetupMessage(), undefined);
  const openCode = JSON.parse(readFileSync(join(apps, 'opencode/package.json')));
  for (const entry of Object.values(openCode.exports)) assert.ok(existsSync(join(apps, 'opencode', entry)));

  const {counterSessions} = await load('opencode/sessions.mjs');
  const sessions = counterSessions();
  try {
    let approvals = 0;
    assert.equal((await sessions.open('archive', () => { approvals++; })).structuredContent.count, 0);
    const binding = {sessionID:'archive', receipt:sessions.latest('archive').receipt};
    assert.equal((await sessions.increment(binding)).structuredContent.count, 1);
    assert.equal(approvals, 1);
  } finally { await sessions.close(); }
  const {createCellWorker, createJsCellWorker} = await load('claude-code/mod/helper/cell-frame.mjs');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVQI12Osq6v7z8DAwMDEAAUAJcgCfSJnHtgAAAAASUVORK5CYII=', 'base64');
  const frame = {png, cols:8, rows:4, cellWidth:8, cellHeight:16, top:0, photos:[], lines:true,
    truecolor:true, texts:[{x:0, cy:8, t:'Hi 界', color:'#6587b9'}], rowPatch:{base:null, version:1}};
  const failures = [];
  const native = createCellWorker({rowPatches:true, onFallback:error => failures.push(error)});
  const js = createJsCellWorker();
  try {
    assert.deepEqual(await native.paint(frame), await js.paint(frame));
    assert.equal(failures.length, 0);
    // Deliberately exceed the native grid bound: this can trigger the callback
    // only if the installed package actually started its own native binary.
    const wide = {...frame, cols:241, rowPatch:{base:1, version:2}};
    assert.deepEqual(await native.paint(wide), await js.paint(wide));
    assert.equal(failures.length, 1);
  } finally { native.close(); js.close(); }
  const fixture = name => fileURLToPath(new URL(name, import.meta.url));
  const cli = fixture('../../../events/pi/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js');
  const profile = join(temp, 'agent');
  mkdirSync(profile);
  const observations = join(temp, 'observations');
  const env = {HOME:temp, USERPROFILE:temp, PATH:process.env.PATH, SystemRoot:process.env.SystemRoot,
    PI_CODING_AGENT_DIR:profile, CATALOG_OBSERVATIONS:observations};
  writeFileSync(join(profile, 'mcp.json'), JSON.stringify({mcpServers:{catalog:{command:process.execPath,
    args:[fixture('catalog-server.mjs')], exposure:'direct', toolExposure:{switch_catalog:'direct'}}}}));
  const runPi = args => execFileSync(process.execPath, [cli, ...args], {cwd:temp, env, timeout:30000, input:''});
  runPi(['install', root]);
  runPi(['--offline','--no-session','--provider','catalog-observer','--model','offline',
    '-e',fixture('catalog-provider.ts'),'-p','Switch editions']);
  const [before, after] = readFileSync(observations, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.ok(before.active.includes('mcp__catalog__retired'));
  assert.ok(!after.active.includes('mcp__catalog__retired'));
  assert.ok(!JSON.stringify([before, after]).includes('mcp__catalog__app_label'));
  console.log('Verified the Pi installation, OpenCode counter, native rows and same-frame JS fallback.');
  if (process.argv.includes('--live')) {
    // Keep this test's relative imports next to the extracted adapter and driver.
    const plugin = join(apps, 'opencode');
    const browserTest = join(plugin, 'browser.test.mjs');
    copyFileSync(fixture('../../opencode/browser.test.mjs'), browserTest);
    const run = spawnSync(process.execPath, ['--test', browserTest], {cwd:temp, encoding:'utf8',
      env:{...process.env, MCP_APPS_CLI_CELL_ENGINE:'auto', MCP_APPS_CLI_SNAP:'0', MCP_APPS_CLI_DEBUG:'1'},
      stdio:['ignore','pipe','inherit'], timeout:60000, maxBuffer:4 << 20});
    process.stdout.write(run.stdout ?? '');
    if (run.error) throw run.error;
    assert.equal(run.status, 0, 'Packaged browser counter failed');
    assert.match(run.stdout, /native cell worker rendered its first frame/);
    assert.doesNotMatch(run.stdout, /native cell worker: /);
    rmSync(browserTest);
    execFileSync(process.execPath, ['--test', fixture('../../opencode/host.test.ts')], {cwd:temp,
      env:{...process.env, MCP_APPS_TEST_OPENCODE_PLUGIN:plugin}, stdio:'inherit', timeout:150000});
    execFileSync('python3', [fixture('session.py'), process.execPath, cli, '--install', root],
      {cwd:temp, stdio:'inherit', timeout:180000});
  }
} finally { rmSync(temp, {recursive:true, force:true}); }
