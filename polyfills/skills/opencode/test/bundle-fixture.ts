import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repo = fileURLToPath(new URL('../../../../', import.meta.url));
export const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export const namespace = (owner: string) => 'skills_' + hash(owner).slice(0, 20);
export const uri = 'skill://guide/SKILL.md';

export function fixture(root: string, name: string) {
    const scenario = join(root, name + '.json');
    const body = '---\nname: guide\ndescription: A guide.\n---\n\nInstructions from ' + name + '.\n';
    const resource = { uri, size: Buffer.byteLength(body), digest: 'sha256:' + hash(body) };
    writeFileSync(scenario, JSON.stringify({
        listed: [{ uri, frontmatter: { name: 'guide', description: 'A guide.' }, resources: [resource] }],
        files: { [uri]: { text: body } }
    }));
    return {
        type: 'local' as const,
        command: [process.execPath, '--no-warnings', join(repo, 'polyfills/skills/core/test-fixtures/fixture-skills-server.ts')],
        environment: { FIXTURE_SCENARIO: scenario, FIXTURE_LOG: join(root, name + '.jsonl') }
    };
}

export function installOwner(root: string, owner: string, source: string, families = ['skills']) {
    const folder = join(root, owner);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'package.json'), JSON.stringify({ name: owner, version: '1.0.0', main: './own.mjs' }));
    writeFileSync(join(folder, 'own.mjs'), source);
    for (const family of families) {
        execFileSync(process.execPath, [join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs'),
            '--from', repo, '--plugin', folder, '--host', 'opencode', family], { stdio: 'pipe' });
    }
    return folder;
}
