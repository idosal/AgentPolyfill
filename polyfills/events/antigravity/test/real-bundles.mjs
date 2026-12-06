// macOS isolates plugin management from the installed runtime and the user's configuration.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { adapter, client, hook, install } from './bundle-fixture.mjs';

const installed = join(homedir(), '.gemini');
const builtin = join(installed, 'antigravity-cli/builtin');
const executable = process.env.PATH.split(delimiter).map(p => join(p, 'agy')).find(existsSync);
if (!executable || !existsSync(join(builtin, '.checksum')) || !existsSync('/usr/bin/sandbox-exec')) {
    console.error('SKIP: requires macOS, an installed agy executable and its extracted builtin runtime.');
    process.exit(77);
}
const home = realpathSync(mkdtempSync(join(tmpdir(), 'agy-events-local-')));
const bin = join(home, 'bin'), cli = join(home, '.gemini/antigravity-cli'), config = join(home, '.gemini/config');
const roots = ['alpha', 'beta'].map(n => join(home, 'sources', n));
const plugins = join(config, 'plugins');
const quote = s => "'" + s.replaceAll("'", "'\\''") + "'";
try {
    for (const path of [bin, cli, plugins, join(home, 'tmp'), join(cli, 'log')]) mkdirSync(path, { recursive: true, mode: 0o700 });
    symlinkSync(builtin, join(cli, 'builtin'));
    const sdk = join(installed, 'config/node_modules/sidecar_sdk');
    if (existsSync(sdk)) {
        mkdirSync(join(config, 'node_modules'));
        symlinkSync(sdk, join(config, 'node_modules/sidecar_sdk'));
    }
    // Only the disposable installation, its registry and CLI log are writable by agy.
    // A missing cache, downloaded component or virtual environment cannot be populated.
    const profile = join(home, 'local.sb');
    writeFileSync(profile, [
        '(version 1)', '(allow default)', '(deny network*)', '(deny file-write*)',
        '(allow file-write* (literal "/dev/null") (subpath ' + JSON.stringify(plugins) + ') (subpath ' + JSON.stringify(join(cli, 'log')) + ')',
        ...['config.json', '.migrated', 'import_manifest.json', 'mcp_config.json'].map(p => '(literal ' + JSON.stringify(join(config, p)) + ')'),
        '(literal ' + JSON.stringify(join(cli, 'cli.log')) + '))'
    ].join('\n'));
    writeFileSync(join(bin, 'agy'), '#!/bin/sh\nexec /usr/bin/sandbox-exec -f ' + quote(profile) + ' ' + quote(realpathSync(executable)) + ' "$@"\n', { mode: 0o700 });
    const env = { HOME: home, TMPDIR: join(home, 'tmp'), PATH: [bin, dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter), LANG: 'C' };
    function agy(...args) {
        const result = spawnSync(join(bin, 'agy'), args, { cwd: home, env, encoding: 'utf8', timeout: 10000, killSignal: 'SIGKILL', maxBuffer: 512 * 1024 });
        assert.equal(result.status, 0, (result.stderr || result.stdout || String(result.error)).slice(0, 1500));
        return result.stdout;
    }
    const version = agy('--version').trim();
    assert.match(version, /\b1\.5\.25\b/);
    console.log('agy ' + version);
    for (const [i, owner] of ['alpha', 'beta'].entries()) {
        install(roots[i], owner, i ? 'tools/events' : 'vendor/other/events');
        agy('plugin', 'validate', '--strict', roots[i]);
        agy('plugin', 'install', roots[i]);
        rmSync(roots[i], { recursive: true, force: true });
    }
    const rows = () => JSON.parse(agy('plugin', 'list', '--json'));
    const find = name => {
        const row = rows().find(r => r.name === name && r.enabled === true);
        assert.equal(row?.path, join(plugins, name));
        return row;
    };
    const a = find('alpha'), b = find('beta'), id = randomUUID();
    for (const r of [a, b]) assert.deepEqual(r.mcpServers.sort(), ['ev', 'feed']);
    console.log('Two local plugins validated, installed and listed with their server keys.');
    const leader = await client(a, env, 'ev', 'cli');
    try {
        const follower = await client(b, env, 'ev', 'cli');
        try { assert.deepEqual(await follower.tools(), []); } finally { await follower.close(); }
        assert.equal((await leader.tools()).length, 6);
        const list = await leader.call('list_event_types', {}, id);
        assert.match(list, /alpha_feed/); assert.match(list, /beta_feed/);
        const watch = await leader.call('watch_event', { server: 'beta_feed', event: 'ticket.created' }, id);
        assert.match(watch, /\[beta\]/);
        assert.deepEqual(hook(b.path, env, 'SessionStart', { conversationId: id }), {});
        assert.deepEqual(hook(a.path, env, 'Stop', { conversationId: id }), {});
    } finally { await leader.close(); }
    console.log('Installed MCP commands and hooks served both publishers through one copy.');
    const full = join(adapter, 'plugin');
    agy('plugin', 'validate', '--strict', full);
    agy('plugin', 'install', full);
    for (const row of [a, b]) {
        const dormant = await client(row, env, 'ev', 'cli');
        try { assert.deepEqual(await dormant.tools(), []); } finally { await dormant.close(); }
    }
    const service = await client(find('mcp-events'), env, 'events', 'cli');
    try {
        const list = await service.call('list_event_types', {}, id);
        assert.match(list, /alpha_feed/); assert.match(list, /beta_feed/);
        assert.doesNotMatch(list, /alpha_ev|beta_ev/);
    } finally { await service.close(); }
    console.log('Full plugin served both plugin feeds and both copies returned no tools.');
} finally { rmSync(home, { recursive: true, force: true }); }
