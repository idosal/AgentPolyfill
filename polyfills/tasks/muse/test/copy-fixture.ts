import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Helper } from '../../../events/codex/test/harness.ts';
import { bundleProfile } from '../../../events/muse/test/bundle-profile.ts';

export const adapter = fileURLToPath(new URL('../', import.meta.url));
export const manifest = JSON.parse(readFileSync(join(adapter, 'bundle-manifest.json'), 'utf8'));
export const publisherFile = join(adapter, '../codex/test/fixture-tasks-server.mjs');
export const toolNames = ['list_task_tools', 'run_task', 'check_task', 'cancel_task', 'reply_to_task_choice', 'reply_to_task_text'];

async function previousRelease(folder: string, version: string) {
    const { build } = createRequire(new URL('../../../skills/codex/package.json', import.meta.url))('esbuild');
    await build({
        absWorkingDir: adapter, entryPoints: ['src/bundled.ts'], platform: 'node', target: 'node22', format: 'esm',
        outfile: join(folder, 'tasks-bundle.mjs'), bundle: true, preserveSymlinks: true,
        banner: { js: 'import {createRequire} from "node:module";const require=createRequire(import.meta.url);' },
        plugins: [{ name: 'fixture-release', setup(builder) {
            builder.onLoad({ filter: /\.muse-plugin\/plugin\.json$/ }, () => ({ contents: JSON.stringify({ version }), loader: 'json' }));
        } }]
    });
    writeFileSync(join(folder, 'version.json'), JSON.stringify({ name: 'mcp-tasks-muse', version }));
}

export function copies(t: TestContext) {
    const p = bundleProfile();
    p.terminal(false);
    const clients: Helper[] = [];
    t.after(async () => {
        for (const h of clients) if (h.child.exitCode === null && !h.child.signalCode) await h.stop();
        await p.close();
    });
    async function install(owner: string, options: { settings?: object; version?: string; url?: string; tasks?: boolean } = {}) {
        p.install(owner);
        const row = p.rows.get(owner), root = row.record.cache_path;
        const caps = row.plugin.capabilities;
        const file = join(root, 'feed.mjs');
        const fixture = readFileSync(publisherFile, 'utf8').replace(/^#![^\n]*\n/, '');
        writeFileSync(file, "process.env.FIXTURE_LOG = process.env.MUSE_PLUGIN_DATA_DIR + '/requests';\n" + fixture);
        caps.mcp_servers[0] = options.url ? { id: 'feed', transport: 'http', url: options.url } :
            { id: 'feed', transport: 'stdio', command: ['node', 'feed.mjs'], source_relative_path: 'feed.mjs', source_path: file };
        if (options.tasks !== false) {
            const version = options.version ?? manifest.version;
            const folder = 'nested/tasks', dest = join(root, folder);
            mkdirSync(dest, { recursive: true });
            for (const { from, to } of manifest.files) copyFileSync(join(adapter, from), join(dest, to));
            if (version !== manifest.version) await previousRelease(dest, version);
            if (options.settings) writeFileSync(join(dest, 'bundle.json'), JSON.stringify(options.settings));
            for (const edit of manifest.entry.json) {
                const kind = edit.path[1] === 'hooks' ? 'hook' : 'mcp_server';
                for (const declaration of edit.append) {
                    const command = declaration.command.map(arg => arg.replace('{folder}', folder).replace('--tasks=' + manifest.version, '--tasks=' + version));
                    const rel = command.find(arg => arg.endsWith('.mjs'));
                    caps[kind + 's'].push({ ...declaration, command, source_relative_path: rel, source_path: join(root, rel) });
                    const stable_id = `plugin:${owner}:${kind}:${declaration.id}`, digest = row.record.package_sha256;
                    row.runtime_capabilities.push({ status: 'trusted_enabled', candidate: {
                        kind, stable_id, plugin_id: owner, capability_id: declaration.id, source_digest: digest, definition_hash: digest
                    } });
                    p.approvals[stable_id] = { enabled: true, trusted_definition_hash: digest };
                }
            }
        }
        p.save();
    }
    function start(owner: string, extra = {}) {
        const cap = p.rows.get(owner).plugin.capabilities.mcp_servers.find(c => c.id === 'tasks-copy');
        const h = new Helper({ ...p.env(owner), ...extra }, cap.source_path, cap.command.slice(2));
        clients.push(h);
        return h;
    }
    function say(owner: string, prompt: string, session = p.session) {
        const cap = p.rows.get(owner).plugin.capabilities.hooks.find(c => c.id === 'tasks-copy-prompt');
        const env = p.env(owner);
        const r = spawnSync(process.execPath, cap.command.slice(1).map(a => a === cap.source_relative_path ? cap.source_path : a), {
            env, encoding: 'utf8', timeout: 15000, input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: session, prompt })
        });
        assert.equal(r.status, 0, r.stderr);
        return r.stdout && JSON.parse(r.stdout);
    }
    async function listed(owner: string, extra = {}) {
        const h = start(owner, extra);
        const tools = (await h.request('tools/list')).result.tools;
        if (tools.length) await h.stop();
        return tools.map(t => t.name);
    }
    return { p, install, start, say, listed };
}
