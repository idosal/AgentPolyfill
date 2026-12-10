import type { On } from 'claude-code'
import { cards, layout } from './family'
import { createBundle, registerBundle } from './kit/bundle'
import type { BundleHost } from './kit/host'

const moduleDir = (import.meta as ImportMeta & { dir?: string }).dir
type Tool = Parameters<BundleHost['tool']['register']>[0]
// Members whose bundle.json lists origins. The one tool covers all of them.
const members = new Map<string, string>()
let tool: Tool | undefined
const running = new Set<Promise<unknown>>()

async function helper<T>($: BundleHost, folders: string[], domain?: string): Promise<T> {
  const result = await $.process.run(['node', moduleDir + '/../dist/describe.js'], {
    stdin: JSON.stringify({ folders, domain }), timeoutMs: 120000,
  })
  if (result.exitCode !== 0) throw Error('The Server Cards reader could not finish.')
  return JSON.parse(result.stdout)
}

const copy = createBundle(cards, {
  layout, moduleDir, toolNames: ['cards_discover_mcp_servers'],
  questionDetail: owner => `Claude Code can read Server Cards from the origins listed by ${owner} and show commands to add those servers.`,
  async start($, member) {
    const [own] = await helper<Tool[]>($, [member.folder])
    if (!own) return
    // The description names the listed sites, so it is built from every member's list.
    // A failed read leaves the members and the tool as they were.
    const next = new Map(members).set(member.name, member.folder)
    const [merged] = next.size === 1 ? [own] : await helper<Tool[]>($, [...next.values()])
    members.set(member.name, member.folder)
    tool = merged ?? own
  },
  async stop(_, member) {
    members.delete(member.name)
    // A stop never starts the reader, so it cannot fail and keep the claim. Claude registers the
    // tool once; a lookup on a site only a stopped member listed is refused by the reader.
    if (!members.size) tool = undefined
    // Lookups that already include this member finish before the kit releases its claim.
    await Promise.allSettled([...running])
  },
  tools() {
    return tool ? [tool] : []
  },
  async call($, _, event) {
    const folders = [...members.values()]
    const lookup = helper<{ result: string } | { deny: string }>($, folders, typeof event.domain === 'string' ? event.domain : '')
    running.add(lookup)
    try { return await lookup } finally { running.delete(lookup) }
  },
})

export function registerHooks(on: On) {
  // An empty member can retain a claim after the last member with origins turns off.
  registerBundle(on, { ...copy, get active() { return copy.active && members.size > 0 } })
}

export function sessionPlugins(names: readonly string[]) { copy.sessionPlugins(names) }

export function register(on: On) {
  registerHooks(on)
  on('engine.*', {}, (_, e, next) => {
    if (next.is('engine.create', e)) sessionPlugins(e.plugins)
    return next(e)
  })
}
