// Verify the public release install outside a checkout. Host processes run separately
// with a scratch home, only the publisher installed and only loopback available.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { here, json, manifest, tree, write } from '../examples/plugin-with-polyfill/test/real-hosts/common.mjs';
import * as clock from '../examples/plugin-with-polyfill/test/real-hosts/clock.mjs';

const inventory = {
    'claude-code': ['apps', 'events'],
    opencode: ['events', 'files', 'skills', 'tasks'],
    codex: ['events', 'files', 'skills', 'tasks'],
    copilot: ['events', 'files', 'tasks'],
    pi: ['apps', 'events', 'files', 'skills', 'tasks'],
    hermes: ['events', 'files', 'skills', 'tasks'],
    antigravity: ['events', 'files', 'skills'],
    muse: ['events', 'files', 'skills', 'tasks']
};
const [host, mode, childRoot, binary] = process.argv.slice(2);
assert.ok(Object.hasOwn(inventory, host));
assert.ok(['clock','auto','setup'].includes(mode));
const isClock = mode === 'clock';
const owner = isClock ? 'minute-clock' : 'orchard';
const families = isClock ? ['events'] : inventory[host];
const root = childRoot || realpathSync(mkdtempSync(join(tmpdir(), 'ap-')));
const home = join(root, 'home'), temp = join(root, 'tmp'), market = join(root, 'market');
const plugin = join(root, 'source', owner), installed = join(market, owner);
const requests = join(root, 'requests');
const lines = () => readFileSync(requests, 'utf8').trim().split('\n').map(s => JSON.parse(s).method);

function publisher() {
    const dir = ['muse','hermes'].includes(host) ? join(plugin, 'mcp') : plugin;
    mkdirSync(dir, { recursive: true });
    copyFileSync(join(here, 'publisher.mjs'), join(dir, 'upstream.mjs'));
    write(join(dir, 'feed.mjs'), 'process.env.FIXTURE_LOG = ' + JSON.stringify(requests) + ';\nawait import("./upstream.mjs");\n');
    const put = (path, data) => write(join(plugin, path), data);
    if (['pi','opencode'].includes(host)) {
        put('dev.json', { mcpServers: { feed: { command: 'node', args: ['feed.mjs'] } } });
        put('.npmignore', 'dev.json\n');
    }
    const server = { command: 'node', args: ['${PLUGIN_ROOT}/feed.mjs'] };
    switch (host) {
        case 'claude-code':
            put('.claude-plugin/plugin.json', manifest);
            put('.mcp.json', { mcpServers: { feed: { ...server, args: ['${CLAUDE_PLUGIN_ROOT}/feed.mjs'] } } }); break;
        case 'codex':
            put('.codex-plugin/plugin.json', { ...manifest, mcpServers: './.mcp.json' });
            put('.mcp.json', { mcpServers: { feed: { ...server, args: ['./feed.mjs'], cwd: '.' } } }); break;
        case 'copilot':
            put('plugin.json', manifest);
            put('.mcp.json', { mcpServers: { feed: { ...server, type: 'local', tools: ['*'] } } }); break;
        case 'antigravity':
            put('plugin.json', manifest); put('mcp_config.json', { mcpServers: { feed: server } }); break;
        case 'muse':
            put('.muse-plugin/plugin.json', { schemaVersion: 1, ...manifest, compat: { source: 'native', manifestDir: '.muse-plugin' },
                capabilities: { mcpServers: [{ id: 'feed', transport: 'stdio', command: ['node', 'mcp/feed.mjs'] }] } }); break;
        case 'hermes':
            put('mcp/plugin.json', { $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json', ...manifest });
            put('mcp/mcp.json', { $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json', mcpServers: { feed: { ...server, command: 'node', type: 'stdio' } } }); break;
        case 'pi':
            put('package.json', { ...manifest, type: 'module', pi: { extensions: ['./own.mjs'] } });
            put('own.mjs', `import { fileURLToPath } from 'node:url';\nexport default pi => pi.registerMcpServer('feed', { command: 'node', args: [fileURLToPath(new URL('./feed.mjs', import.meta.url))], exposure: 'direct' });\n`); break;
        case 'opencode':
            put('package.json', { ...manifest, type: 'module', exports: { '.': './own.mjs', './tui': './terminal.mjs' } });
            copyFileSync(join(here, 'opencode-plugin.mjs'), join(plugin, 'own.mjs'));
            copyFileSync(join(here, 'opencode-terminal.mjs'), join(plugin, 'terminal.mjs')); break;
    }
}

function author() {
    if (isClock) clock.publish({ host, plugin, owner });
    else publisher();
    const original = tree(plugin);
    const cli = process.env.PUBLISHED_CLI;
    const run = (...args) => execFileSync(cli, args, { encoding: 'utf8', cwd: plugin, timeout: 360000 });
    const flags = ['copilot','antigravity','opencode'].includes(host) ? ['--host', host] : [];
    const probe = ['pi','opencode'].includes(host) ? ['--probe-config', 'dev.json'] : [];
    const message = host === 'claude-code' && !isClock
        ? execFileSync('npx', ['--yes',process.env.PUBLIC_PACKAGE,'add','--auto'], {
            cwd:plugin, encoding:'utf8', timeout:360000,
            env:{ ...process.env, npm_config_cache:join(root,'npx-cache'), npm_config_ignore_scripts:'true' }
        })
        : run('add', '--auto', ...flags, ...probe);
    console.log(message.split('\n').filter(s => /cli-v|skipped|feed:|clock:/.test(s)).join('\n'));
    const [report] = JSON.parse(run('doctor', '--json', '--host', host));
    assert.deepEqual(report.bundles.map(b => b.form).sort(), families, message);
    for (const bundle of report.bundles) {
        assert.equal(bundle.discovery, 'automatic');
        assert.equal(bundle.files, 'ok');
    }
    const bundled = tree(plugin);
    run('check', '--host', host);
    assert.match(run('update', '--auto', '--check', ...flags, ...probe), /Everything matches/);
    assert.deepEqual(tree(plugin), bundled);
    if (!isClock) {
        const expected = ['claude-code','pi'].includes(host) ? ['server/discover','tools/list'] : ['server/discover'];
        assert.deepEqual(lines(), [...expected, ...expected]);
    }
    console.log('Public installation and refresh passed for', host, families);
    if (mode !== 'setup') {
        if (host === 'opencode') {
            mkdirSync(installed, { recursive: true });
            const [pkg] = JSON.parse(execFileSync('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', root], { cwd: plugin }));
            execFileSync('tar', ['-xzf', join(root, pkg.filename), '--strip-components=1', '-C', installed]);
            assert.ok(!existsSync(join(installed, 'dev.json')));
            const git = (...args) => execFileSync('git', args, { cwd: installed });
            git('init','-q','-b','main');
            git('add','--force','.');
            git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','Local publisher');
        } else cpSync(plugin, installed, { recursive: true });
        assert.deepEqual(tree(join(installed, 'vendor')), tree(join(plugin, 'vendor')));
        for (const d of [home,temp]) mkdirSync(d);
        const proxy = 'http://127.0.0.1:1';
        const env = { HOME:home, USERPROFILE:home, TMPDIR:temp, PATH:process.env.PATH, LANG:'en_US.UTF-8',
            XDG_CONFIG_HOME:join(home,'.config'), XDG_DATA_HOME:join(home,'.local/share'),
            XDG_CACHE_HOME:join(home,'.cache'), XDG_STATE_HOME:join(home,'.local/state'),
            HTTP_PROXY:proxy, HTTPS_PROXY:proxy, ALL_PROXY:proxy, NO_PROXY:'localhost,127.0.0.1,::1',
            GIT_ALLOW_PROTOCOL:'file', PYTHONDONTWRITEBYTECODE:'1', NODE_DISABLE_COMPILE_CACHE:'1',
            npm_config_offline:'true', BUN_CONFIG_NO_INSTALL:'1', BUN_RUNTIME_TRANSPILER_CACHE_PATH:'0',
            DISABLE_AUTOUPDATER:'1', OTEL_SDK_DISABLED:'true', MCP_EVENTS_RELAY:'off' };
        const policy = '(version 1)(allow default)(deny network-outbound (remote ip "*:*"))(allow network-outbound (remote ip "localhost:*"))';
        const exe = host === 'opencode' ? process.env.OPENCODE_BIN : process.env.CLAUDE_BIN;
        execFileSync('/usr/bin/sandbox-exec', ['-p',policy,process.execPath,process.argv[1],host,mode,root,exe],
            { cwd:root, env, stdio:'inherit', timeout:220000 });
        if (!isClock) assert.ok(!lines().some(m => ['tools/call', 'resources/read'].includes(m)));
    }
    run('remove', 'all', '--host', host);
    assert.deepEqual(tree(plugin), original);
    console.log('PASS', host, mode, 'original publisher restored');
}

async function session() {
    const adapter = await import('../examples/plugin-with-polyfill/test/real-hosts/' + host + '.mjs');
    const seen = new Set(), verified = [];
    const ctx = {
        owner, host, root, home, market, plugin, installed, bin:binary, families, auto:true, clock:isClock, phase:'bundled',
        note:console.log, measure:console.log, problem:msg => assert.fail(msg), validate:fn => fn(),
        unique:(label,ids) => assert.equal(new Set(ids).size, ids.length, label),
        family(name, actual, expected) {
            assert.deepEqual([...actual].sort(), [...expected].sort(), name);
            seen.add(name);
            console.log(name, actual);
        },
        expect(label, text, pattern) {
            assert.doesNotMatch(text, /refresh_view/);
            assert.match(text, pattern);
            verified.push(label);
            console.log(label, text.slice(0, 155));
        }
    };
    await adapter.prepare(ctx);
    if (isClock) await clock.inspect(ctx);
    else await adapter.inspect(ctx, false);
    assert.deepEqual([...seen].sort(), families);
    assert.ok(verified.length);
    console.log('Verified in host', host, verified);
}

if (childRoot) await session();
else try { author(); } finally { rmSync(root, { recursive:true, force:true, maxRetries:5 }); }
