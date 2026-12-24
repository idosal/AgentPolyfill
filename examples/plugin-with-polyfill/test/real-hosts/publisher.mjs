// One portable stdio publisher. Inventory and discovery can read metadata,
// but must never execute harvest or read the skill or view.
import { createHash } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const prefix = 'io.modelcontextprotocol/';
const serverInfo = { name: 'orchard', version: '1.0.0' };
const capabilities = { resources: {}, tools: {}, extensions: {
    [prefix + 'events']: {}, [prefix + 'files']: {}, [prefix + 'skills']: {}, [prefix + 'tasks']: {} } };
const uri = 'skill://planting/SKILL.md';
const text = '---\nname: planting\ndescription: Plant an orchard.\n---\n\nPlant in the spring.\n';
const skill = { uri, frontmatter: { name: 'planting', description: 'Plant an orchard.' },
    resources: [{ uri, size: Buffer.byteLength(text), digest: 'sha256:' + createHash('sha256').update(text).digest('hex') }] };
const schema = { type: 'object', properties: {} };
const tools = [
    { name: 'harvest', description: 'Report the harvest.', inputSchema: schema },
    { name: 'preview', description: 'Show the orchard.', inputSchema: schema, _meta: { ui: { resourceUri: 'ui://orchard/view' } } },
    { name: 'refresh_view', inputSchema: schema, _meta: { ui: { visibility: ['app'], resourceUri: 'ui://orchard/view' } } },
];
const event = { name: 'harvest.ready', description: 'The crop is ready.', delivery: ['poll'], inputSchema: schema, payloadSchema: schema };
const app = { uri: 'ui://orchard/view', mimeType: 'text/html;profile=mcp-app', text: '<p>Orchard harvest</p>' };
for await (const line of createInterface({ input: process.stdin })) {
    const { id, method, params } = JSON.parse(line);
    const ui = params?.capabilities?.extensions?.[prefix + 'ui'];
    appendFileSync(process.env.FIXTURE_LOG, JSON.stringify({ method, name: params?.name, ui }) + '\n');
    if (id === undefined) continue;
    const reply = { id, jsonrpc: '2.0' };
    const complete = result => ({ resultType: 'complete', _meta: { [prefix + 'serverInfo']: serverInfo }, ...result });
    const catalog = result => complete({ ttlMs: 0, cacheScope: 'private', ...result });
    switch (method) {
        case 'initialize': reply.result = { protocolVersion: '2025-11-25', serverInfo, capabilities }; break;
        case 'ping': reply.result = {}; break;
        case 'server/discover': reply.result = catalog({ supportedVersions: ['2026-07-28'], capabilities }); break;
        case 'tools/list': reply.result = catalog({ tools }); break;
        case 'resources/list': reply.result = catalog({ resources: [] }); break;
        case 'resources/templates/list': reply.result = catalog({ resourceTemplates: [] }); break;
        case 'resources/read':
            if (params.uri === uri || params.uri === app.uri) reply.result = catalog({ contents: [params.uri === uri ? { uri, text } : app] });
            else reply.error = { code: -32002, message: 'Unknown resource' };
            break;
        case 'skills/list': reply.result = catalog({ skills: [skill] }); break;
        case 'skills/get': reply.result = complete({ skill }); break;
        case 'events/list': reply.result = catalog({ events: [event] }); break;
        case 'tools/call': reply.error = { code: -32602, message: 'Inventory must not call a tool' }; break;
        default: reply.error = { code: -32601, message: 'Method not found' };
    }
    console.log(JSON.stringify(reply));
}
