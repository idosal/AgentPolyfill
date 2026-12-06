import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { BundleSurface, Plugin } from '../../../events/opencode/src/bundle-kit/index.ts'
import { serverKit } from '../../../events/opencode/src/bundle-kit/server.ts'
import { hasMarkup } from '../../claude-code/mod/hooks/card'
import { host } from '../../claude-code/mod/hooks/configure'
import { createScopedDescribe } from '../../claude-code/mod/hooks/scoped/describe'
import { mergeOrigins, scopedTools, type ScopedOptions } from '../../codex/src/scoped/tools'
import { disabled, family, kitOptions, originsIn } from './bundle-family.ts'

const folder = dirname(fileURLToPath(import.meta.url))
const kit = serverKit(family, kitOptions(import.meta.url))

const quote = (value: string) => process.platform === 'win32'
  ? "'" + value.replace(/['\u2018-\u201b]/gu, c => "'" + c) + "'"
  : "'" + value.replaceAll("'", "'\\''") + "'"

// Only the shared planner can introduce a configuration reference, for a secret it named.
const addCommand: ScopedOptions['addCommand'] = plan => {
  if (plan.transport !== 'http') return
  const variables = new Set(plan.envVars.map(variable => variable.name))
  function configValue(value: string) {
    for (const token of value.matchAll(/\$\{([A-Z0-9_]+)\}|[{}]/g)) {
      if (!variables.has(token[1])) return
    }
    return value.replace(/\$\{([A-Z0-9_]+)\}/g, '{env:$1}')
  }
  const url = configValue(plan.url)
  if (!url) return
  const args = ['opencode mcp add', quote(plan.name), '--url', quote(url)]
  const names = new Set<string>()
  for (const { name, value } of plan.headers) {
    const header = configValue(value)
    if (header === undefined || names.has(name.toLowerCase()) || name === '__proto__' || hasMarkup(name) || hasMarkup(value)) return
    names.add(name.toLowerCase())
    args.push('--header', quote(name + '=' + header))
  }
  return args.join(' ')
}

const options = (origins: unknown): ScopedOptions => ({ origins, hostName: 'OpenCode', addCommand })

const serve: BundleSurface['serve'] = async (scopes, _name, input, call) => {
  const members = scopes.map(scope => ({ scope, origins: originsIn(scope.folder) }))
  const origins = mergeOrigins(members.map(member => member.origins))
  const describe = createScopedDescribe(options(origins), (url, init) => {
    // A saved answer can change between the catalog and card requests.
    const origin = new URL(url instanceof Request ? url.url : url).origin
    if (!members.some(member => member.origins.includes(origin) && member.scope.active())) throw Error('This copy is inactive.')
    const signal = init?.signal ? AbortSignal.any([call.signal, init.signal]) : call.signal
    return fetch(url, { ...init, signal })
  })
  if (!describe) return 'The participating plugins list no origins.'
  const domain = (input as { domain?: unknown } | null)?.domain
  const result = await describe(typeof domain === 'string' ? domain : '')
  return 'text' in result ? result.text : result.error
}

export function withCards(previous: Plugin, owner: string): Plugin {
  return {
    ...previous,
    async setup(ctx) {
      host.name = 'OpenCode'
      const [tool] = scopedTools(options(originsIn(folder)))
      // An owner with no usable origin cannot displace one that has a tool to offer.
      if (!tool || disabled()) return previous.setup(ctx)
      const wrap = kit.withServer({
        description: 'MCP Server Cards on the origins listed by participating plugins.',
        tools: [{ name: tool.name.slice(family.key.length + 1), description: tool.description, input: tool.inputSchema }],
        serve,
      })
      // Cards has no transports to capture. Preserve any outer wrapper's context for the owner's declarations.
      return wrap({ ...previous, setup: () => previous.setup(ctx) }, owner).setup(ctx)
    },
  }
}
