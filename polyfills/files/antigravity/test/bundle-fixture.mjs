// Install the copy through the publisher's setup command and run its registered hook and MCP commands.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { client, json, write } from '../../../events/antigravity/test/bundle-fixture.mjs';
export { client, json, write };

export const adapter = fileURLToPath(new URL('..', import.meta.url));
const repo = resolve(adapter, '../../..');
export const names = ['list_file_servers', 'describe_file_tool', 'call_file_tool'];
export function install(root, name, { files = true, events = false } = {}) {
    mkdirSync(root, { recursive: true });
    write(join(root, 'plugin.json'), { name, description: 'Local order exports.', version: '1.0.0' });
    copyFileSync(join(adapter, '../codex/test/fixture-files-server.mjs'), join(root, 'orders.mjs'));
    write(join(root, 'mcp_config.json'), { mcpServers: { orders: { command: 'node', args: ['${PLUGIN_ROOT}/orders.mjs'] } } });
    for (const family of [...(events ? ['events'] : []), ...(files ? ['files'] : [])]) {
        execFileSync(process.execPath, [join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs'),
            '--from', repo, '--plugin', root, '--host', 'antigravity', family]);
    }
    return { name, path: root, enabled: true, mcpServers: Object.keys(json(join(root, 'mcp_config.json')).mcpServers) };
}

export function hook(row, env, event, input) {
    const rules = json(join(row.path, 'hooks.json'))[row.name + '-files'][event];
    const rule = rules.find(rule => !rule.matcher || new RegExp('^(?:' + rule.matcher + ')$').test(input.toolCall?.name));
    assert.ok(rule, event);
    const command = rule.hooks?.[0]?.command ?? rule.command;
    // exec keeps the hook a direct child of this process, as the servers are, whichever shell /bin/sh is.
    return JSON.parse(execFileSync('/bin/sh', ['-c', 'exec ' + command], { cwd: row.path, env, timeout: 15000,
        input: JSON.stringify({ ...input, hookEventName: event }), encoding: 'utf8' }));
}

export function gate(row, env, id, name, args) {
    return hook(row, env, 'PreToolUse', { conversationId: id,
        transcriptPath: join(env.HOME, '.gemini/antigravity-cli/brain', id, 'transcript.jsonl'),
        toolCall: { name: 'mcp_' + row.name + '_fi_' + name, args } });
}

export async function call(channel, row, env, id, name, args = {}) {
    const card = gate(row, env, id, name, args);
    assert.equal(card.decision, name === 'call_file_tool' ? 'force_ask' : 'allow', card.reason);
    assert.ok(card.overwrite?.agentpolyfill_ticket);
    const result = await channel.request('tools/call', { name, arguments: { ...args, ...card.overwrite } });
    assert.notEqual(result.isError, true, result.content[0].text);
    return result.content.map(block => block.text).join('\n');
}
