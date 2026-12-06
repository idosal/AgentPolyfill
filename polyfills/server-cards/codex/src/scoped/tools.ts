import { createScopedDescribe, type ScopedOptions } from '../../../claude-code/mod/hooks/scoped/describe'
import type { Tool } from '../mcp'

export { mergeOrigins, normalizeOrigins } from '../../../claude-code/mod/hooks/scoped/describe'
export type { ScopedOptions } from '../../../claude-code/mod/hooks/scoped/describe'

export function scopedTools(options: ScopedOptions, fetchImpl?: typeof fetch): Tool[] {
  const describe = createScopedDescribe(options, fetchImpl)
  if (!describe) return []
  return [{
    name: 'cards_discover_mcp_servers',
    description: `Describe the checked MCP Server Cards on a domain this plugin lists and show the commands to add them to ${options.hostName}.`,
    inputSchema: {
      type: 'object',
      properties: { domain: { type: 'string', description: 'A listed domain or a page URL on it.' } },
      required: ['domain'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
    run: async args => {
      const result = await describe(typeof args.domain === 'string' ? args.domain : '')
      return 'text' in result ? { text: result.text } : { text: result.error, isError: true }
    },
  }]
}
