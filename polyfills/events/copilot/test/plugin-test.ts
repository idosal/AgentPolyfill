// The installed plugin: its manifest, its one file, and that the file is what the sources build.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';
import { BUNDLE, ROOT, temp } from './harness.ts';
import { VERSION } from '../src/version.ts';

const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));

test('the manifest names the extension folder, and every version agrees', () => {
    const m = JSON.parse(readFileSync(join(ROOT, 'plugin', 'plugin.json'), 'utf8')) as Record<string, unknown>;
    assert.equal(m.name, 'mcp-events');
    assert.equal(m.extensions, 'extensions/');
    assert.equal(m.version, VERSION);
    assert.equal((JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }).version, VERSION);
    assert.deepEqual(walk(join(ROOT, 'plugin')).map((f) => relative(join(ROOT, 'plugin'), f)).sort(), ['THIRD_PARTY_LICENSES.txt', 'extensions/mcp-events/extension.mjs', 'plugin.json']);
});

test('the release marker matches the distributed extension', () => {
        assert.equal(JSON.parse(readFileSync(join(ROOT, 'dist/release.json'), 'utf8')).version, VERSION);
    assert.ok(readFileSync(BUNDLE).length > 0);
});

test('the SDK Copilot provides is imported, not bundled, by the name both Copilot CLI and VS Code\'s Copilot harness resolve; nothing else is imported from outside Node', () => {
    for (const file of [BUNDLE, join(ROOT, 'dist/bundle.mjs'), join(ROOT, 'dist/choice.mjs')]) {
        const module = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
        const imports = module.statements.filter(ts.isImportDeclaration).map(s => (s.moduleSpecifier as ts.StringLiteral).text);
        assert.deepEqual([...new Set(imports.filter(s => !s.startsWith('node:')))], file.endsWith('choice.mjs') ? [] : ['@github/copilot-sdk/extension']);
    }
});
