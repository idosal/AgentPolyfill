// Inspect the installed host's tool and skill registries without submitting a prompt.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { World, waitFor } from '../../../../tools/opencode/harness.ts';
import { fixture, hash, installOwner, namespace, repo } from './bundle-fixture.ts';

const root = mkdtempSync(join(tmpdir(), 'skills-installed-'));
try {
    const catalog = join(root, 'tools.json');
    const owner = 'acme-deploys';
    const ns = namespace(owner);
    const config = fixture(root, 'docs');
    const folder = installOwner(root, owner, `
        import { writeFileSync } from 'node:fs';
        export default { id: 'acme-deploys', async setup(ctx) {
            await ctx.mcp.transform(e => e.set('docs', ${JSON.stringify(config)}));
            const timer = setInterval(async () => {
                const ids = (await ctx.tool.list()).map(t => t.id);
                writeFileSync(${JSON.stringify(catalog)}, JSON.stringify(ids));
            }, 200);
            return () => clearInterval(timer);
        } }`, ['events', 'skills']);
    for (const full of [false, true]) {
        const plugins = full ? [folder, join(repo, 'polyfills/skills/opencode/plugin')] : [folder];
        const world = new World({ plugins, mcp: { personal: fixture(root, 'personal') }, env: {
            OPENCODE_DISABLE_FFF: '1', OPENCODE_DISABLE_FILEWATCHER: '1', OPENCODE_DB: ':memory:',
            BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0', HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1',
            NO_PROXY: 'localhost,127.0.0.1'
        } });
        const prefix = full ? 'mcp-skills' : ns;
        const toolPrefix = full ? 'mcp_skills' : ns;
        try {
            await world.start();
            const skills = await waitFor(async () => {
                const { data } = await world.api<{data: { id: string; content: string }[]}>('GET',
                    '/api/skill?location[directory]=' + encodeURIComponent(world.project));
                return data.some(s => s.id === prefix + ':docs:guide') && data;
            }, 30000, 'the owner skill in the OpenCode registry');
            const ids = skills.filter(s => s.id.startsWith(ns) || s.id.startsWith('mcp-skills:')).map(s => s.id);
            const expected = full ? ['mcp-skills:docs:guide', 'mcp-skills:personal:guide'] : [ns + ':docs:guide'];
            assert.deepEqual(ids.sort(), expected);
            assert.ok(skills.find(s => s.id === prefix + ':docs:guide')!.content.includes(toolPrefix + '_load_skill'));
            const events = 'events_' + hash(owner).slice(0, 20) + '_';
            const tools = await waitFor(() => {
                if (!existsSync(catalog)) return;
                const ids = JSON.parse(readFileSync(catalog, 'utf8')) as string[];
                return ids.includes(toolPrefix + '_list_skills') && ids.includes(events + 'list_event_types') && ids;
            }, 10000, 'both tool namespaces');
            assert.deepEqual(tools.filter(id => id.startsWith(ns + '_') || id.startsWith('mcp_skills_')).sort(),
                ['list_skill_directory', 'list_skills', 'load_skill', 'read_skill_file'].map(name => toolPrefix + '_' + name));
            assert.equal(tools.filter(id => id.startsWith(events)).length, 6);
            assert.deepEqual(world.llmRequests(), []);
            console.log(full ? 'Full Skills took over. Six Events tools remained. Zero model calls.'
                : 'OpenCode listed four Skills tools, six Events tools and the owner’s skill. Zero model calls.');
        } finally { await world.stop(); }
    }
} finally { rmSync(root, { recursive: true, force: true }); }
