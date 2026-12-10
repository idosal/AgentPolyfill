import { createScopedDiscover, type DiscoverOptions } from './discover'
import { normalizeRegistries, originValues } from './lists'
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
    description: discoverDescription(originValues(options.origins), hostName),
    inputSchema: { type: 'object', properties: { domain: { type: 'string' } }, required: ['domain'], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true },
    run: args => describe(typeof args.domain === 'string' ? args.domain : ''),
  })
  if (registries.length && hostName !== 'Muse' && hostName !== 'Muse Code') tools.push({
    name: 'ard_copy_search',
    description: searchDescription(registries, hostName),
    inputSchema: { type: 'object', properties: { query: { type: 'string', maxLength: 300 } }, required: ['query'], additionalProperties: false },
    annotations: hostName === 'Codex' || hostName === 'Antigravity' ? { readOnlyHint: true, openWorldHint: true }
      : { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    run: (args, approve) => runScopedSearch(args, registries, fetchImpl, approve),
  })
  return tools
}

const NAMED = 8

const named = (values: readonly string[]) =>
  values.slice(0, NAMED).join(', ') + (values.length > NAMED ? ` and ${values.length - NAMED} more` : '')

/** Says what the lookup reads and names the listed sites, so a request about one of their agent directories reaches it. */
export function discoverDescription(origins: readonly string[], hostName: string) {
  return `Read the agent directory (Agentic Resource Discovery: /.well-known/ard.json and rel="ard" links) of a listed site and show the MCP servers it lists, with the commands to add them to ${hostName}. ` +
    `Listed sites: ${named(origins)}. ` +
    'Use this when asked to check one of these sites\' agent directory or ARD listing, rather than fetching it yourself.'
}

/** Says what the search is for and names the registries, so a request to search one of them reaches this tool. */
export function searchDescription(registries: readonly string[], hostName: string) {
  return `Search this plugin's registries for MCP servers that match what the person needs. ${hostName} asks the person before the exact query is sent. ` +
    `Registries: ${named(registries)}. ` +
    'Use this when asked to search one of these registries or a listed directory\'s registry, rather than querying it yourself. Referrals are shown as text.'
}
