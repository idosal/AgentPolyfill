// Run with node test/real-bundles.mjs --terminal. All model traffic uses loopback.
// The installed package's Node entry runs the real CLI without a lease in its runtime directory.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { adapter, plugin, read, write } from './bundle-fixture.mjs';

const cache = process.platform === 'darwin' ? join(homedir(), 'Library/Caches') : process.env.XDG_CACHE_HOME || join(homedir(), '.cache');
const runtime = process.env.COPILOT_CLI_DIST_DIR || join(cache, 'copilot/pkg', process.platform + '-' + process.arch, '1.0.121');
if (!existsSync(join(runtime, '.extraction-complete')) || !existsSync(join(runtime, 'index.js')) || read(join(runtime, 'package.json')).version !== '1.0.121') {
    throw Error('Set COPILOT_CLI_DIST_DIR to an already extracted Copilot CLI 1.0.121 runtime.');
}
const dir = mkdtempSync(join(tmpdir(), 'copilot-events-real-'));
const env = { PATH: process.env.PATH, HOME: dir, TMPDIR: dir, COPILOT_HOME: join(dir, '.copilot'),
    COPILOT_CACHE_HOME: join(dir, 'cache'), COPILOT_CLI_DIST_DIR: runtime,
    COPILOT_AUTO_UPDATE: 'false', COPILOT_OFFLINE: 'true', COPILOT_MODEL: 'gpt-4.1', COPILOT_PROVIDER_API_KEY: 'none',
    COPILOT_TELEMETRY: 'false', NO_COLOR: '1' };
const binary = process.env.COPILOT_BIN || 'copilot';
const groups = new Set();
const launch = (command, args, extra = {}) => {
    const child = spawn(command, args, { cwd: dir, env: { ...env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    groups.add(child.pid);
    return child;
};
function kill(pid) {
    try { process.kill(-pid, 'SIGKILL'); } catch (e) { if (e.code !== 'ESRCH') throw e; }
}
const cleanup = () => {
    for (const pid of groups) if (pid) kill(pid);
    rmSync(dir, { recursive: true, force: true });
};
process.on('exit', cleanup);
for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => process.exit(1));

try {
    mkdirSync(env.COPILOT_HOME);
    const version = spawnSync(binary, ['--binary-version'], { env, cwd: dir, encoding: 'utf8', timeout: 5000 });
    assert.match(version.stdout || '', /Copilot binary version: 1\.0\.121\b/);
    const port = await new Promise((resolve, reject) => {
        const server = createServer();
        server.on('error', reject).listen(0, '127.0.0.1', () => { const port = server.address().port; server.close(() => resolve(port)); });
    });
    env.COPILOT_PROVIDER_BASE_URL = 'http://127.0.0.1:' + port + '/v1';
    const modelLog = join(dir, 'model.jsonl');
    const model = launch(process.execPath, [join(adapter, 'test/fake-model.mjs')], { PORT: String(port), FAKE_MODEL_LOG: modelLog });
    for (let i = 0; ; i++) {
        if (await fetch(env.COPILOT_PROVIDER_BASE_URL + '/models').then(r => r.ok, () => false)) break;
        if (i >= 80 || model.exitCode !== null) throw Error('The loopback model did not start.');
        await delay(50);
    }
    const a = plugin(dir, 'alpha'), b = plugin(dir, 'beta');
    const claimsDir = join(env.COPILOT_HOME, 'events-claims');
    const sessions = join(env.COPILOT_HOME, 'session-state');
    const modes = ['bundled', 'separate', 'full', 'unattended', 'repeat-unattended'];
    if (process.argv.includes('--terminal')) modes.push('saved-off');
    for (const mode of modes) {
        const full = mode === 'full';
        const separate = mode === 'separate';
        const unattended = mode.endsWith('unattended');
        const savedOff = mode === 'saved-off';
        if (savedOff) {
            // The terminal switches default-on beta off with its own choice.mjs before any setup question.
            const terminal = spawnSync('python3', [join(adapter, 'test/terminal-choice.py'), process.execPath, join(runtime, 'index.js'), '--experimental',
                '--allow-all-tools', '--plugin-dir', a.rootPath, '--plugin-dir', b.rootPath], { cwd: dir, env: { ...env, TERM: 'xterm-256color', FAKE_MODEL_LOG: modelLog }, encoding: 'utf8', timeout: 60000 });
            assert.equal(terminal.status, 0, terminal.stderr || terminal.stdout);
            console.log(terminal.stdout.trim());
        }
        const owners = savedOff ? [a, b, plugin(dir, 'gamma')] : [a, b];
        const roots = owners.map(p => p.rootPath);
        const leader = unattended ? b : a;
        const previousSessions = new Set(existsSync(sessions) ? readdirSync(sessions) : []);
        if (separate) chmodSync(claimsDir, 0o755);
        if (unattended) write(join(a.rootPath, 'nested/arbitrary copy/bundle.json'), { ask: true });
        const paths = full ? [...roots, join(adapter, 'plugin')] : roots;
        const calls = separate ? 'CALL alpha_events_list_event_types {} ;; CALL beta_events_list_event_types {}'
            : full ? 'CALL list_event_types {}' : 'CALL ' + leader.name + '_events_list_event_types {}';
        const offset = readFileSync(modelLog).length;
        const child = launch(process.execPath, [join(runtime, 'index.js'), '--experimental', ...paths.flatMap(p => ['--plugin-dir', p]), '--allow-all-tools', '-p', calls]);
        let out = '';
        child.stdout.on('data', b => { out = (out + b).slice(-12000); });
        child.stderr.on('data', b => { out = (out + b).slice(-12000); });
        const timer = setTimeout(() => kill(child.pid), 45000);
        let code;
        try { code = await new Promise((resolve, reject) => { child.on('error', reject); child.on('exit', resolve); }); }
        finally { clearTimeout(timer); kill(child.pid); groups.delete(child.pid); }
        const lines = readFileSync(modelLog).subarray(offset).toString().trim().split('\n').filter(Boolean).map(s => JSON.parse(s));
        const tools = new Set(lines.flatMap(l => l.tools || []));
        const results = lines.flatMap(l => l.msgs || []).filter(m => m.role === 'tool').map(m => JSON.stringify(m.content));
        assert.equal(code, 0, out);
        for (const owner of owners) {
            const name = owner.name + '_events_list_event_types';
            assert.equal(tools.has(name), separate || (!full && owner === leader), name + '\n' + out);
            if ((unattended && owner === a) || (savedOff && owner === b)) {
                assert.ok(!results.some(s => s.includes(owner.name + '-server')));
                continue;
            }
            assert.ok(results.some(s => s.includes(owner.name + '-server') && s.includes('ticket.created')), owner.name + '\n' + out);
        }
        assert.equal(tools.has('list_event_types'), full);
        if (!full) assert.equal([...tools].filter(n => /^(alpha|beta|gamma)_events_/.test(n)).length, separate ? 12 : 6);
        if (savedOff) {
            console.log('PASS alpha served alpha and gamma with default-on beta switched off.');
            continue;
        }
        if (separate) {
            for (const result of results) assert.ok(!(result.includes('alpha-server') && result.includes('beta-server')));
            chmodSync(claimsDir, 0o700);
            console.log('PASS each copy served only its own servers with a nonprivate claims directory.');
            continue;
        }
        if (full) assert.ok(![...tools].some(n => /^(alpha|beta)_events_/.test(n)));
        if (unattended) {
            assert.ok(!existsSync(join(env.COPILOT_HOME, 'events-choices')));
            const notice = 'Events for alpha is off because Copilot could not show the question.';
            const reported = [out, ...readdirSync(sessions).filter(id => !previousSessions.has(id)).flatMap(id => {
                const events = join(sessions, id, 'events.jsonl');
                return existsSync(events) ? [readFileSync(events, 'utf8')] : [];
            })].some(text => text.includes(notice) && text.includes('choice.mjs'));
            assert.equal(reported, mode === 'unattended', mode + ' notice');
            console.log('PASS ' + mode + ' session showed the expected notice count and saved no choice.');
            continue;
        }
        if (!full) {
            const logsDir = join(env.COPILOT_HOME, 'bundled-events');
            const pids = readdirSync(logsDir).map(key => /\[(\d+)\] mcp-events/.exec(readFileSync(join(logsDir, key, 'mcp-events.log'), 'utf8'))?.[1]);
            assert.equal(pids.length, 2); assert.ok(pids[0]); assert.equal(pids[0], pids[1]);
            assert.ok(existsSync(claimsDir));
        }
        console.log(full ? 'PASS full plugin served both plugin servers with bundled tools absent.' : 'PASS one extension process served both owners with six tools.');
    }
} finally { cleanup(); process.removeListener('exit', cleanup); }
