// macOS isolates plugin management from the installed runtime and the user's configuration.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { adapter, client, gate, install, tools } from './bundle-fixture.mjs';

const installed = join(homedir(), '.gemini');
const builtin = join(installed, 'antigravity-cli/builtin');
const executable = process.env.PATH.split(delimiter).map(p => join(p, 'agy')).find(existsSync);
if (!executable || !existsSync(join(builtin, '.checksum')) || !existsSync('/usr/bin/sandbox-exec')) {
    console.error('SKIP: requires macOS, an installed agy executable and its extracted builtin runtime.');
    process.exit(77);
}
const home = realpathSync(mkdtempSync(join(tmpdir(), 'agy-skills-local-')));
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

    console.log('agy ' + agy('--version').trim());
    const outdir = join(home, 'test-tools');
    await build({ absWorkingDir: join(adapter, '../core/test-fixtures'), entryPoints: ['harness.ts', 'fixture-skills-server.ts'],
        outdir, outExtension: { '.js': '.mjs' }, format: 'esm', platform: 'node', target: 'node20', bundle: true });
    const { skill, scenarioOf } = await import(pathToFileURL(join(outdir, 'harness.mjs')).href);
    for (const [i, owner] of ['alpha', 'beta'].entries()) {
        install(roots[i], owner, i === 0 ? ['events', 'skills'] : ['skills'],
            scenarioOf([skill(owner, { 'notes.txt': 'Supporting notes.' })]), join(outdir, 'fixture-skills-server.mjs'));
        agy('plugin', 'validate', '--strict', roots[i]);
        agy('plugin', 'install', roots[i]);
        rmSync(roots[i], { recursive: true, force: true });
    }
    const rows = JSON.parse(agy('plugin', 'list', '--json'));
    const [a, b] = ['alpha', 'beta'].map(name => {
        const row = rows.find(r => r.name === name && r.enabled);
        assert.equal(row?.path, join(plugins, name));
        return row;
    });
    assert.deepEqual(a.mcpServers.sort(), ['docs', 'ev', 'sk']);
    assert.deepEqual(b.mcpServers.sort(), ['docs', 'sk']);
    console.log('Antigravity validated, installed and registered both publishers and the coinstalled Events server.');
    const leader = await client(a, env, 'sk', 'cli'), id = randomUUID();
    try {
        assert.deepEqual(await leader.tools(), tools);
        const follower = await client(b, env, 'sk', 'cli');
        try { assert.deepEqual(await follower.tools(), []); } finally { await follower.close(); }
        const listing = await leader.call('list_skills', {}, id);
        for (const name of ['alpha', 'beta']) assert.ok(listing.includes('"' + name + '/docs"'), listing);
        assert.doesNotMatch(listing, /alpha_ev|alpha_sk|beta_sk/);
        const args = { server: 'beta/docs', uri: 'skill://beta/SKILL.md' };
        const card = gate(a, env, id, 'load_skill', args);
        assert.equal(card.decision, 'force_ask', card.reason);
        const load = await leader.request('tools/call', { name: 'load_skill', arguments: { ...args, ...card.overwrite } });
        assert.equal(load.isError, false, load.content[0].text);
        assert.match(load.content[0].text, /Body of beta/);
        assert.match(await leader.call('read_skill_file', { server: args.server, skill: args.uri, path: 'notes.txt' }, id), /Supporting notes/);
        console.log('Installed MCP transport listed all four Skills tools, served both owners and redeemed a version-bound hook ticket.');
    } finally { await leader.close(); }
    agy('plugin', 'install', join(adapter, 'plugin'));
    for (const row of [a, b]) {
        const dormant = await client(row, env, 'sk', 'cli');
        try { assert.deepEqual(await dormant.tools(), []); } finally { await dormant.close(); }
    }
    console.log('Installing the full Skills plugin made both copies list zero tools.');
} finally { rmSync(home, { recursive: true, force: true }); }
