import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { ExtensionAPI, ExtensionContext, ToolDefinition } from '@earendil-works/pi-coding-agent'
import { readList } from '../../../events/core/src/bundle/settings'
import { defineFamily, registerPiBundle, type OwnerScope } from '../../../events/pi/src/bundle-kit/index'
import { inventoryChannel } from '../../../events/pi/src/bundle-kit/family'
import { packageOf } from '../../../events/pi/src/bundle-kit/package'
import { agentDir, piRunsMcp } from '../../../events/pi/src/pi-config'
import { hasMarkup } from '../../claude-code/mod/hooks/card'
import { createScopedDescribe } from '../../claude-code/mod/hooks/scoped/describe'
import { mergeOrigins, scopedTools, type ScopedOptions } from '../../codex/src/scoped/tools'
import { usePiHost } from './host'

const family = defineFamily({
  id: 'server-cards', key: 'cards', label: 'Server Cards', full: 'mcp-server-cards-pi',
  off: 'MCP_SERVER_CARDS_DISABLED', marker: 'mcp-cards-pi', askDefault: false,
  names: { copy: 'vendor/server-cards', choices: 'mcp-server-cards-pi-choices', state: 'mcp-server-cards-pi/bundled' },
})

const fullTools = ['discover_mcp_servers', 'add_mcp_server']

function quote(value: string) {
  return process.platform === 'win32'
    ? "'" + value.replace(/['\u2018-\u201b]/gu, c => "'" + c) + "'"
    : "'" + value.replaceAll("'", "'\\''") + "'"
}

const addCommand: ScopedOptions['addCommand'] = plan => {
  if (plan.transport !== 'http' || plan.url.includes('${') || plan.name === '__proto__' || plan.name.startsWith('-')) return
  const args = ['pi mcp add', quote(plan.name), '--url', quote(plan.url)]
  const names = new Set<string>()
  for (const { name, value } of plan.headers) {
    const key = name.toLowerCase()
    if (name === '__proto__' || names.has(key) || value.startsWith('!') || hasMarkup(value)) return
    names.add(key)
    args.push('--header', quote(name + '=' + value))
  }
  return args.join(' ')
}

function serve(owners: readonly OwnerScope[]) {
  usePiHost()
  const origins = mergeOrigins(owners.map(owner => readList(join(owner.copyFolder, 'bundle.json'), 'origins', 64)))
  const scope = { origins, hostName: 'Pi', addCommand }
  const group = new AbortController()
  const tools: ToolDefinition[] = scopedTools(scope).map(spec => ({
    // The kit adds cards_<owner>_ to the unprefixed Pi name.
    name: spec.name.slice(family.key.length + 1),
    label: 'Discover MCP servers',
    description: spec.description,
    parameters: spec.inputSchema as never,
    annotations: spec.annotations,
    async execute(_id, params, signal) {
      const lifetime = signal ? AbortSignal.any([group.signal, signal]) : group.signal
      const describe = createScopedDescribe(scope, (url, init) => fetch(url, {
        ...init, signal: init?.signal ? AbortSignal.any([lifetime, init.signal]) : lifetime,
      }))!
      const { domain } = params as { domain?: unknown }
      const result = await describe(typeof domain === 'string' ? domain : '')
      if (lifetime.aborted) return { content: [{ type: 'text', text: 'The Server Cards lookup was cancelled.' }], details: {}, isError: true }
      const failed = 'error' in result
      return { content: [{ type: 'text', text: failed ? result.error : result.text }], details: {}, ...(failed ? { isError: true } : {}) }
    },
  }))
  return { tools, stop: () => group.abort() }
}

export default function bundled(pi: ExtensionAPI) {
  // Keep the kit's copy-path registration even with the full extension's other off spellings.
  const disabled = /^(true|on|yes)$/i.test(process.env[family.off] ?? '')
  // The other full package name participates in the same kit inventory.
  pi.events.on(inventoryChannel(family), data => {
    const alias = pi.getAllTools().some(tool => tool.exposure !== 'hidden' && fullTools.includes(tool.name) &&
      packageOf(tool.sourceInfo.path)?.name === 'server-cards')
    if (alias) (data as { full: boolean }).full = true
  })
  registerPiBundle<ExtensionContext, ToolDefinition>(pi, fileURLToPath(import.meta.url), {
    family, toolNames: fullTools, serve,
    explain: owner => `Pi can then read public Server Cards on the origins ${owner} lists and show their add commands.`,
    // Cards discovers documents from bundle.json. There is no Pi server table to load.
    piConfig: {
      agentDir, piRunsMcp: commands => !disabled && piRunsMcp(commands),
      readPiEntries: () => ({ entries: new Map() }), parseEntry: () => undefined,
    },
  })
}
