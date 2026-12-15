import type { EngineInterface } from 'claude-code'
import { install, pinned, platformOf, remove } from './runtime'

// A module belongs to a single loaded copy. Re-evaluate on each session
// preparation, before consent, registration, owner election or helper startup.
export let webhooksOnly = false

async function eventsOff($: EngineInterface) {
  webhooksOnly = false
  if (await $.env.get('MCP_EVENTS_OFF') === '1') return '1'
  // The beta flag alone says nothing about plan, model or session eligibility.
  let native = false
  try { native = (await $.tool.list()).some(tool => tool.name === 'McpEvents') } catch { /* older engine */ }
  if (!native) return
  const env = await $.process.hookEnv().catch(() => ({} as Record<string, string>))
  const relay = env.MCP_EVENTS_RELAY?.trim().toLowerCase()
  webhooksOnly = env.MCP_EVENTS_WEBHOOK_FALLBACK === '1' ||
    !!(env.MCP_EVENTS_PUBLIC_URL || env['MCP_EVENTS_PUBLIC_URL__' + $.plugin.name])
  if (!webhooksOnly && relay !== 'off') {
    webhooksOnly = !!(env.MCP_EVENTS_RELAY_URL || relay === 'public' || env.MCP_EVENTS_RELAY_FILE)
    if (!webhooksOnly && env.HOME) webhooksOnly = await $.fs.exists(env.HOME + '/.mcp-events/relay.json').catch(() => false)
    const folder = (import.meta as ImportMeta & { dir?: string }).dir
    if (!webhooksOnly && folder && $.plugin.name !== 'mcp-events') {
      try {
        const file = folder + '/../bundle.json'
        const stat = await $.fs.stat(file)
        if (!stat.isLink && stat.kind === 'file' && stat.size <= 65536) {
          const settings = JSON.parse(await $.fs.read(file))
          webhooksOnly = Array.isArray(settings.relays) && settings.relays.length === 1
        }
      } catch { /* No publisher relay. */ }
    }
  }
  if (!webhooksOnly) return '1'
}

/** The engine validates literal environment reads and the capabilities used by this family. */
export function familyHost($: EngineInterface) {
  return {
    env: { get: async (name: string) => {
      switch (name) {
        case 'MCP_EVENTS_OFF': return eventsOff($)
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
