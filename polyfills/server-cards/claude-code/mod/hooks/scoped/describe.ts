import { hasUserinfo, plainText, type Remote } from '../card'
import { planAdd, type Plan } from '../configure'
import { discover, parseTarget, type Discovery } from '../discover'
import { formatServer } from '../format'
import { MAX_BODY, type Fetch, type Store } from '../http'

/** A bundle.json list is accepted or refused as a whole. */
export function normalizeOrigins(list: unknown): string[] {
  if (!Array.isArray(list) || list.length > 64) return []
  const origins = new Set<string>()
  for (const value of list) {
    // Check the spelling too: URL alone folds away dot segments and empty userinfo.
    if (typeof value !== 'string' || !/^https?:\/\/[^/@?#\\\s\x00-\x1f\x7f]+\/?$/i.test(value)) return []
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

/** A validated union can exceed one author's limit. Its member lists come from bundle.json. */
class MergedOrigins {
  readonly values: readonly string[]
  constructor(lists: readonly unknown[]) {
    this.values = Object.freeze([...new Set(lists.flatMap(normalizeOrigins))])
    Object.freeze(this)
  }
}

export const mergeOrigins = (lists: readonly unknown[]) => new MergedOrigins(lists)

/** The origins a copy may read, from one bundle.json list or a merged scope. */
export const listedOrigins = (origins: unknown): readonly string[] =>
  origins instanceof MergedOrigins ? origins.values : normalizeOrigins(origins)

export type ScopedOptions = {
  origins: unknown
  hostName: string
  /** Render the host's command for this checked remote, or omit it when the host cannot add it. */
  addCommand: (plan: Plan, remote: Remote) => string | undefined
}

// A lookup never consumes an answer cached by another origin or by the full polyfill.
const noCache: Store = {
  get: async () => undefined,
  keys: async () => [],
  set: async () => {},
  delete: async () => {},
}

/** One GET on the selected origin. The transport must implement the Fetch standard's redirect mode. */
const scopedGet = (origin: string, fetchImpl: typeof fetch): Fetch => async (url, init) => {
  if (new URL(url).origin !== origin || hasUserinfo(url)) throw new Error(`Only URLs on ${origin} without user information can be read.`)
  const res = await fetchImpl(url, { headers: init?.headers, credentials: 'omit', redirect: 'manual', signal: AbortSignal.timeout(15_000) })
  if (res.redirected || res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) {
    await res.body?.cancel()
    throw new Error('The scoped lookup does not follow redirects.')
  }
  const headers: Record<string, string> = {}
  res.headers.forEach((v, k) => { headers[k] = v })
  if (Number(res.headers.get('content-length')) > MAX_BODY) {
    await res.body?.cancel()
    return { ok: false, status: 413, headers, text: '' }
  }
  if (!res.ok || !res.body) {
    await res.body?.cancel()
    return { ok: res.ok, status: res.status, headers, text: '' }
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let size = 0
  let text = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_BODY) {
      await reader.cancel()
      return { ok: false, status: 413, headers, text: '' }
    }
    text += decoder.decode(value, { stream: true })
  }
  return { ok: true, status: res.status, headers, text: text + decoder.decode() }
}

/** Build a describe handler for one list or a merged scope. An empty scope has no handler. */
export function createScopedDescribe({ origins, hostName, addCommand }: ScopedOptions, fetchImpl: typeof fetch = globalThis.fetch) {
  const allowed = new Set(listedOrigins(origins))
  if (!allowed.size || typeof fetchImpl !== 'function') return undefined
  return async (domain: string): Promise<{ discovery: Discovery; text: string } | { error: string }> => {
    const target = parseTarget(domain)
    if ('error' in target) return { error: plainText(target.error) }
    if (!allowed.has(target.origin)) return { error: `This copy does not list ${target.origin}.` }
    const raw = domain.trim()
    if (hasUserinfo(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`))
      return { error: 'The lookup URL must not contain user information.' }
    const result = await discover({ fetch: scopedGet(target.origin, fetchImpl), store: noCache, now: Date.now }, target.page)
    if ('error' in result) return result
    const lines = [`Discovery for ${result.origin} (MCP Server Cards)`, 'Sources read:']
    for (const source of result.sources)
      lines.push(`  - ${source.url} [${source.kind}]: ${source.state}${source.note ? ` (${plainText(source.note).slice(0, 200)})` : ''}`)
    const count = result.servers.filter(s => s.card).length
    lines.push(`MCP servers listed: ${result.servers.length} (${count} with a valid Server Card). Server Cards are advisory.`)
    result.servers.forEach((server, i) => {
      lines.push('', formatServer(server, i + 1, hostName))
      const card = server.card
      if (!card) return
      card.remotes?.forEach((remote, index) => {
        const planned = planAdd(card, index, {}, undefined, 'local', server.isLocal, hostName)
        const label = `${hostName} add command for remote #${index}`
        if ('plan' in planned) {
          const command = addCommand(planned.plan, remote)
          lines.push(command ? `   ${label}: ${command}` : `   No ${label}: the host cannot add this remote.`)
        } else {
          const reason = 'error' in planned ? planned.error : `requires ${planned.missing.map(m => m.input).join(', ')}`
          lines.push(`   No ${label}: ${plainText(reason).slice(0, 300)}`)
        }
      })
    })
    if (result.problems.length) lines.push('', 'Problems:', ...result.problems.map(p => plainText(p).slice(0, 300)))
    return { discovery: result, text: lines.join('\n') }
  }
}
