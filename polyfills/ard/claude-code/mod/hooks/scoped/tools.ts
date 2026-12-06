import { createScopedDiscover, type DiscoverOptions } from './discover'
import { normalizeRegistries } from './lists'
import { runScopedSearch, type ApproveSearch } from './search'

export { createScopedDiscover } from './discover'
export { mergeScopes, normalizeRegistries } from './lists'
export { prepareScopedSearch, type ScopedSearch, type ApproveSearch } from './search'

export type ScopedOptions = DiscoverOptions & { registries?: unknown }
type Args = Record<string, unknown>
type HookTool = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  annotations: { readOnlyHint: boolean; destructiveHint?: false; openWorldHint: true }
  run: (args: Args, approve?: ApproveSearch) => Promise<{ text: string; isError?: boolean }>
}

export function scopedTools(options: ScopedOptions, fetchImpl: typeof fetch = globalThis.fetch): HookTool[] {
  const { hostName } = options
  const describe = createScopedDiscover(options, fetchImpl)
  const registries = normalizeRegistries(options.registries)
  const tools: HookTool[] = []
  if (describe) tools.push({
    name: 'ard_copy_discover',
    description: `Look up the MCP Server Cards a listed domain publishes through ARD and show them in ${hostName}.`,
    inputSchema: { type: 'object', properties: { domain: { type: 'string' } }, required: ['domain'], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true },
    run: args => describe(typeof args.domain === 'string' ? args.domain : ''),
  })
  if (registries.length && hostName !== 'Muse' && hostName !== 'Muse Code') tools.push({
    name: 'ard_copy_search',
    description: `Ask for approval in ${hostName} before sending the exact query to this plugin's registries. Referrals are shown as text.`,
    inputSchema: { type: 'object', properties: { query: { type: 'string', maxLength: 300 } }, required: ['query'], additionalProperties: false },
    annotations: hostName === 'Codex' || hostName === 'Antigravity' ? { readOnlyHint: true, openWorldHint: true }
      : { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    run: (args, approve) => runScopedSearch(args, registries, fetchImpl, approve),
  })
  return tools
}
