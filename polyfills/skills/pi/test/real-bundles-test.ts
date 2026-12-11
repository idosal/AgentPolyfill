// Pi loads both copies from an installed package. RPC commands inspect its live
// catalog and native skill list without sending a turn to a model.
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Fixture, scenarioOf, skill } from './harness.ts';
import { Pi, temp, waitFor } from './pi-rpc.ts';

test('real Pi lists the installed Skills and Events tools and discovers the owner’s skill path', { timeout: 45_000 }, async t => {
    const root = temp('pi-skills-package-');
    const dir = join(root, 'alpha'), agent = join(root, 'agent'), report = join(root, 'tools.json');
    t.after(() => rmSync(root, { recursive: true, force: true }));
    mkdirSync(dir);
    mkdirSync(agent);
    const docs = new Fixture(scenarioOf([skill('field-guide')]));
    t.after(() => rmSync(docs.dir, { recursive: true, force: true }));
    const pkg = { name: 'alpha', version: '1.0.0', type: 'module', pi: { extensions: ['./register.js'] } };
    for (const family of ['events', 'skills']) {
        const adapter = fileURLToPath(new URL(`../../../${family}/pi/`, import.meta.url));
        const manifest = JSON.parse(readFileSync(join(adapter, 'bundle-manifest.json'), 'utf8'));
        for (const file of manifest.files) {
            const to = join(dir, manifest.folder, file.to);
            mkdirSync(dirname(to), { recursive: true });
            copyFileSync(join(adapter, file.from), to);
        }
        for (const op of manifest.entry.json) {
            assert.equal(op.file, 'package.json');
            assert.deepEqual(op.path, ['pi', 'extensions']);
            pkg.pi.extensions.push(op.append.replace('{folder}', manifest.folder));
        }
    }
    writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg));
    writeFileSync(join(dir, 'register.js'), `import { writeFileSync } from 'node:fs';
        export default pi => {
            pi.registerMcpServer('docs', ${JSON.stringify(docs.config)});
            pi.registerCommand('inspect-bundles', { handler() {
                writeFileSync(${JSON.stringify(report)}, JSON.stringify(pi.getAllTools().filter(t => t.exposure !== 'hidden')));
            } });
        }`);
    writeFileSync(join(agent, 'settings.json'), JSON.stringify({ packages: [dir] }));
    const pi = new Pi({ piBin: process.env.PI_TEST_CLI, agentDir: agent, cwd: root, extensions: [],
        env: { HOME: join(root, 'home'), MCP_SKILLS_DISABLED: '0', MCP_SKILLS_OFF: '0', MCP_EVENTS_OFF: '0',
            MCP_EVENTS_STATE: join(agent, 'mcp-events') } });
    try {
        await pi.ready();
        pi.send({ type: 'prompt', id: 'inspect', message: '/inspect-bundles' });
        await waitFor(() => existsSync(report), 10_000, 'the inventory command');
        const tools = JSON.parse(readFileSync(report, 'utf8')) as { name: string; sourceInfo: { path: string } }[];
        const from = (family: string) => tools.filter(t => t.sourceInfo.path === join(dir, 'vendor', family, 'bundled.js')).map(t => t.name).sort();
        assert.deepEqual(from('skills'), ['skills_alpha_list_skill_directory', 'skills_alpha_list_skills', 'skills_alpha_load_skill', 'skills_alpha_read_skill_file']);
        assert.equal(from('events').length, 6);
        assert.ok(from('events').every(name => name.startsWith('events_alpha_')));
        pi.send({ type: 'get_commands', id: 'commands' });
        const response = await waitFor(() => pi.records.find(r => r.id === 'commands'));
        const { commands } = response.data as { commands: { name: string; source: string; sourceInfo: { path: string } }[] };
        const found = commands.filter(c => c.source === 'skill');
        assert.deepEqual(found.map(c => c.name), ['skill:skills-alpha-docs-field-guide']);
        const stub = readFileSync(found[0]!.sourceInfo.path, 'utf8');
        assert.match(stub, /skills_alpha_load_skill/);
        assert.match(stub, /skills_alpha_read_skill_file/);
        assert.deepEqual(docs.requests('resources/read'), []);
        assert.deepEqual(pi.ui, []);
        assert.equal(existsSync(pi.brainLog), false);
    } finally {
        await pi.stop();
        rmSync(dirname(pi.brainLog), { recursive: true, force: true });
    }
});
