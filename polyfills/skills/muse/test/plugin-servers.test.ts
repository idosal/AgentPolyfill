import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { pluginProfile } from '../../../events/muse/test/plugin-fixture.ts';
import { scenarioOf, skill } from '../../core/test-fixtures/harness.ts';

test('native catalog refresh follows the approved plugin and reads metadata only', t => {
    const p = pluginProfile('mcp-skill-reference');
    t.after(p.close);
    if (!p.available) return t.skip('Muse Code is unavailable');
    const fixture = readFileSync(new URL('../../core/test-fixtures/fixture-skills-server.ts', import.meta.url), 'utf8');
    p.install('garden', [{ id: 'catalog', command: ['node', 'mcp/catalog.mjs'] }], {
        'mcp/catalog.mjs': "process.env.FIXTURE_SCENARIO = process.env.MUSE_PLUGIN_ROOT + '/scenario.json';\n" +
            "process.env.FIXTURE_LOG = process.env.TMPDIR + '/wire.log'; await import('./fixture.ts');",
        'mcp/fixture.ts': fixture, 'scenario.json': JSON.stringify(scenarioOf([skill('planting')]))
    });
    p.install('mcp-skill-reference', [{ id: 'skills', transport: 'http', url: 'https://unused.example/mcp' }]);
    p.command('plugins', 'approve', 'mcp-skill-reference');
    p.command('plugins', 'approve', 'garden');
    const name = 'plugin:garden:catalog';
    const refresh = () => {
        execFileSync(process.execPath, [fileURLToPath(new URL('../plugin/dist/server.mjs', import.meta.url)), '--session-native-list'],
            { cwd: p.home, env: p.pluginEnv });
        return JSON.parse(readFileSync(join(p.own, 'guide-routes.json'), 'utf8')).map((r: {source: string}) => r.source);
    };
    assert.deepEqual(refresh(), [name]);
    const [route] = JSON.parse(readFileSync(join(p.own, 'guide-routes.json'), 'utf8'));
    assert.doesNotMatch(route.folder, /:/);
    const catalog = JSON.parse(execFileSync('muse', ['skills', 'list', '--json'], { cwd: p.home, env: p.env, encoding: 'utf8' }));
    assert.ok(catalog.skills.some((entry: { name: string }) => entry.name === route.name));
    writeFileSync(join(p.own, 'muse-servers.json'), JSON.stringify([name]));
    assert.deepEqual(refresh(), [name]);
    assert.doesNotMatch(readFileSync(join(p.home, 'wire.log'), 'utf8'), /resources\/read/);
    p.command('plugins', 'disable', 'garden');
    assert.deepEqual(refresh(), []);
});
