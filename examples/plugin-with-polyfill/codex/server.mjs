// The clock tool works on its own. An MCP Events client can also poll for
// minute.started. The clock keeps the latest occurrence for a polling client.
import { createInterface } from 'node:readline'

const tool = { name: 'current_minute', description: 'Read the current minute in UTC.',
  inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } }
const event = { name: 'minute.started', description: 'A new minute has started.', delivery: ['poll'],
  inputSchema: { type: 'object', properties: {} }, payloadSchema: { type: 'object', properties: {} } }
const serverInfo = { name: 'example-clock', version: '0.1.0' }
const capabilities = { tools: {}, extensions: { 'io.modelcontextprotocol/events': { listChanged: false } } }
const revision = '2026-07-28'
const complete = { resultType: 'complete', _meta: { 'io.modelcontextprotocol/serverInfo': serverInfo } }
const catalog = { ...complete, ttlMs: 0, cacheScope: 'private' }

function handle({ method, params = {} }) {
  const modern = params._meta?.['io.modelcontextprotocol/protocolVersion'] === revision
  const minute = Math.floor(Date.now() / 60_000)
  const timestamp = new Date(minute * 60_000).toISOString()
  switch (method) {
    case 'initialize':
      return { result: { protocolVersion: params.protocolVersion === '2025-06-18' ? '2025-06-18' : '2025-11-25', capabilities, serverInfo } }
    case 'server/discover':
      return { result: { ...catalog, supportedVersions: [revision], capabilities } }
    case 'ping': return { result: modern ? complete : {} }
    case 'tools/list': return { result: { ...(modern && catalog), tools: [tool] } }
    case 'tools/call':
      if (params.name !== tool.name) break
      return { result: { ...(modern && complete), content: [{ type: 'text', text: 'The current minute is ' + timestamp.slice(11, 16) + ' UTC.' }] } }
    case 'events/list': return { result: { ...catalog, events: [event] } }
    case 'events/poll': {
      if (params.name !== event.name || (params.cursor != null && !/^\d+$/.test(params.cursor))) break
      const last = params.cursor == null ? minute : Number(params.cursor)
      const expired = params.maxAgeMs != null && Date.now() - minute * 60_000 > params.maxAgeMs
      const events = last < minute && !expired ? [{ eventId: String(minute), name: event.name, timestamp, data: {} }] : []
      return { result: { ...complete, events, cursor: String(minute), truncated: last < minute - 1 || (expired && last < minute),
        hasMore: false, nextPollMs: (minute + 1) * 60_000 - Date.now() } }
    }
    default: return { error: { code: -32601, message: 'Method not found' } }
  }
  return { error: { code: -32602, message: 'Unknown name or invalid parameters' } }
}

for await (const raw of createInterface({ input: process.stdin })) {
  let request
  try { request = JSON.parse(raw) } catch { continue }
  if (request?.id != null && typeof request.method === 'string')
    console.log(JSON.stringify({ jsonrpc: '2.0', id: request.id, ...handle(request) }))
}
