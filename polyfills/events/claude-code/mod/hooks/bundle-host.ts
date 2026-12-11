import type { EngineInterface } from 'claude-code'
import { install, pinned, platformOf, remove } from './runtime'

/** The engine validates literal environment reads and the capabilities used by this family. */
export function familyHost($: EngineInterface) {
  return {
    env: { get: async (name: string) => {
      switch (name) {
        case 'MCP_EVENTS_OFF': return $.env.get('MCP_EVENTS_OFF')
        case 'MCP_EVENTS_RUNTIME': return $.env.get('MCP_EVENTS_RUNTIME')
        case 'HOME': return $.env.get('HOME')
        case 'SHELL': return $.env.get('SHELL')
      }
    } },
    platformOf: () => platformOf($),
    pinned: (data: string) => pinned($, data),
    install: (data: string) => install($, data),
    remove: (data: string) => remove($, data),
    spawn: (...args: Parameters<typeof $.process.spawn>) => $.process.spawn(...args),
    http: { fetch: (...args: Parameters<typeof $.http.fetch>) => $.http.fetch(...args) },
    mcp: { connect: (...args: Parameters<typeof $.mcp.connect>) => $.mcp.connect(...args) },
    prompt: { submit: (...args: Parameters<typeof $.prompt.submit>) => $.prompt.submit(...args) },
  }
}
