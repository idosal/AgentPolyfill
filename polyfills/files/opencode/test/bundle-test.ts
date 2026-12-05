import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (...path: string[]) => readFileSync(join(root, ...path), 'utf8');

test('the plugin folder is what the sources build to, at the version they say', () => {
    const { version, description } = JSON.parse(read('package.json')) as { version: string; description: string };
    assert.equal((JSON.parse(read('plugin', 'package.json')) as { version: string }).version, version);
    assert.ok(read('src', 'plugin.ts').includes(`const VERSION = '${version}';`));
    assert.match(description, /experimental/);
    execFileSync(process.execPath, [join(root, 'build.mjs'), '--check'], { cwd: root, stdio: 'pipe' });
});
