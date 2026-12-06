import { defineFamily } from './kit/policy.js'

export const events = defineFamily({
  id: 'events', key: 'events', label: 'Events', full: 'mcp-events',
  off: 'MCP_EVENTS_OFF', marker: 'mcp-events-claude-code', askDefault: false,
  names: { store: 'mcp-events/bundle', claims: 'plugins/events-claims', data: 'mcp-events' },
})

export const layout = {
  entry: 'bundled.ts',
  requiredFiles: ['dist/helper.js'],
  workerClaims: true,
}
