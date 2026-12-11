import { mergeOrigins, normalizeOrigins } from '../../../../../server-cards/claude-code/mod/hooks/scoped/describe'
import { MAX_REGISTRIES, searchEndpoint } from '../registry'

export type Member = { origins?: unknown; registries?: unknown }

/** As in setup, one malformed value or an oversized declaration invalidates the member's list. */
export function normalizeRegistries(list: unknown): string[] {
  if (!Array.isArray(list) || list.length > MAX_REGISTRIES) return []
  const registries = new Set<string>()
  for (const value of list) {
    if (typeof value !== 'string' || !/^https?:\/\/[^/\\?#\s]/i.test(value) || /[\\\s\x00-\x1f\x7f]/.test(value)) return []
    try {
      const url = new URL(value)
      if (!normalizeOrigins([url.origin]).length) return []
      registries.add(url.href)
    } catch {
      return []
    }
  }
  return [...registries]
}

/** Only a union of validated member lists can exceed the single-member origin limit. */
class CombinedOrigins {
  readonly values: readonly string[]
  constructor(members: readonly Member[]) {
    this.values = mergeOrigins(members.map(member => member.origins)).values
    Object.freeze(this)
  }
}

export const originValues = (list: unknown) =>
  list instanceof CombinedOrigins ? list.values : normalizeOrigins(list)

export function mergeScopes(members: readonly Member[]) {
  const bases = new Map<string, string>()
  for (const member of members) {
    for (const base of normalizeRegistries(member.registries)) {
      const endpoint = searchEndpoint(base)
      if (typeof endpoint === 'string' && !bases.has(endpoint) && bases.size < MAX_REGISTRIES) bases.set(endpoint, base)
    }
  }
  return { origins: new CombinedOrigins(members), registries: [...bases.values()] }
}
