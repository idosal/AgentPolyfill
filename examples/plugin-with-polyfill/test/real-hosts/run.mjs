// One local plugin carries every available family. Each real host lists its copies
// before installation, during full-plugin takeover and after uninstalling it.
// Removing the publisher bundles must also restore the original source tree.
// Run node examples/plugin-with-polyfill/test/real-hosts/run.mjs [--auto | --clock | --shared] [host ...].
// --shared gives Claude Code, Codex and Copilot CLI one plugin with one server list, and sets up all three.
// --clock exercises the shipped minute clock across the next UTC minute in Claude Code and OpenCode.
// A host is found on PATH or through its variable: CLAUDE_BIN, CODEX_BIN, COPILOT_BIN, HERMES_BIN, AGY_BIN,
// MUSE_BIN, OPENCODE_BIN, and PI_TEST_CLI for Pi's cli.js. A host that isn't installed is skipped.
// Each host runs in a scratch home with the network limited to this machine. No model, key or account is used.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, resolve } from 'node:path';
import { here, repo, hash, json, sharing } from './common.mjs';

const hosts = { 'claude-code': 'claude', codex: 'codex', copilot: 'copilot', pi: 'pi', hermes: 'hermes', antigravity: 'agy', muse: 'muse', opencode: 'opencode' };
const clock = process.argv.includes('--clock');
const shared = process.argv.includes('--shared');
const auto = clock || process.argv.includes('--auto');
const args = process.argv.slice(2).filter(arg => !['--auto', '--clock', '--shared'].includes(arg));
if (shared) {
    if (auto) throw Error('Use --shared alone');
    if (!args.length) args.push(...sharing);
    if (args.some(h => !sharing.includes(h))) throw Error('Expected host names from ' + sharing.join(', '));
}
if (clock) {
    if (!args.length) args.push('claude-code', 'opencode');
    if (args.some(h => !['claude-code', 'opencode'].includes(h))) throw Error('The clock runs in Claude Code and OpenCode');
}
if (args.some(h => !Object.hasOwn(hosts, h))) throw Error('Expected host names from ' + Object.keys(hosts).join(', '));
const home = homedir();
const protectedDirs = ['.claude', '.codex', '.copilot', '.pi', '.gemini', '.hermes', '.local/share/opencode', '.local/share/muse'].map(d => join(home, d));
const search = [...new Set([dirname(process.execPath), join(home, '.local/bin'), ...process.env.PATH.split(delimiter)])];
function binary(host) {
    const variable = { 'claude-code': 'CLAUDE_BIN', antigravity: 'AGY_BIN', pi: 'PI_TEST_CLI' }[host] ?? host.toUpperCase() + '_BIN';
    if (process.env[variable]) return resolve(process.env[variable]);
    if (host === 'pi') return join(repo, 'polyfills/events/pi/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js');
    if (host === 'opencode') {
        const local = join(repo, 'tools/opencode/node_modules/@opencode', 'cli-' + process.platform + '-' + process.arch, 'bin/opencode');
        if (existsSync(local)) return local;
    }
    return search.map(p => join(p, hosts[host])).find(existsSync);
}
// The OpenCode copies use the plugin format of OpenCode 2.4.
function tooOld(host, bin) {
    if (host !== 'opencode') return;
    const scratch = mkdtempSync(join(tmpdir(), 'opencode-version-'));
    try {
        const env = { HOME: scratch, PATH: search.join(delimiter), XDG_CONFIG_HOME: join(scratch, 'config'), XDG_DATA_HOME: join(scratch, 'data'),
            XDG_STATE_HOME: join(scratch, 'state'), XDG_CACHE_HOME: join(scratch, 'cache') };
        const out = (spawnSync(bin, ['--version'], { encoding: 'utf8', timeout: 20000, env }).stdout || '').trim();
        const [, major, minor] = /(\d+)\.(\d+)\.\d+/.exec(out) || [];
        if (!major || +major < 2 || (+major === 2 && +minor < 4)) return `${bin} is OpenCode ${out || 'of an unknown version'}. The copies need 2.4 or newer: set OPENCODE_BIN to one.`;
    } finally { rmSync(scratch, { recursive: true, force: true }); }
}
function mtimes() {
    const entries = {};
    for (const dir of protectedDirs) {
        entries[dir] = null;
        if (existsSync(dir)) for (const path of [dir, ...readdirSync(dir).map(n => join(dir, n))]) {
            entries[path] = lstatSync(path, { bigint: true, throwIfNoEntry: false })?.mtimeNs.toString();
        }
    }
    return entries;
}
// Host processes cannot fetch release assets. Let the regular installer
// verify published helpers before entering isolation, then pass only those
// files to the worker. The worker verifies the manifest again during setup.
function prepareApps(root) {
    const { files } = json(join(repo, 'polyfills/apps/claude-code/bundle-manifest.json'));
    const helpers = files.filter(f => f.url);
    if (helpers.some(f => !f.sha256)) return;
    const plugin = join(root, 'prefetch');
    mkdirSync(join(plugin, '.claude-plugin'), { recursive: true });
    writeFileSync(join(plugin, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'prefetch', version: '1.0.0' }));
    const local = process.env.AGENTPOLYFILL_TEST_ASSETS;
    execFileSync(process.execPath, [join(here, '../../add-polyfill.cjs'), 'add', 'apps', '--plugin', plugin,
        '--from', repo, '--host', 'claude-code', ...(local ? ['--assets', resolve(local)] : [])], { timeout: 300000 });
    const assets = join(root, 'assets');
    mkdirSync(assets);
    for (const { to, url } of helpers) copyFileSync(join(plugin, 'vendor/apps', to), join(assets, basename(url)));
    rmSync(plugin, { recursive: true, force: true });
}
async function check(host, bin) {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'bundles-' + host + '-')));
    try {
        if ((host === 'claude-code' || shared) && !clock) prepareApps(root);
        const scratchHome = join(root, 'home'), temp = join(root, 'tmp');
        for (const dir of [scratchHome, temp]) mkdirSync(dir);
        const proxy = 'http://127.0.0.1:1';
        const env = { HOME: scratchHome, USERPROFILE: scratchHome, TMPDIR: temp, PATH: search.join(delimiter), LANG: 'en_US.UTF-8',
            XDG_CONFIG_HOME: join(scratchHome, '.config'), XDG_DATA_HOME: join(scratchHome, '.local/share'), XDG_STATE_HOME: join(scratchHome, '.local/state'), XDG_CACHE_HOME: join(scratchHome, '.cache'),
            CODEX_HOME: join(scratchHome, '.codex'), COPILOT_HOME: join(scratchHome, '.copilot'), HERMES_HOME: join(scratchHome, '.hermes'),
            HERMES_SRC: process.env.HERMES_SRC || join(home, '.hermes/hermes-agent'), AGY_RUNTIME: join(home, '.gemini'),
            COPILOT_PACKAGE_CACHE: join(process.env.XDG_CACHE_HOME || (process.platform === 'darwin' ? join(home, 'Library/Caches') : join(home, '.cache')), 'copilot/pkg', process.platform + '-' + process.arch),
            ...(process.env.COPILOT_CLI_DIST_DIR && { COPILOT_CLI_DIST_DIR: process.env.COPILOT_CLI_DIST_DIR }),
            HTTP_PROXY: proxy, HTTPS_PROXY: proxy, ALL_PROXY: proxy, NO_PROXY: '127.0.0.1,localhost,::1', GIT_ALLOW_PROTOCOL: 'file',
            PYTHONDONTWRITEBYTECODE: '1', NODE_DISABLE_COMPILE_CACHE: '1', npm_config_offline: 'true', BUN_CONFIG_NO_INSTALL: '1',
            BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0', DISABLE_AUTOUPDATER: '1', OTEL_SDK_DISABLED: 'true', MCP_EVENTS_RELAY: 'off' };
        // The host, its plugin helpers and their children inherit the same network fence.
        const policy = ['(version 1)(allow default)(deny network-outbound (remote ip "*:*"))(allow network-outbound (remote ip "localhost:*"))',
            ...[...protectedDirs, repo].map(p => '(deny file-write* (subpath ' + JSON.stringify(p) + '))')].join('\n');
        const argv = [process.execPath, join(here, 'worker.mjs'), host, root, bin, ...(clock ? ['--clock'] : auto ? ['--auto'] : shared ? ['--shared'] : [])];
        const linux = ['--user', '--map-root-user', '--net', 'sh', '-ec', 'ip link set lo up; exec "$@"', 'worker'];
        const [exe, params] = process.platform === 'darwin' ? ['/usr/bin/sandbox-exec', ['-p', policy, ...argv]] : ['unshare', [...linux, ...argv]];
        const worker = spawn(exe, params, { cwd: root, env, detached: true, stdio: 'inherit' });
        function stopGroup() {
            if (!worker.pid) return;
            try { process.kill(-worker.pid, 'SIGKILL'); } catch (e) { if (e.code !== 'ESRCH') throw e; }
        }
        const deadline = setTimeout(stopGroup, 240000);
        let status, signal;
        try { [status, signal] = await once(worker, 'close'); }
        finally { clearTimeout(deadline); stopGroup(); }
        const file = join(root, 'result.json');
        if (!existsSync(file)) throw Error('isolated worker exited ' + (status ?? signal));
        const row = json(file);
        if (status !== 0 && !row.errors.length) row.errors.push('worker exited ' + (status ?? signal));
        return row;
    } finally { rmSync(root, { recursive: true, force: true, maxRetries: 5 }); }
}
const rows = [], before = mtimes();
const cardManifest = join(repo, 'polyfills/server-cards/opencode/bundle-manifest.json');
let cardHash = args.length && !args.includes('opencode') ? null : hash(readFileSync(cardManifest));
for (const host of Object.keys(hosts).filter(h => !args.length || args.includes(h))) {
    const bin = binary(host);
    let row = { host, setup: [], listed: [], takeover: '—', recovered: '—', restored: '—', errors: [] };
    try {
        if (!bin || !existsSync(bin)) row.skip = 'missing binary ' + (bin || hosts[host]);
        else if ((row.skip = tooOld(host, bin))) ;
        else {
            row = await check(host, bin);
            if (host === 'opencode' && hash(readFileSync(cardManifest)) !== cardHash) {
                console.log('Server Cards manifest changed. Repeating OpenCode.');
                cardHash = hash(readFileSync(cardManifest));
                row = await check(host, bin);
                if (hash(readFileSync(cardManifest)) !== cardHash) row.errors.push('Server Cards manifest changed again during rerun');
            }
        }
    } catch (e) { row.errors.push(e.message); }
    rows.push(row);
}
const after = mtimes();
const drift = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(p => before[p] !== after[p]);
const directoriesChanged = drift.filter(p => protectedDirs.includes(p));
console.log('Personal home directory mtimes (8 checked):', directoriesChanged.length ? directoriesChanged.join(', ') : 'unchanged');
if (drift.length) console.log('Changes during the run:', drift.map(p => `${p} ${before[p]} -> ${after[p]}`).join(', '));
console.log('Host | Result | Families set up | Families listed | Full takeover | Tools recovered | Source restored');
for (const row of rows) {
    console.log([row.host, row.skip ? 'SKIP' : row.errors.length ? 'FAIL' : 'PASS', row.setup.join(', '), row.listed.join(', '), row.takeover, row.recovered, row.restored].join(' | '));
    if (row.metrics) console.log('  ' + JSON.stringify(row.metrics));
    for (const msg of row.skip ? [row.skip] : row.errors) console.log('  ' + msg);
}
if (process.env.POLYFILL_BENCHMARK_JSON) {
    writeFileSync(process.env.POLYFILL_BENCHMARK_JSON, JSON.stringify(rows.map(row => ({
        host: row.host, outcome: row.skip ? 'skipped' : row.errors.length ? 'failed' : 'passed',
        ...(auto && { mode: clock ? 'clock' : 'auto', setup: row.setup, listed: row.listed, errors: row.errors, skip: row.skip }),
        metrics: row.metrics, restored: row.restored, takeover: row.takeover, recovered: row.recovered,
    })), null, 2) + '\n');
}
// Other live sessions may update a child of a protected folder during a run.
process.exitCode = Number(directoriesChanged.length > 0 || rows.some(r => r.errors.length || (args.length && r.skip)) || rows.every(r => r.skip));
