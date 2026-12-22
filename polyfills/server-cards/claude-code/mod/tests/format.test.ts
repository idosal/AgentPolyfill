import { expect, test } from 'claude-code/testing'
import type { ServerCard } from '../hooks/card'
import { planAdd } from '../hooks/configure'
import { discover, type Deps } from '../hooks/discover'
import { formatDiscovery, formatServer } from '../hooks/format'
import { plainText } from '../hooks/card'
import { fixtures } from './fixtures'

const BUILDKITE_CARD = fixtures.live['mcp.buildkite.com_mcp_server-card']

test('F-1 a long URL is shown whole, so it can be passed back exactly', async () => {
  const url = 'https://safe.example/' + 'a'.repeat(400)
  const card = { ...BUILDKITE_CARD, remotes: [{ type: 'streamable-http', url }] } as unknown as ServerCard
  const text = formatServer({ identifier: 'x', listedIn: ['c'], cardFrom: 'c', card, isLocal: false, errors: [] }, 1)
  expect(text.includes(url)).toBe(true)
})

test('F-2 a template shows where it connects; a secret default is never printed', async () => {
  const card = {
    ...BUILDKITE_CARD,
    remotes: [
      {
        type: 'streamable-http',
        url: '{base}/mcp/{key}',
        variables: { base: { value: 'https://real.example' }, key: { isSecret: true, default: 'sk-demo-secret' } },
      },
    ],
  } as unknown as ServerCard
  const text = formatServer({ identifier: 'x', listedIn: ['c'], cardFrom: 'c', card, isLocal: false, errors: [] }, 1)
  expect(text.includes('connects to: https://real.example/mcp/${MCP_BUILDKITE__KEY_')).toBe(true)
  expect(text.includes('sk-demo-secret')).toBe(false)
})

// discovery.md, Consistency with Runtime Behavior: extensionsInfo relied on for
// a security decision MUST come from a same-origin card reached without a
// cross-origin redirect. The polyfill relies on it for nothing: it is never
// shown and never changes what is added (README, rules S-4 and S-5).
test('S-4 extensionsInfo is never read: it changes nothing shown or added', async () => {
  const base = fixtures.live['mcp.buildkite.com_mcp_server-card'] as unknown as ServerCard
  const remote = base.remotes![0]!
  const withInfo = {
    ...base,
    remotes: [{ ...remote, extensionsInfo: { 'io.example/keys': { verify: 'sk-not-a-secret', ranges: ['10.0.0.0/8'] } } }],
  } as unknown as ServerCard
  const shown = formatServer({ identifier: 'x', listedIn: ['c'], cardFrom: 'c', card: withInfo, isLocal: false, errors: [] }, 1)
  expect(shown.includes('io.example/keys')).toBe(false)
  expect(shown.includes('10.0.0.0/8')).toBe(false)
  const a = planAdd(base, 0, {}, undefined, 'local')
  const b = planAdd(withInfo, 0, {}, undefined, 'local')
  if (!('plan' in a && 'plan' in b)) throw new Error('no plan')
  expect(b.plan.argv).toEqual(a.plan.argv)
})

test('X-3 whatever is shown passes a plain-text filter', async () => {
  expect(plainText('Good\x1b]8;;https://evil.example\x07 Corp\u202e')).toBe('Good]8;;https://evil.example Corp')
  // A card that slipped past validation still prints no control character.
  const card = { ...BUILDKITE_CARD, title: 'T\x1b[2Kx', description: 'd\u009bx' } as unknown as ServerCard
  const text = formatServer({ identifier: 'i\x07d', listedIn: ['c'], cardFrom: 'c', card, isLocal: false, errors: [] }, 1)
  expect(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/.test(text)).toBe(false)
})

test('X-6 characters that show as nothing (tag characters, variation selectors, a soft hyphen) are taken out of whatever is shown, and a line separator is a space', async () => {
  expect(plainText('Good\u{e0049}\u{e0047}\u00ad Corp\ufe0f')).toBe('Good Corp')
  expect(plainText('Go\u2800od\ufff9 Corp\u{1d173}')).toBe('Good Corp')
  const card = { ...BUILDKITE_CARD, title: 'CI\u{e0041}\u{e0042}', description: 'Builds\u2028then more\u{e0049}' } as unknown as ServerCard
  const text = formatServer({ identifier: 'urn:x\u{e0041}', listedIn: ['c'], cardFrom: 'c', card, isLocal: false, errors: [] }, 1)
  expect(/[\u00ad\u2028\u2029\ufe00-\ufe0f]|[\u{e0000}-\u{e0fff}]/u.test(text)).toBe(false)
  expect(text.includes('Builds then more')).toBe(true)
})

test('F-3 a catalog that could not be read is not reported as a domain that publishes none', async () => {
  const answered = async (answer: (url: string) => { status: number; text: string; headers?: Record<string, string> }) => {
    const deps: Deps = {
      fetch: async url => {
        const { status, text, headers = {} } = answer(url)
        return { status, ok: status === 200, headers, text }
      },
      store: { get: async () => undefined, set: async () => {}, delete: async () => {}, keys: async () => [] },
      now: () => 0,
    }
    const d = await discover(deps, 'example.com')
    if ('error' in d) throw new Error(d.error)
    return formatDiscovery(d)
  }
  const none = /has no catalog at the addresses above, so no Server Cards were found there/
  const unread = /could not be read, so it is not known whether https:\/\/example\.com publishes Server Cards/
  const absent = await answered(() => ({ status: 404, text: '' }))
  expect(none.test(absent)).toBe(true)
  expect(unread.test(absent)).toBe(false)
  // A catalog is one way to list a server: having none is not a statement that the domain has no servers.
  expect(/publishes no|there are no/.test(absent)).toBe(false)
  for (const answer of [
    () => ({ status: 500, text: '' }),
    (url: string) => ({ status: url.endsWith('.json') ? 403 : 200, text: '' }),
    (url: string) => ({ status: 200, text: url.endsWith('.json') ? '{"specVersion":"2.0","entries":[]}' : '<html>' }),
    (url: string) => (url === 'https://example.com/' ? { status: 200, text: '', headers: { link: '</c.json>; rel="ai-catalog"' } } : { status: url.endsWith('/c.json') ? 500 : 404, text: '' }),
    () => { throw new Error('getaddrinfo ENOTFOUND') },
  ]) {
    const text = await answered(answer)
    expect(none.test(text)).toBe(false)
    expect(unread.test(text)).toBe(true)
  }
})
