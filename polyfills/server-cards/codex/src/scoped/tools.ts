import { createScopedDescribe, listedOrigins, type ScopedOptions } from '../../../claude-code/mod/hooks/scoped/describe'
import type { Tool } from '../mcp'

export { mergeOrigins, normalizeOrigins } from '../../../claude-code/mod/hooks/scoped/describe'
export type { ScopedOptions } from '../../../claude-code/mod/hooks/scoped/describe'

export function scopedTools(options: ScopedOptions, fetchImpl?: typeof fetch): Tool[] {
  const describe = createScopedDescribe(options, fetchImpl)
  if (!describe) return []
  return [{
    name: 'cards_discover_mcp_servers',
    description: scopedDescription(listedOrigins(options.origins), options.hostName),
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

const NAMED = 8

/** Names the listed sites, so a model can tell that a question about one of them belongs to this tool. */
export function scopedDescription(origins: readonly string[], hostName: string) {
  const more = origins.length > NAMED ? ` and ${origins.length - NAMED} more` : ''
  return `Find the MCP servers that a listed site publishes in its server catalog (/.well-known/ai-catalog.json) and Server Cards, check them, and show the commands to add them to ${hostName}. ` +
    `Listed sites: ${origins.slice(0, NAMED).join(', ')}${more}. ` +
    'Use this when asked which MCP servers one of these sites or its catalog advertises, or how to add them, rather than fetching those documents yourself. ' +
    'It does not call or open those servers.'
}
