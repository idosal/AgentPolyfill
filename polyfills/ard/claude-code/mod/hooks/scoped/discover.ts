import { hasUserinfo, plainText } from '../../../../../server-cards/claude-code/mod/hooks/card'
import { planAdd } from '../../../../../server-cards/claude-code/mod/hooks/configure'
import { discover, parseTarget } from '../../../../../server-cards/claude-code/mod/hooks/discover'
import { formatServer } from '../../../../../server-cards/claude-code/mod/hooks/format'
import type { ScopedOptions as CardOptions } from '../../../../../server-cards/claude-code/mod/hooks/scoped/describe'
import { originValues } from './lists'
import { scopedFetch } from './transport'

const noCache = { get: async () => undefined, set: async () => {}, keys: async () => [], delete: async () => {} }
const sources = { catalogs: [{ url: '/.well-known/ard.json', requireVersion: false }], rels: ['ard'], by: 'ARD' }

export type DiscoverOptions = { origins?: unknown; hostName: string; addCommand?: CardOptions['addCommand'] }

export function createScopedDiscover({ origins, hostName, addCommand }: DiscoverOptions, fetchImpl: typeof fetch = globalThis.fetch) {
  const allowed = new Set(originValues(origins))
  if (!allowed.size) return undefined
  return async (domain: string) => {
    domain = domain.trim()
    const target = parseTarget(domain)
    if ('error' in target) return { text: plainText(target.error), isError: true }
    if (!allowed.has(target.origin)) return { text: `This copy does not list ${target.origin}.`, isError: true }
    if (hasUserinfo(/^[a-z][a-z0-9+.-]*:\/\//i.test(domain) ? domain : `https://${domain}`))
      return { text: 'The lookup URL must not contain user information.', isError: true }
    const request = scopedFetch(fetchImpl, url => new URL(url).origin === target.origin)
    const result = await discover({ fetch: request, store: noCache, now: Date.now }, target.page, sources)
    if ('error' in result) return { text: plainText(result.error), isError: true }
    const lines = [
      `ARD discovery for ${target.origin}`,
      ...result.sources.map(s => `${s.url}: ${s.state}${s.note ? ` (${plainText(s.note)})` : ''}`),
      `MCP servers listed: ${result.servers.length}.`,
    ]
    result.servers.forEach((server, i) => {
      lines.push(formatServer(server, i + 1, hostName))
      const card = server.card
      if (card && addCommand) card.remotes?.forEach((remote, index) => {
        const planned = planAdd(card, index, {}, undefined, 'local', server.isLocal)
        if ('plan' in planned) {
          const command = addCommand(planned.plan, remote)
          if (command) lines.push(`${hostName} add command: ${command}`)
        }
      })
    })
    for (const registry of result.registries) lines.push(`Listed registry: ${plainText(registry.url ?? registry.identifier)}`)
    lines.push(...result.problems.map(plainText))
    return { text: lines.join('\n') }
  }
}
