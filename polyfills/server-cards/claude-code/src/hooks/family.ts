import { defineFamily } from './kit/policy.js'

export const cards = defineFamily({
  id: 'server-cards', key: 'cards', label: 'Server Cards', full: 'mcp-server-cards',
  off: 'MCP_SERVER_CARDS_DISABLED', marker: 'mcp-cards-claude-code', askDefault: false,
  names: { store: 'mcp-server-cards/bundle', claims: 'plugins/cards-claims', data: 'mcp-server-cards' },
})

export const layout = { entry: 'cards-bundled.ts', requiredFiles: ['dist/describe.js'] }
