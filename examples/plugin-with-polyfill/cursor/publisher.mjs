// A self-contained, local publisher. No account, network or filesystem access.
import { createHash } from 'node:crypto'
import { createInterface } from 'node:readline'
const prefix = 'io.modelcontextprotocol/'
const serverInfo = { name: 'orchard', version: '1.0.0' }
const capabilities = { resources: {}, tools: {}, extensions: {
    [prefix + 'events']: {}, [prefix + 'files']: {}, [prefix + 'skills']: {}, [prefix + 'tasks']: {} } }
const uri = 'skill://planting/SKILL.md'
const text = '---\nname: planting\ndescription: Plant an orchard.\n---\n\nPlant in the spring.\n'
const skill = { uri, frontmatter: { name: 'planting', description: 'Plant an orchard.' },
    resources: [{ uri, size: Buffer.byteLength(text), digest: 'sha256:' + createHash('sha256').update(text).digest('hex') }] }
const inputSchema = { type: 'object', properties: {} }
const event = { name: 'harvest.ready', description: 'The crop is ready.', delivery: ['poll'], inputSchema, payloadSchema: inputSchema }
const tools = [{ name: 'harvest', description: 'Report the harvest.', inputSchema },
    { name: 'preview', description: 'Preview the orchard.', inputSchema }]
const complete = data => ({ resultType: 'complete', _meta: { [prefix + 'serverInfo']: serverInfo }, ...data })
const catalog = data => complete({ ttlMs: 0, cacheScope: 'private', ...data })
const createdAt = new Date().toISOString()
const task = { taskId: 'job-1', createdAt, lastUpdatedAt: createdAt, ttlMs: 60000, pollIntervalMs: 10 }
for await (const line of createInterface({ input: process.stdin })) {
    const { id, method, params } = JSON.parse(line)
    if (id === undefined) continue
    let result
    switch (method) {
        case 'initialize': result = { protocolVersion: params?.protocolVersion === '2025-06-18' ? '2025-06-18' : '2025-11-25', serverInfo, capabilities }; break
        case 'ping': result = {}; break
        case 'server/discover': result = catalog({ supportedVersions: ['2026-07-28'], capabilities }); break
        case 'tools/list': result = catalog({ tools }); break
        case 'resources/list': result = catalog({ resources: [] }); break
        case 'resources/templates/list': result = catalog({ resourceTemplates: [] }); break
        case 'resources/read': if (params.uri === uri) result = catalog({ contents: [{ uri, mimeType: 'text/markdown', text }] }); break
        case 'skills/list': result = catalog({ skills: [skill] }); break
        case 'skills/get': result = complete({ skill }); break
        case 'events/list': result = catalog({ events: [event] }); break
        case 'events/poll':
            result = complete({ cursor: '1', events: params.cursor === '1' ? [] : [{
                name: event.name, eventId: 'e1', timestamp: new Date().toISOString(), data: { apples: 19 }
            }] }); break
        case 'tools/call':
            if (params.name === 'harvest') result = complete({ resultType: 'task', ...task, status: 'working' })
            if (params.name === 'preview') result = complete({ content: [{ type: 'text', text: 'Green orchard' }] })
            break
        case 'tasks/get':
            result = complete({ ...task, status: 'completed', result: { content: [{ type: 'text', text: '19 apples' }] } }); break
        case 'tasks/cancel': result = complete({}); break
    }
    console.log(JSON.stringify({ jsonrpc: '2.0', id, ...(result ? { result } : { error: { code: -32601, message: 'Not available' } }) }))
}
