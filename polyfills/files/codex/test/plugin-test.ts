// The installed plugin folder: the committed bundle is what the sources build to, the manifests agree, and
// every setting the helper reads is one Codex passes it (.mcp.json `env_vars`).

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { VERSION } from '../src/version.ts';
import { ORDERS, serveFiles } from './fixture-files-server.mjs';
import { FakeCodex, httpServer, installedCopy, ROOT, temp } from './harness.ts';

const read = (...path: string[]) => readFileSync(join(ROOT, ...path), 'utf8');

test('plugin/dist is what the sources build to', () => {
    const out = temp();
    execFileSync(process.execPath, [join(ROOT, 'build.mjs'), out], { cwd: ROOT, stdio: 'ignore' });
    assert.deepEqual(readdirSync(join(ROOT, 'plugin', 'dist')).sort(), ['helper.js', 'package.json']);
    for (const f of ['helper.js', 'package.json']) assert.ok(readFileSync(join(out, f), 'utf8') === read('plugin', 'dist', f), 'run npm run build');
});

test('an installed copy, on its own, saves a file', async () => {
    const f = await serveFiles();
    const c = new FakeCodex(httpServer(f.url), {}, installedCopy());
    try {
        await c.initialize();
        assert.equal(readFileSync((await c.fetch('export_orders')).saved[0]!, 'utf8'), ORDERS);
    } finally {
        await c.close();
        f.close();
    }
});

test('the manifests agree on the version, and say the plugin is experimental', () => {
    const plugin = JSON.parse(read('plugin', '.codex-plugin', 'plugin.json')) as { version: string; name: string; description: string };
    assert.equal(plugin.version, VERSION);
    assert.equal((JSON.parse(read('package.json')) as { version: string }).version, VERSION);
    assert.equal(plugin.name, 'mcp-files');
    assert.match(plugin.description, /^Experimental\./);
});

test('every MCP_FILES_ setting the helper reads is passed through by .mcp.json, and no other', () => {
    const server = (JSON.parse(read('plugin', '.mcp.json')) as { mcpServers: Record<string, { env_vars: string[]; args: string[] }> }).mcpServers['mcp-files']!;
    assert.deepEqual(server.args, ['./dist/helper.js']);
    const used = new Set(['CODEX_HOME']);
    for (const f of [...readdirSync(join(ROOT, 'src')).map((f) => join('src', f)), join('..', 'core', 'src', 'settings.ts')]) for (const m of read(f).matchAll(/env\.(MCP_FILES_[A-Z_]+)/g)) used.add(m[1]!);
    assert.deepEqual([...used].sort(), [...server.env_vars].sort());
});
