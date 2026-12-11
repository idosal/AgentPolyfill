// Exercise the installed ARD server and the owner's registered hook commands.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { client, json, owner, setup, shellWord, write } from '../../../server-cards/antigravity/test/bundle-fixture.mjs'

export { client, json, owner, setup, shellWord, write }
export const discover = 'ard_copy_discover'
export const search = 'ard_copy_search'

export function choice(row, env, answer) {
  return execFileSync(process.execPath, [join(row.path, 'lib/ard/server.mjs'), '--choice', answer], { env, encoding: 'utf8' })
}

export function hooks(row, env, surface = 'app') {
  const id = randomUUID()
  const product = surface === 'app' ? 'antigravity' : 'antigravity-' + surface
  const context = { conversationId: id, workspacePaths: [row.path],
    transcriptPath: join(env.HOME, '.gemini', product, 'brain', id, 'transcript.jsonl') }
  function hook(event, input = {}) {
    const group = json(join(row.path, 'hooks.json'))[row.name + '-ard']
    const rule = group[event].find(rule => !rule.matcher || new RegExp('^(?:' + rule.matcher + ')$').test(input.toolCall?.name))
    assert.ok(rule, event)
    const command = rule.hooks?.[0]?.command ?? rule.command
    // exec keeps the hook a direct child of this process, as the servers are, whichever shell /bin/sh is.
    return JSON.parse(execFileSync('/bin/sh', ['-c', 'exec ' + command], { cwd: row.path, env, timeout: 15000,
      input: JSON.stringify({ ...context, ...input, hookEventName: event }), encoding: 'utf8' }))
  }
  return { hook, gate: (name, args = {}) => hook('PreToolUse', { toolCall: { name: 'mcp_' + row.name + '_ar_' + name, args } }) }
}

export async function ardClient(row, env, surface = 'app') {
  const server = await client(row, env, 'ar', surface)
  const { hook, gate } = hooks(row, env, surface)
  const send = (name, args) => server.request('tools/call', { name, arguments: args })
  return { ...server, hook, gate, send,
    async lookup(domain) {
      const args = { domain }
      return send(discover, { ...args, ...gate(discover, args).overwrite })
    },
  }
}
