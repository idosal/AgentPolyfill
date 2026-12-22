import { hasMarkup, hasUserinfo } from '../../../../../server-cards/claude-code/mod/hooks/card'
import { readCard } from '../../../../../server-cards/claude-code/mod/hooks/discover'
import { HIDDEN, MAX_READ, nothingFound, oneLine, search, searchEndpoint, type Post } from '../registry'
import { normalizeRegistries } from './lists'
import { scopedFetch } from './transport'

export type ScopedSearch = {
  readonly query: string
  readonly endpoints: readonly string[]
  readonly question: string
  readonly followReferrals: false
}

export function prepareScopedSearch(args: Record<string, unknown>, registries: unknown): ScopedSearch | { refuse: string } {
  if ('registry' in args) return { refuse: 'This copy takes its registries from the plugin. Omit the registry argument.' }
  const query = typeof args.query === 'string' ? args.query.trim() : ''
  if (!query || query.length > 300 || HIDDEN.test(query) || /[`<>[\]]/.test(query))
    return { refuse: 'Give a plain, single-line query of up to 300 characters without markup or hidden characters.' }
  const endpoints = new Set<string>()
  for (const base of normalizeRegistries(registries)) {
    const endpoint = searchEndpoint(base)
    if (typeof endpoint !== 'string' || hasUserinfo(base) || hasMarkup(endpoint))
      return { refuse: 'A registry URL cannot be shown safely in the approval question.' }
    endpoints.add(endpoint)
  }
  if (!endpoints.size) return { refuse: 'This copy lists no search registries.' }
  const destinations = Object.freeze([...endpoints])
  return Object.freeze({ query, endpoints: destinations, followReferrals: false,
    question: `Send this search to ${destinations.join(', ')}?\nQuery: "${query}"\nReferrals are listed and never followed.` })
}

/** The registry client ranks and checks results. It receives only the results part of a federated response. */
async function searchScoped(plan: ScopedSearch, fetchImpl: typeof fetch) {
  const referrals = new Set<string>()
  const request = scopedFetch(fetchImpl, url => plan.endpoints.includes(url))
  const post: Post = async (url, init) => {
    const res = await request(url, init)
    if (!res.ok) return res
    let body
    try { body = JSON.parse(res.text) } catch { return res }
    if (!Array.isArray(body?.results) || !Array.isArray(body.referrals)) return res
    for (const referral of body.referrals.slice(0, MAX_READ)) {
      if (typeof referral?.url === 'string') referrals.add(oneLine(referral.url, 2048))
    }
    return { ...res, text: JSON.stringify({ results: body.results }) }
  }
  const result = await search(post, plan.query, plan.endpoints)
  const lines = result.registries.map(r => `${r.endpoint}: ${r.state === 'ok' ? `${r.results} results` : r.note ?? 'failed'}`)
  if (result.entries.length) lines.push('Registry results in relevance order. Publisher confirmation has not been checked.')
  else lines.push(nothingFound(result))
  for (const entry of result.entries) {
    lines.push(`- ${oneLine(entry.identifier, 200)} (from ${entry.listedIn})`)
    if (entry.displayName) lines.push(`  ${entry.displayName}`)
    if (entry.description) lines.push(`  ${entry.description}`)
    if (entry.url) lines.push(`  Card URL supplied by the registry: ${oneLine(entry.url, 2048)}`)
    if (entry.data !== undefined) {
      const card = readCard(entry.data)
      lines.push('card' in card ? `  Inline card: ${oneLine(card.card.name, 200)} — ${oneLine(card.card.description, 300)}`
        : `  Invalid inline card: ${oneLine(card.errors.join(', '), 300)}`)
    }
  }
  if (result.skipped) lines.push(`Ignored ${result.skipped} results of other types.`)
  lines.push(...result.problems)
  if (referrals.size) lines.push('Referrals (not followed):', ...referrals)
  return lines.join('\n')
}

export type ApproveSearch = (plan: ScopedSearch) => Promise<boolean>

export async function runScopedSearch(args: Record<string, unknown>, registries: unknown, fetchImpl: typeof fetch, approve?: ApproveSearch) {
  const plan = prepareScopedSearch(args, registries)
  if ('refuse' in plan) return { text: plan.refuse, isError: true }
  try {
    if (await approve?.(plan) !== true) return { text: 'This search needs approval. Nothing was sent.', isError: true }
  } catch {
    return { text: 'The search could not be approved. Nothing was sent.', isError: true }
  }
  return { text: await searchScoped(plan, fetchImpl) }
}
