import { defineFamily } from './kit/policy.js'

export const apps = defineFamily({
  id: 'apps', key: 'apps', label: 'Apps', full: 'mcp-apps-cli', off: 'MCP_APPS_OFF',
  marker: 'mcp-apps-claude-code', askDefault: false,
  names: { store: 'mcp-apps-cli/bundle', claims: 'plugins/apps-claims', data: 'mcp-apps-cli' },
})
export const layout = { entry: 'apps-bundled.tsx' }
