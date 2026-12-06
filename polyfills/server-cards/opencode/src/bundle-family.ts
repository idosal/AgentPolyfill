import { join } from 'node:path'
import { defineFamily } from '../../../events/core/src/bundle/family.ts'
import { readList } from '../../../events/core/src/bundle/settings.ts'

export const family = defineFamily({
  id: 'server-cards', key: 'cards', label: 'Server Cards', full: 'mcp-server-cards',
  off: 'MCP_SERVER_CARDS_DISABLED', marker: 'mcp-cards-opencode', askDefault: false,
  names: { copy: 'vendor/server-cards', state: 'mcp-cards/bundled', choices: 'choices', owners: 'owners' },
})

export const kitOptions = (moduleUrl: string) => ({
  moduleUrl,
  explain: (owner: string) => `OpenCode can then describe the MCP Server Cards on the origins ${owner} lists.`,
})

export const disabled = () => /^(1|true|on|yes)$/i.test(process.env[family.off] ?? '')

export function originsIn(dir?: string): string[] {
  const origins = new Set<string>()
  for (const value of dir ? readList(join(dir, 'bundle.json'), 'origins', 64) : []) {
    // Check the spelling before URL normalizes away empty userinfo or dot segments.
    if (!/^https?:\/\/[^/@?#\\\s\x00-\x1f\x7f]+\/?$/i.test(value)) return []
    try {
      const url = new URL(value)
      const loopback = url.hostname === 'localhost' || url.hostname === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(url.hostname)
      if (url.protocol === 'http:' && !loopback) return []
      origins.add(url.origin)
    } catch {
      return []
    }
  }
  return [...origins]
}
