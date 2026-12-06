import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Helper } from '../../../events/codex/test/harness.ts';
import { bundleProfile } from '../../../events/muse/test/bundle-profile.ts';
import { scenarioOf, skill } from '../../core/test-fixtures/harness.ts';

export const adapter = fileURLToPath(new URL('../', import.meta.url));
export const manifest = JSON.parse(readFileSync(join(adapter, 'bundle-manifest.json'), 'utf8'));
export const toolNames = ['list_skills', 'load_skill', 'read_skill_file', 'list_skill_directory'];
export const guide = skill('planting', { 'references/seed.md': 'Plant this seed.', 'references/sun.md': 'Bright sun.' });

export function publisher(root: string) {
    const entry = 'mcp/feed.mjs';
    mkdirSync(join(root, 'mcp'), { recursive: true });
    const fixture = readFileSync(new URL('../../core/test-fixtures/fixture-skills-server.ts', import.meta.url), 'utf8');
    writeFileSync(join(root, entry),
        "process.env.FIXTURE_SCENARIO = process.env.MUSE_PLUGIN_ROOT + '/scenario.json';\n" +
        "process.env.FIXTURE_LOG = process.env.MUSE_PLUGIN_DATA_DIR + '/requests';\n" + stripTypeScriptTypes(fixture));
    writeFileSync(join(root, 'scenario.json'), JSON.stringify(scenarioOf([guide])));
    return { id: 'feed', transport: 'stdio', command: ['node', entry] };
}

export function copies(t: TestContext) {
    const p = bundleProfile();
    const clients: Helper[] = [];
    p.terminal(false);
    t.after(async () => {
        for (const h of clients) if (h.child.exitCode === null && !h.child.signalCode) await h.stop();
        await p.close();
    });
    function install(owner: string, settings?: object, version = manifest.version, bundled = true) {
        p.install(owner);
        const row = p.rows.get(owner);
        const root = row.record.cache_path;
        const caps = row.plugin.capabilities;
        const feed = publisher(root);
        caps.mcp_servers[0] = { ...feed, source_path: join(root, feed.command[1]), source_relative_path: feed.command[1] };
        if (bundled) {
            const folder = 'nested/skills';
            const dst = join(root, folder);
            mkdirSync(dst, { recursive: true });
            for (const { from, to } of manifest.files) copyFileSync(join(adapter, from), join(dst, to));
            if (settings) writeFileSync(join(dst, 'bundle.json'), JSON.stringify(settings));
            for (const edit of manifest.entry.json) {
                const kind = edit.path[1] === 'hooks' ? 'hook' : 'mcp_server';
                for (const cap of JSON.parse(JSON.stringify(edit.append).replaceAll('{folder}', folder).replaceAll('--skills=' + manifest.version, '--skills=' + version))) {
                    const rel = cap.command.find(arg => arg.endsWith('.mjs'));
                    caps[kind + 's'].push({ ...cap, source_relative_path: rel, source_path: join(root, rel) });
                    const stable_id = 'plugin:' + owner + ':' + kind + ':' + cap.id, digest = row.record.package_sha256;
                    row.runtime_capabilities.push({ status: 'trusted_enabled', candidate: {
                        stable_id, plugin_id: owner, kind, capability_id: cap.id, source_digest: digest, definition_hash: digest
                    } });
                    p.approvals[stable_id] = { enabled: true, trusted_definition_hash: digest };
                }
            }
        }
        p.save();
        return root;
    }
    function start(owner: string, extra = {}) {
        const env = { ...p.env(owner), ...extra };
        const entry = join(env.MUSE_PLUGIN_ROOT, 'nested/skills/skills-bundle.mjs');
        const h = new Helper(env, entry, ['--skills=' + manifest.version]);
        clients.push(h);
        return h;
    }
    function hook(owner: string, kind: 'prompt' | 'open', fields: object, extra = {}) {
        const env = { ...p.env(owner), ...extra };
        const entry = join(env.MUSE_PLUGIN_ROOT, 'nested/skills/skills-' + kind + '.mjs');
        const run = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', entry, '--skills=' + manifest.version, '--' + kind], {
            env, encoding: 'utf8', timeout: 15000,
            input: JSON.stringify({ hook_event_name: kind === 'prompt' ? 'UserPromptSubmit' : 'PostToolUse', session_id: env.MUSE_SESSION_ID, ...fields })
        });
        assert.equal(run.status, 0, run.stderr);
        return run.stdout && JSON.parse(run.stdout);
    }
    const say = (owner: string, prompt: string) => hook(owner, 'prompt', { prompt });
    async function listed(owner: string, extra = {}) {
        const h = start(owner, extra);
        const rows = (await h.request('tools/list')).result.tools;
        if (rows.length) await h.stop();
        return rows.map(t => t.name);
    }
    return { p, install, start, hook, say, listed, state: (id: string) => join(p.data(id), 'mcp-skill-reference'),
        native: join(p.env('alpha').HOME, '.config/muse/skills') };
}
