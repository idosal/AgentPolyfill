import { defineFamily } from '../../../events/copilot/src/bundle-kit/index.ts'

const family = defineFamily({
  id: 'server-cards', key: 'cards', label: 'Server Cards', full: 'mcp-server-cards',
  off: 'MCP_SERVER_CARDS_DISABLED', marker: 'mcp-cards-copilot', askDefault: false,
  names: {
    copy: 'lib/server-cards', state: 'bundled-cards', claims: 'cards-claims', locks: 'cards-locks',
    start: 'cards-start', choices: 'cards-choices', notices: 'cards-notices', mounts: 'cards-mounts',
  },
})

export const cards = { ...family, copyKind: 'server' } as const
