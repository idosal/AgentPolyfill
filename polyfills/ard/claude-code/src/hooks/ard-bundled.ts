import type { On } from 'claude-code'
import { ard, layout } from './family'
import { createBundle, registerBundle } from './kit/bundle'
import type { BundleHost } from './kit/host'

const moduleDir = (import.meta as ImportMeta & { dir?: string }).dir
const discover = 'ard_copy_discover'
const search = 'ard_copy_search'
type Tool = Parameters<BundleHost['tool']['register']>[0]
type Answer = { result: string } | { deny: string }
const members = new Map<string, string>()
let specs: Tool[] = []
const running = new Set<Promise<unknown>>()
let revision = 0

async function reader<T>($: BundleHost, request: object): Promise<T> {
  const process = $.process.run(['node', moduleDir + '/../dist/scoped.js'], {
    stdin: JSON.stringify(request), timeoutMs: 120000,
  })
  running.add(process)
  try {
    const response = await process
    if (response.exitCode !== 0) throw Error('The ARD reader could not finish.')
    return JSON.parse(response.stdout)
  } finally { running.delete(process) }
}

// The reader applies the same origin union and registry cap as prepare and run.
async function refresh($: BundleHost) {
  const before = revision
  const next = members.size ? await reader<Tool[]>($, { folders: [...members.values()], action: 'tools' }) : []
  if (before === revision) specs = next
}

const copy = createBundle(ard, {
  layout, moduleDir, refreshDescriptions: true, toolNames: [discover, search],
  questionDetail: owner => `Claude Code can look up origins listed by ${owner} and send search words to its registries after you approve each search.`,
  async start($, member, _, batch) {
    members.set(member.name, member.folder)
    revision++
    if (member === batch[batch.length - 1]) await refresh($)
  },
  async stop($, member) {
    members.delete(member.name)
    revision++
    specs = []
    if (!copy.ended && members.size) await refresh($).catch(() => {})
    await Promise.allSettled([...running])
  },
  tools: () => specs,
  async call($, tool, event) {
    const folders = [...members.values()]
    const { query, domain } = event
    const args = tool === discover ? { domain } : { query, ...('registry' in event && { registry: event.registry }) }
    let approvedQuestion: string | undefined
    if (tool === search) {
      const before = revision
      const plan = await reader<{ refuse: string } | { question: string }>($, { action: 'prepare', folders, args })
      if ('refuse' in plan) return { deny: plan.refuse }
      const yes = await $.ui.ask(plan.question, { options: ["Don't send", 'Send search'], header: 'ARD search' }).catch(() => undefined)
      if (yes !== 'Send search') return { deny: 'Search declined. Nothing was sent.' }
      if (before !== revision) return { deny: 'The enabled ARD copies changed. Ask again to search.' }
      approvedQuestion = plan.question
    }
    return reader<Answer>($, { folders, action: 'run', tool, args, approvedQuestion })
  },
})

export function registerHooks(on: On) {
  // Claude reads the catalog while tool.register is still awaiting visibility.
  // A claimed member is ready to answer as soon as its declarations have been read.
  registerBundle(on, { ...copy, get active() { return !copy.ended && members.size > 0 } })
  on('tool.check', { tool: /^mcp__.+__ard_copy_search$/ }, async ($, e, next) => {
    const verdict = await next(e)
    if (e.tool !== 'mcp__' + $.plugin.name + '__' + search || verdict.decision === 'deny') return verdict
    if (e.approver === undefined) return { decision: 'deny' as const, reason: 'Nobody can approve this ARD search.' }
    // The host keeps its own verdict. The read-only client also needs the person's exact-search answer at run time.
    return verdict
  }).catch(($, e, next) => {
    if (e.tool !== 'mcp__' + $.plugin.name + '__' + search) return next(e)
    return { decision: 'deny' as const, reason: 'Could not check approval for this ARD search.' }
  })
}
export function sessionPlugins(names: readonly string[], inventory?: import('./kit/bundle').StartupInventory) { copy.sessionPlugins(names, inventory) }
export function register(on: On) {
  registerHooks(on)
  on('engine.*', {}, (_, e, next) => {
    if (next.is('engine.create', e)) sessionPlugins(e.plugins)
    return next(e)
  }).catch((_, e, next) => next(e))
}
