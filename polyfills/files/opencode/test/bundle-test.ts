import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (...path: string[]) => readFileSync(join(root, ...path), 'utf8');

test('the adapter and plugin versions agree', () => {
    const { version, description } = JSON.parse(read('package.json')) as { version: string; description: string };
    assert.equal((JSON.parse(read('plugin', 'package.json')) as { version: string }).version, version);
    assert.ok(read('src', 'plugin.ts').includes(`const VERSION = '${version}';`));
    assert.match(description, /experimental/);
});
