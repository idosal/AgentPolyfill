import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createOpenCodeBundle, type BundleSurface, type Context, type Plugin, type ToolCallContext } from '../../../events/opencode/src/bundle-kit/index.ts'
import { createRegistry } from '../../../events/opencode/src/bundle-kit/registry.ts'
import { host } from '../../../server-cards/claude-code/mod/hooks/configure'
import { mergeScopes, prepareScopedSearch, scopedTools, type ScopedSearch } from '../../claude-code/mod/hooks/scoped/tools'
import { addCommand } from './add-command.ts'
import { declarations, disabled, family, hasDestinations, options } from './bundle-family.ts'

const folder = dirname(fileURLToPath(import.meta.url))
const kitOptions = options(import.meta.url)
const kit = createOpenCodeBundle(family, kitOptions)
const registry = createRegistry(family, kitOptions)

const toolsFor = (members: readonly { folder?: string }[], request?: typeof fetch) =>
  scopedTools({ ...mergeScopes(members.map(declarations)), hostName: 'OpenCode', addCommand }, request)

async function approve(ctx: Context, call: ToolCallContext, plan: ScopedSearch) {
  // Existing OpenCode deny rules for ard_search also cover searches made by a copy.
  const action = 'ard_search'
  const resources = [...new Set(plan.endpoints.map(url => new URL(url).host))]
  const hook = await ctx.permission.hook('evaluate', event => {
    if (event.action === action && event.effect === 'allow' && event.resources.some(host => resources.includes(host))) {
      event.effect = 'ask'
      event.message = 'ARD asks before sending a query to a registry.'
    }
  })
  try {
    call.signal.throwIfAborted()
    await ctx.permission.assert({
      action, resources, save: [], sessionID: call.sessionID, agent: call.agent,
      source: { type: 'tool', messageID: call.messageID, id: call.id },
      metadata: { question: plan.question, query: plan.query, endpoints: [...plan.endpoints] },
    })
    return !call.signal.aborted
  } finally {
    await hook.dispose()
  }
}

const serve: BundleSurface['serve'] = async (scopes, name, input, call) => {
  const active = () => !disabled() && scopes.every(scope => scope.active())
  const args = typeof input === 'object' && input !== null ? input as Record<string, unknown> : {}
  const tools = toolsFor(scopes, (input, init) => {
    // A member or its destination can be withdrawn while a permission dialog or lookup is open.
    if (!active()) throw Error('This ARD copy is inactive.')
    const url = new URL(input instanceof Request ? input.url : input)
    const current = mergeScopes(scopes.map(declarations))
    if (name === 'copy_search') {
      const plan = prepareScopedSearch(args, current.registries)
      if ('refuse' in plan || !plan.endpoints.includes(url.href)) throw Error('This registry is no longer listed.')
    } else if (!current.origins.values.includes(url.origin)) throw Error('This origin is no longer listed.')
    const signal = init?.signal ? AbortSignal.any([init.signal, call.signal]) : call.signal
    return fetch(url, { ...init, signal })
  })
  const tool = tools.find(tool => tool.name === 'ard_' + name)
  if (!tool || !active()) return 'The participating plugins do not offer this ARD tool.'
  const result = await tool.run(args, plan => approve(scopes[0].ctx, call, plan))
  return result.text
}

export function withARD(previous: Plugin, owner: string): Plugin {
  return {
    ...previous,
    async setup(ctx) {
      if (disabled() || !hasDestinations(folder)) return previous.setup(ctx)
      host.name = 'OpenCode'
      const wrap = kit.withServer({
        description: 'ARD discovery and search on the destinations listed by participating plugins.',
        get tools() {
          // A leader can offer discovery for one member and search for another.
          const { group } = registry.location(ctx)
          const leader = group.members.get(owner)
          return (leader ? toolsFor(registry.members(group, leader)) : []).map(tool => ({
            name: tool.name.slice('ard_'.length), description: tool.description, input: tool.inputSchema,
          }))
        },
        serve,
      })
      // ARD uses author lists. Pass the owner's original MCP context through to any nested wrapper.
      return wrap({ ...previous, setup: () => previous.setup(ctx) }, owner).setup(ctx)
    },
  }
}
