// A local server for installer tests. Record the exact methods, including any
// accidental tool calls. Never bind a port or access the host's configuration.
import { appendFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const [mode, log] = process.argv.slice(2)
const prefix = 'io.modelcontextprotocol/'
const legacy = ['legacy', 'strict'].includes(mode)
const capabilities = { tools: mode === 'dynamic' ? { listChanged: true } : {} }
if (mode !== 'empty') capabilities.extensions = { [prefix + 'events']: {} }
if (mode === 'scoped') {
  const { FEED_KEY, FILE_KEY, PARENT_KEY } = process.env
  if (PARENT_KEY || Boolean(FEED_KEY) === Boolean(FILE_KEY)) throw Error('unscoped')
  if (FILE_KEY) capabilities.extensions = { [prefix + 'files']: {} }
}
if (mode === 'broken') capabilities.extensions[prefix + 'tasks'] = true
if (mode === 'strict') capabilities.extensions[prefix + 'skills'] = {}
if (mode === 'strict') capabilities.resources = {}
if (mode === 'skills-only' || mode === 'skills-tools') {
  capabilities.extensions = { [prefix + 'skills']: {} }
  capabilities.resources = {}
  if (mode === 'skills-only') delete capabilities.tools
}
if (mode === 'invalid') capabilities.extensions = { [prefix + 'skills']: {}, [prefix + 'files']: { revision: 'old' } }
if (mode === 'alarm') throw Error('sensitive-error-message')
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line)
  if (log) appendFileSync(log, method + '\n')
  if (id === undefined) continue
  if (mode === 'hang') continue
  if (mode === 'oversize') {
    process.stdout.write('x'.repeat(4 * 1024 * 1024 + 1))
    continue
  }
  const reply = { jsonrpc: '2.0', id }
  if (mode === 'strict' && method === 'server/discover') process.exit(1)
  if (legacy && method === 'server/discover') {
    reply.error = { code: -32601, message: 'Unknown method' }
  } else if (legacy && method === 'initialize') {
    reply.result = { protocolVersion: '2025-11-25', capabilities, serverInfo: { name: 'feed', version: '1' } }
  } else if (method === 'server/discover') {
    const meta = params._meta
    if (meta[prefix + 'protocolVersion'] !== '2026-07-28' || !meta[prefix + 'clientCapabilities'].extensions[prefix + 'events']) throw Error()
    reply.result = { supportedVersions: ['2026-07-28'], capabilities }
  } else if (method === 'tools/list') {
    if (mode === 'app-only') reply.result = { tools: [
      { name: 'refresh', _meta: { ui: { resourceUri: 'ui://example/report', visibility: ['app'] } } },
    ] }
    else if (mode === 'loop' || (legacy && !params.cursor)) reply.result = { tools: [], nextCursor: 'next' }
    else if (legacy && params.cursor === 'next') {
      reply.result = { tools: [{ name: 'view', inputSchema: { type: 'object' }, _meta: { 'ui/resourceUri': 'ui://example/report' } }] }
    } else reply.result = { tools: [] }
  } else throw Error(method)
  console.log(JSON.stringify(reply))
}
