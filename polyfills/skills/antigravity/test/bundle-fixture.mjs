// Exercise the launchers and hook groups that setup actually installs.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

export const adapter = fileURLToPath(new URL(import.meta.url.includes('/.build/') ? '../..' : '..', import.meta.url));
const repo = resolve(adapter, '../../..');
export const { client, hook, json, write } = await import(pathToFileURL(join(repo, 'polyfills/events/antigravity/test/bundle-fixture.mjs')).href);
export const tools = ['list_skills', 'load_skill', 'read_skill_file', 'list_skill_directory'];

export function install(root, owner, families, scenario, fixture = join(adapter, 'test/.build/fixture.mjs')) {
    write(join(root, 'plugin.json'), { name: owner, version: '1.0.0', description: 'Local skill publisher.' });
    copyFileSync(fixture, join(root, 'docs.mjs'));
    write(join(root, 'scenario.json'), scenario);
    writeFileSync(join(root, 'requests.jsonl'), '');
    write(join(root, 'mcp_config.json'), { mcpServers: { docs: {
        command: 'node', args: ['--no-warnings', '${PLUGIN_ROOT}/docs.mjs'],
        env: { FIXTURE_SCENARIO: '${PLUGIN_ROOT}/scenario.json', FIXTURE_LOG: '${PLUGIN_ROOT}/requests.jsonl' }
    } } });
    for (const family of families) execFileSync(process.execPath, [join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs'),
        '--from', repo, '--plugin', root, '--host', 'antigravity', family], { encoding: 'utf8' });
    return { name: owner, path: root, enabled: true, mcpServers: Object.keys(json(join(root, 'mcp_config.json')).mcpServers),
        entry: join(root, 'lib/skills/server.mjs') };
}

// Stand in for an attended agy parent while exercising the installed entry and its real hooks.
export function attended(env) {
    const file = join(env.HOME, 'terminal.cjs');
    writeFileSync(file, `
        const cp = require('node:child_process'), original = cp.execFileSync;
        cp.execFileSync = (file, args, options) => {
            if (file === '/bin/ps' && args[0] === '-ww' && args[2] === String(process.ppid)) {
                if (args.at(-1) === 'comm=') return '1 ttys01 agy';
                if (args.at(-1) === 'command=') return 'agy';
            }
            return original(file, args, options);
        };
        require('node:module').syncBuiltinESMExports();
    `);
    return { ...env, NODE_OPTIONS: '--require=' + JSON.stringify(file) };
}

export function lifecycle(row, env, event, conversationId) {
    const group = json(join(row.path, 'hooks.json'))[row.name + '-skills'];
    // exec keeps the hook a direct child of this process, as the servers are, whichever shell /bin/sh is.
    const result = spawnSync('exec ' + group[event][0].command, { shell: true, cwd: row.path, env, encoding: 'utf8',
        input: JSON.stringify({ conversationId, workspacePaths: [row.path],
            transcriptPath: join(env.HOME, '.gemini/antigravity-cli/brain', conversationId, 'transcript.jsonl') }), timeout: 15000 });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
}

export const gate = (row, env, conversationId, name, args) => hook(row.path, env, 'PreToolUse', {
    conversationId, workspacePaths: [row.path], toolCall: { name: 'mcp_' + row.name + '_sk_' + name, args },
    transcriptPath: join(env.HOME, '.gemini/antigravity-cli/brain', conversationId, 'transcript.jsonl')
});
