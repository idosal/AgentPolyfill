import { dirname, join } from 'node:path'
import { readList } from '../../../events/core/src/bundle/settings'
import { bundleHost } from '../../../events/antigravity/src/bundle-host'
import type { Host, View } from '../../../events/antigravity/src/bundle-kit/index'
import { serve } from '../../../events/codex/src/mcp-server'
import { hasMarkup } from '../../claude-code/mod/hooks/card'
import { mergeOrigins, normalizeOrigins, type ScopedOptions } from '../../codex/src/scoped/tools'

const quote = (word: string) => process.platform === 'win32'
  ? "'" + word.replace(/['\u2018-\u201b]/gu, char => "'" + char) + "'"
  : "'" + word.replaceAll("'", "'\\''") + "'"

// agy mcp add accepts a streamable HTTP URL and repeated, literal --header values.
export const addCommand: ScopedOptions['addCommand'] = plan => {
  if (plan.transport !== 'http' || plan.envVars.length || plan.url.includes('${')) return
  const args = ['agy mcp add']
  const names = new Set<string>()
  for (const { name, value } of plan.headers) {
    if (names.has(name.toLowerCase()) || hasMarkup(name) || hasMarkup(value)) return
    names.add(name.toLowerCase())
    args.push('--header', quote(name + ': ' + value))
  }
  args.push(quote(plan.name), quote(plan.url))
  return args.join(' ')
}

const declaredOrigins = (folder: string) => readList(join(folder, 'bundle.json'), 'origins', 64)
export const hasOrigins = (folder: string) => normalizeOrigins(declaredOrigins(folder)).length > 0

export function scopeForFolders(folders: readonly string[]): ScopedOptions {
  return { hostName: 'Antigravity', origins: mergeOrigins(folders.map(declaredOrigins)), addCommand }
}

export function serveWithOrigins(options: Parameters<Host['serve']>[0], entry: string, view: () => View | undefined) {
  if (options.endAfterList) return bundleHost.serve(options)
  // The kit elects owners when the server starts and when this plugin is enabled.
  // Keep the same claimed publishers for the origin-dependent tool listing.
  let claimed = new Set<string>()
  async function rememberOwners() {
    const current = view()
    const held = new Set<string>()
    if (current?.self.permitted) {
      for (const copy of current.copies) {
        if (current.listing ? (await current.listing.read(copy.owner))?.holder === current.owner : copy === current.self)
          held.add(copy.entry)
      }
    }
    claimed = held
  }
  const scoped = {
    ...options,
    tools() {
      const tools = options.tools()
      if (!tools.length) return []
      const offer = tools[0].name === 'enable'
      if (hasOrigins(dirname(entry)) && (offer || claimed.has(entry))) return tools
      if (offer) return []
      const current = view()
      const available = current?.copies.some(c => c.permitted &&
        (current.listing ? claimed.has(c.entry) : c === current.self) &&
        (c === current.self || c.combine && current.self.combine) && hasOrigins(dirname(c.entry)))
      return available ? tools : []
    },
    async call(name: string, args: Record<string, unknown>) {
      const result = await options.call(name, args)
      if (name === 'enable' && !result.isError) await rememberOwners()
      return result
    },
  }
  return serve({ ...scoped, initialize: async () => { await rememberOwners(); return scoped } })
}
