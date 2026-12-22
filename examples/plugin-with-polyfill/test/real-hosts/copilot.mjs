import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { command, json, owner, repo, short, tools } from './common.mjs';
export const takeover = 'ard';
export async function prepare(c) {
    Object.assign(process.env, { COPILOT_CACHE_HOME: process.env.XDG_CACHE_HOME, COPILOT_OFFLINE: 'true', COPILOT_AUTO_UPDATE: 'false',
        COPILOT_TELEMETRY: 'false', COPILOT_PROVIDER_BASE_URL: process.env.HTTP_PROXY + '/v1', COPILOT_PROVIDER_API_KEY: 'offline',
        COPILOT_MODEL: 'gpt-4.1', ...(!c.auto && { MCP_TASKS_FALLBACK: '1' }) });
    // An explicit distribution runs directly via index.js. The launcher on PATH
    // can belong to a different installation.
    const version = process.env.COPILOT_CLI_DIST_DIR
        ? json(join(process.env.COPILOT_CLI_DIST_DIR, 'package.json')).version
        : /GitHub Copilot CLI (\d+\.\d+\.\d+)/.exec(command(c.bin, ['--version']))?.[1];
    if (!version) throw Error('Cannot identify installed Copilot version');
    const runtime = process.env.COPILOT_CLI_DIST_DIR || join(process.env.COPILOT_PACKAGE_CACHE, version);
    if (json(join(runtime, 'package.json')).version !== version) throw Error('Copilot runtime version differs from the binary');
    process.env.COPILOT_CLI_DIST_DIR = runtime;
    c.cli = join(runtime, 'index.js');
    c.sdk = await import(pathToFileURL(join(runtime, 'copilot-sdk/index.js')));
    // Copilot installs by name from a marketplace; an install by path is going away.
    const market = 'polyfill-check';
    mkdirSync(join(c.market, '.github/plugin'), { recursive: true });
    writeFileSync(join(c.market, '.github/plugin/marketplace.json'), JSON.stringify({ name: market, owner: { name: 'Fixture' },
        plugins: [{ name: owner, description: 'Bundled copies under test', version: '1.0.0', source: './' + basename(c.installed) }] }, null, 2) + '\n');
    command(process.execPath, [c.cli, 'plugin', 'marketplace', 'add', c.market]);
    command(process.execPath, [c.cli, 'plugin', 'install', owner + '@' + market]);
    const listing = JSON.parse(command(process.execPath, [c.cli, 'plugin', 'list', '--json']));
    const entry = (listing.plugins ?? listing).find(p => p.name === owner);
    if (!entry) throw Error(JSON.stringify(listing));
    if (c.auto) return;
    const client = connect(c);
    try {
        await client.start();
        const installed = (await client.rpc.plugins.list()).plugins.find(p => p.enabled && p.name === owner);
        const { bundles } = json(join(installed.rootPath, '.add-polyfill-copilot.json'));
        command(process.execPath, [join(installed.rootPath, bundles.ard.folder, 'choice.mjs'), 'on']);
    } finally { await client.stop(); }
    console.log('Copilot ARD enabled with choice.mjs on. MCP_TASKS_FALLBACK=1 exposes the seven bundled Tasks tools.');
}
function connect(c) {
    return new c.sdk.CopilotClient({ mode: 'coding-agent', github: { useLoggedInUser: false }, runtime: c.sdk.RuntimeConnection.forSpawnedStdio({
        path: c.cli, workingDirectory: c.root, baseDirectory: process.env.COPILOT_HOME, args: ['--experimental', '--no-auto-update', '--disable-client-telemetry'], env: process.env }) });
}
export async function inspect(c, full) {
    if (full) {
        // The full plugin, as people install it: from this repository's marketplace.
        command(process.execPath, [c.cli, 'plugin', 'marketplace', 'add', repo]);
        command(process.execPath, [c.cli, 'plugin', 'install', 'ard-discovery@agent-polyfill']);
    }
    const client = connect(c);
    try {
        const session = await client.createSession({ model: 'gpt-4.1', workingDirectory: c.root, enableConfigDiscovery: true, extensions: { enabled: true },
            permissions: { onRequest: c.sdk.approveAll }, filesystem: { trustWorkingDirectory: 'session' }, experiments: { enableExperimentalMode: true } });
        const { servers } = await session.rpc.mcp.list();
        c.unique('server', servers.map(r => r.name));
        if (!full && servers.some(r => r.name === 'ard-discovery')) c.problem('full ARD server remained after removal');
        const own = ['feed', owner + '-ard', owner + '-cards', 'ard-discovery'];
        for (const r of servers) if (r.source === 'plugin' && !own.includes(r.name)) c.problem('unexpected plugin server ' + r.name);
        for (const r of servers) if (r.source === 'plugin' && (r.error || r.status === 'failed')) c.problem(JSON.stringify(r));
        const extensions = ['events', 'tasks', 'files'];
        const active = extensions.filter(f => !c.auto || f !== 'tasks');
        const expectedIds = extensions.flatMap(f => ['', '-inventory'].map(suffix => `plugin:${owner}:${owner}-${f}${suffix}`));
        let ext = [], names = [];
        const deadline = Date.now() + 15000;
        do {
            ext = (await session.rpc.extensions.list()).extensions;
            await session.rpc.tools.initializeAndValidate();
            names = (await session.rpc.tools.getCurrentMetadata()).tools.map(t => t.name);
            if (expectedIds.every(id => ext.some(e => e.id === id && e.status !== 'starting')) && active.every(f => names.some(n => n.startsWith(owner + '_' + f + '_')))) break;
            await delay(200);
        } while (Date.now() < deadline);
        c.unique('extension ID', ext.map(e => e.id)); c.unique('extension name', ext.map(e => e.name)); c.unique('tool', names);
        for (const id of expectedIds) if (!ext.some(e => e.id === id)) c.problem('missing extension ' + id);
        // An installed plugin's inventory extension exits when its check is done, and Copilot lists an exited extension as failed.
        const done = e => e.id.endsWith('-inventory') && e.status === 'failed' && !e.error;
        for (const e of ext) if (e.status !== 'running' && !done(e)) c.problem(c.phase + ' extension ' + JSON.stringify({ id: e.id, status: e.status, error: e.error }));
        const list = async name => (await session.rpc.mcp.listTools({ serverName: name })).tools.map(t => t.name);
        for (const f of c.families) {
            const prefix = owner + '_' + f + '_';
            if (extensions.includes(f)) c.family(f, names.filter(n => n.startsWith(prefix)), active.includes(f) ? tools[f].map(n => prefix + n) : []);
            else c.family(f, await list(owner + '-' + short(f)), full && f === takeover ? [] : tools[f]);
        }
        if (full) c.full(takeover, await list('ard-discovery'), ['ard_discover', 'ard_search', 'add_mcp_server']);
        if (c.auto) {
            c.note('Checking stock experimental Copilot with native Tasks and no fallback override.');
            for (const [name, expected] of [['events_list_event_types', /harvest\.ready/], ['files_list_file_servers', /feed: tools: harvest/]]) {
                const result = await session.rpc.tools.execute({ name: owner + '_' + name, arguments: {} });
                c.expect(name, result.textResultForLlm, expected);
            }
        }
    } finally { await client.stop(); }
}

export function restore(c) {
    command(process.execPath, [c.cli, 'plugin', 'uninstall', 'ard-discovery@agent-polyfill']);
}
