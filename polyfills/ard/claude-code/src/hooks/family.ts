import { defineFamily } from './kit/policy.js'

export const ard = defineFamily({
  id: 'ard', key: 'ard', label: 'ARD', full: 'ard-discovery', off: 'ARD_DISCOVERY_DISABLED',
  marker: 'mcp-ard-claude-code', askDefault: true,
  names: { store: 'ard-discovery/bundle', claims: 'plugins/ard-claims', data: 'ard-discovery' },
})

export const layout = { entry: 'ard-bundled.ts', requiredFiles: ['dist/scoped.js'] }
