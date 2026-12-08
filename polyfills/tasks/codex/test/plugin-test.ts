// The installed plugin folder: the committed bundle is what the sources build to, the manifests agree,
// and every setting the helper reads is one Codex passes it (.mcp.json `env_vars`).

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ROOT, temp } from './harness.ts';
import { VERSION } from '../src/version.ts';

test('plugin/dist is what the sources build to', () => {
    const out = temp();
    execFileSync(process.execPath, [join(ROOT, 'build.mjs'), out], { cwd: ROOT, stdio: 'ignore' });
    assert.deepEqual(readdirSync(join(ROOT, 'plugin', 'dist')).sort(), ['helper.js', 'package.json']);
    for (const f of ['helper.js', 'package.json']) assert.equal(readFileSync(join(out, f), 'utf8'), readFileSync(join(ROOT, 'plugin', 'dist', f), 'utf8'), 'run npm run build');
});

test('a copy of the plugin folder on its own starts, also where Node does not detect ES modules', () => {
    // Codex installs plugin/ and nothing above it. Node before 20.19 takes a .js file for CommonJS unless a
    // package.json says otherwise, so this Node isn't let work it out either.
    const home = temp();
    const installed = join(home, 'mcp-tasks');
    cpSync(join(ROOT, 'plugin'), installed, { recursive: true });
    const initialize = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'codex-mcp-client', version: '0.172.0' } } };
    const out = execFileSync(process.execPath, ['--no-experimental-detect-module', './dist/helper.js'], { cwd: installed, input: `${JSON.stringify(initialize)}\n`, encoding: 'utf8', timeout: 20000, env: { PATH: process.env.PATH, HOME: home, CODEX_HOME: home } });
    assert.match(out, /"protocolVersion":"2025-06-18"/);
});

test('the manifests agree on the version and the server', () => {
    const plugin = JSON.parse(readFileSync(join(ROOT, 'plugin', '.codex-plugin', 'plugin.json'), 'utf8')) as { version: string; name: string };
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string };
    assert.equal(plugin.version, VERSION);
    assert.equal(pkg.version, VERSION);
    assert.equal(plugin.name, 'mcp-tasks');
});

test('every MCP_TASKS_ setting the helper reads is passed through by .mcp.json', () => {
    const mcp = JSON.parse(readFileSync(join(ROOT, 'plugin', '.mcp.json'), 'utf8')) as { mcpServers: { 'mcp-tasks': { env_vars: string[]; args: string[] } } };
    const server = mcp.mcpServers['mcp-tasks'];
    assert.deepEqual(server.args, ['./dist/helper.js']);
    const read = new Set<string>();
    for (const f of readdirSync(join(ROOT, 'src'))) for (const m of readFileSync(join(ROOT, 'src', f), 'utf8').matchAll(/\b(MCP_TASKS_[A-Z_]+)\b/g)) read.add(m[1]!);
    for (const v of read) assert.ok(server.env_vars.includes(v), `${v} is read but not in env_vars`);
    assert.ok(server.env_vars.includes('CODEX_HOME'));
});

test('Codex keeps its own approval and delegates only the two tools with their own required human form', () => {
    const full = JSON.parse(readFileSync(join(ROOT, 'plugin/.mcp.json'), 'utf8')).mcpServers['mcp-tasks'];
    const copy = JSON.parse(readFileSync(join(ROOT, 'bundle-manifest.json'), 'utf8')).entry.codexServers['{owner}-tasks'];
    for (const entry of [full, copy]) {
        // Codex's default mode asks before writes only; a blanket mode would add questions before reads.
        assert.equal(entry.default_tools_approval_mode, undefined);
        assert.deepEqual(entry.tools, {
            start_task: { approval_mode: 'approve' },
            provide_task_input: { approval_mode: 'approve' }
        });
    }
});
