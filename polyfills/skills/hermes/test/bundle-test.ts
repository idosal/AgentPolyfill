// Verify the shipped copy as well as the names passed through Hermes's global registry.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Bundle } from '../src/bundle.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
test('the installed kit, copy, helper and version marker match a fresh build', () => {
    execFileSync(process.execPath, ['build.mjs', '--check'], { cwd: root });
    const asset = (name: string) => readFileSync(new URL('../' + name, import.meta.url));
    const manifest = JSON.parse(asset('bundle-manifest.json').toString());
    const marker = JSON.parse(asset('bundle/version.json').toString());
    assert.deepEqual(marker, { name: 'mcp-skills-hermes', version: manifest.version });
    assert.deepEqual(asset('LICENSE'), readFileSync(new URL('../../../../LICENSE', import.meta.url)));
});

test('a declaring publisher keeps its skill identity through renaming and a change of leader', () => {
    const owner = 'a'.repeat(40);
    const member = (name: string) => ({ owner: name, prefix: 'sk_' + name + '_',
        table: { servers: { docs: { command: 'node' } }, skipped: {} } });
    const alone = new Bundle(owner, [member(owner)]);
    const combined = new Bundle('alpha', [member('alpha'), member(owner)]);
    const entry = { uri: 'skill://a/SKILL.md', frontmatter: {name: 'refunds', description: 'Policy'}, resources: [] };
    const a = alone.stub({ label: 'docs', entry });
    const b = combined.stub({ label: owner + '/docs', entry });
    assert.deepEqual(a, b);
    assert.match(a.name, /^[A-Za-z0-9_-]{1,64}$/);
    assert.ok(a.name.startsWith(member(owner).prefix));
    assert.notEqual(b.name, combined.stub({ label: 'alpha/docs', entry }).name);
    assert.notEqual(b.name, alone.stub({label: 'docs', entry: {...entry, uri: 'skill://b/SKILL.md'}}).name);
    assert.equal(alone.identity.listSkillDirectory.length, 64);
});
