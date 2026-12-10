// Build fixture plugins with the same manifest installer that plugin authors use.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { client, json, write } from '../../../events/antigravity/test/bundle-fixture.mjs'
export { client, json, write }

export const adapter = fileURLToPath(new URL(import.meta.url.includes('/.build/') ? '../..' : '..', import.meta.url))
export const repo = resolve(adapter, '../../..')
export function setup(root, ...options) {
  return execFileSync(process.execPath, [join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs'),
    '--from', repo, '--plugin', root, '--host', 'antigravity', ...options], { encoding: 'utf8' })
}
export function owner(root, name) {
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, 'plugin.json'), JSON.stringify({ name, version: '1.0.0', description: 'Local documentation.' }))
}
export const shellWord = word => "'" + word.replaceAll("'", "'\\''") + "'"

export const lookup = 'cards_discover_mcp_servers'
export function runHook(row, env, event, input) {
  const group = json(join(row.path, 'hooks.json'))[row.name + '-cards']
  const rule = group[event].find(rule => !rule.matcher || new RegExp('^(?:' + rule.matcher + ')$').test(input.toolCall?.name))
  assert.ok(rule, event)
  const command = rule.hooks?.[0]?.command ?? rule.command
  // exec keeps the hook a direct child of this process, as the servers are, whichever shell /bin/sh is.
  return JSON.parse(execFileSync('/bin/sh', ['-c', 'exec ' + command], { env, cwd: row.path, timeout: 15000,
    input: JSON.stringify({ ...input, hookEventName: event }), encoding: 'utf8' }))
}

export async function cardsClient(row, env, surface = 'cli') {
  const server = await client(row, env, 'sc', surface)
  const id = randomUUID()
  const product = surface === 'app' ? 'antigravity' : 'antigravity-' + surface
  const conversation = { conversationId: id, workspacePaths: [row.path],
    transcriptPath: join(env.HOME, '.gemini', product, 'brain', id, 'transcript.jsonl') }
  const hook = (event, input = {}) => runHook(row, env, event, { ...conversation, ...input })
  const gate = (name, args = {}, input = {}) => hook('PreToolUse', { ...input,
    toolCall: { name: 'mcp_' + row.name + '_sc_' + name, args } })
  const send = (name, args) => server.request('tools/call', { name, arguments: args })
  return { ...server, hook, gate, send, async lookup(domain, input = {}) {
    const args = { domain }
    const result = gate(lookup, args, input)
    assert.equal(result.decision, 'allow', result.reason)
    return send(lookup, { ...args, ...result.overwrite })
  } }
}
