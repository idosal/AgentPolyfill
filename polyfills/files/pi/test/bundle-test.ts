import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (...path: string[]) => readFileSync(join(root, ...path), 'utf8');

test('the bundled Pi package is what the sources build to, at the version they say', () => {
    const { version, description } = JSON.parse(read('package.json')) as { version: string; description: string };
    assert.equal((JSON.parse(read('extension', 'package.json')) as { version: string }).version, version);
    assert.ok(read('src', 'index.ts').includes(`const VERSION = '${version}';`));
    assert.match(description, /experimental/);
    const out = mkdtempSync(join(tmpdir(), 'pi-files-bundle-'));
    try {
        execFileSync(process.execPath, [join(root, 'build.mjs'), out], { cwd: root, stdio: 'ignore' });
        assert.ok(readFileSync(join(out, 'index.js'), 'utf8') === read('extension', 'dist', 'index.js'), 'run npm run build');
    } finally {
        rmSync(out, { recursive: true, force: true });
    }
});
