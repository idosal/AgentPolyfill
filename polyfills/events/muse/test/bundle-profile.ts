// The fixture exposes the same installed capabilities and approval hashes to each copy.
import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { Helper } from '../../codex/test/harness.ts';

const adapter = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(readFileSync(join(adapter, 'bundle-manifest.json'), 'utf8'));

export function bundleProfile() {
    const home = mkdtempSync(join(tmpdir(), 'events-inventory-'));
    const plugins = join(home, 'data/muse/plugins');
    const config = join(home, '.config/muse');
    const bin = join(home, 'bin');
    for (const dir of [plugins, config, bin]) mkdirSync(dir, { recursive: true });
    const session = randomUUID();
    const rows = new Map();
    const approvals: Record<string, unknown> = {};
    const clients: Helper[] = [];
    const status = { active: true, valid: true };
    const digest = 'sha256:' + '1'.repeat(64);
    const data = (owner: string) => join(plugins, 'data', owner);
    const root = (owner: string) => join(plugins, 'cache', owner);
    const env = (owner: string) => ({
        HOME: home,
        PATH: join(home, owner, 'bin') + ':' + process.env.PATH,
        MUSE_PLUGIN_ROOT: root(owner),
        MUSE_PLUGIN_ID: owner,
        MUSE_PLUGIN_DATA_DIR: data(owner),
        MUSE_SESSION_ID: session,
        MUSE_THREAD_ID: session
    });
    const save = () => {
        writeFileSync(
            join(config, 'settings.json'),
            JSON.stringify({ runtime_capabilities: approvals, mcpServers: { personal: { url: 'https://personal.invalid' } } })
        );
        writeFileSync(join(home, 'inventory'), JSON.stringify(Object.fromEntries(rows)));
    };
    writeFileSync(
        join(bin, 'muse'),
        `#!/usr/bin/env node
const fs=require('node:fs'),path=require('node:path'),home=process.env.HOME;
const rows=JSON.parse(fs.readFileSync(path.join(home,'inventory')));
const hiddenFile=path.join(path.dirname(process.argv[1]),'hidden');
const hidden=fs.existsSync(hiddenFile)?JSON.parse(fs.readFileSync(hiddenFile)):[];
const args=process.argv.slice(2);
const data=args[0]==='sessions'?{sessions:JSON.parse(fs.readFileSync(path.join(home,'sessions')))}:
args[0]==='config'?(fs.existsSync(path.join(home,'policy'))?JSON.parse(fs.readFileSync(path.join(home,'policy'))):{sources:[{state:'absent'}]}):args[1]==='list'?{plugins:Object.values(rows)}:
args[1]==='inspect'&&!hidden.includes(args[2])?rows[args[2]]:undefined;
if(!data)process.exit(1);
console.log(JSON.stringify(data));
`,
        { mode: 0o700 }
    );
    function install(owner: string, settings?: string) {
        const binaries = join(home, owner, 'bin');
        mkdirSync(binaries, { recursive: true });
        copyFileSync(join(bin, 'muse'), join(binaries, 'muse'));
        const folder = 'arbitrary/' + owner + '/events';
        const dest = join(root(owner), folder);
        mkdirSync(dest, { recursive: true });
        mkdirSync(data(owner), { recursive: true });
        for (const { from, to } of manifest.files) copyFileSync(join(adapter, from), join(dest, to));
        if (settings !== undefined) writeFileSync(join(dest, 'bundle.json'), settings);
        const capabilities: Record<string, any[]> = {
            mcpServers: [{ id: 'feed', transport: 'http', url: 'https://' + owner + '.invalid/mcp' }],
            hooks: []
        };
        const files = { '.muse-plugin/plugin.json': { capabilities } };
        for (const edit of manifest.entry.json) {
            const list = edit.path.reduce((o, k) => o[k], files[edit.file]);
            list.push(...JSON.parse(JSON.stringify(edit.append).replaceAll('{folder}', folder).replaceAll('{owner}', owner)));
        }
        function resolve(cap) {
            const rel = cap.command?.find(arg => arg.endsWith('.mjs'));
            return { ...cap, source_path: rel && join(root(owner), rel), source_relative_path: rel };
        }
        const caps = { mcp_servers: capabilities.mcpServers.map(resolve), hooks: capabilities.hooks.map(resolve) };
        const reviews = [];
        for (const [kind, items] of [
            ['mcp_server', caps.mcp_servers],
            ['hook', caps.hooks]
        ] as const)
            for (const cap of items) {
                const stable_id = ['plugin', owner, kind, cap.id].join(':');
                approvals[stable_id] = { enabled: true, trusted_definition_hash: digest };
                reviews.push({
                    status: 'trusted_enabled',
                    candidate: {
                        stable_id,
                        kind,
                        plugin_id: owner,
                        capability_id: cap.id,
                        source_digest: digest,
                        definition_hash: digest
                    }
                });
            }
        rows.set(owner, {
            ...status,
            record: { id: owner, enabled: true, manifest_family: 'native', package_sha256: digest, cache_path: root(owner) },
            plugin: { id: owner, capabilities: caps },
            runtime_capabilities: reviews
        });
        save();
    }
    function command(owner: string, kind?: string) {
        const caps = rows.get(owner).plugin.capabilities;
        return kind ? caps.hooks.find((h) => h.id === 'events-copy-' + kind) : caps.mcp_servers.find((c) => c.id === 'events-copy');
    }
    function say(owner: string, prompt: string) {
        const cap = command(owner, 'prompt');
        const r = spawnSync(process.execPath, cap.command.slice(1).map(arg => arg === cap.source_relative_path ? cap.source_path : arg), {
            env: env(owner),
            encoding: 'utf8',
            timeout: 10000,
            input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: session, prompt })
        });
        if (r.status !== 0 || r.stderr) throw Error(r.stderr);
        return r.stdout;
    }
    async function connect(owner: string, extra = {}) {
        const cap = command(owner),
            h = new Helper({ ...env(owner), ...extra }, cap.source_path, cap.command.slice(2));
        clients.push(h);
        await h.initialize();
        return h;
    }
    async function start(owner: string, extra = {}) {
        const h = await connect(owner, extra);
        return (await h.request('tools/list')).result.tools;
    }
    function terminal(tui: boolean) {
        writeFileSync(join(home, 'sessions'), JSON.stringify([{ sessionId: session, openedBy: tui ? 'tui' : 'exec' }]));
    }
    async function close() {
        for (const h of clients) if (h.child.exitCode === null && !h.child.signalCode) await h.stop();
        rmSync(home, { recursive: true, force: true });
    }
    function hide(owner: string, peers: string[]) {
        writeFileSync(join(home, owner, 'bin/hidden'), JSON.stringify(peers));
    }
    return { data, rows, save, start, connect, say, install, terminal, close, approvals, hide, env, session,
        claimsDir: join(plugins, '..', 'events-claims') };
}
