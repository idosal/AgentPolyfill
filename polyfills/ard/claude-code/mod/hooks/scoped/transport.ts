import { hasUserinfo } from '../../../../../server-cards/claude-code/mod/hooks/card'
import { nodeFetch } from '../../../../../server-cards/codex/src/fetch'

/** A bounded, credential-free request. No redirect, even to another listed destination. */
export function scopedFetch(fetchImpl: typeof fetch, allowed: (url: string) => boolean) {
  return nodeFetch({
    userAgent: 'agentpolyfill-ard',
    fetchImpl: async (input, init) => {
      const url = String(input)
      if (!allowed(url) || hasUserinfo(url)) throw new Error('This copy cannot contact that URL.')
      const response = await fetchImpl(url, init)
      if (response.redirected || response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
        await response.body?.cancel()
        throw new Error('This copy does not follow redirects.')
      }
      return response
    },
  })
}
