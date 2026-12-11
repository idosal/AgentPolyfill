import { AsyncLocalStorage } from 'node:async_hooks'
import { realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { ExtensionAPI, ExtensionContext, ToolDefinition } from '@earendil-works/pi-coding-agent'
import { readList } from '../../../events/core/src/bundle/settings'
import { inventoryChannel } from '../../../events/pi/src/bundle-kit/family'
import { defineFamily, registerPiBundle, type OwnerScope } from '../../../events/pi/src/bundle-kit/index'
import { agentDir, piRunsMcp } from '../../../events/pi/src/pi-config'
import { hasMarkup } from '../../../server-cards/claude-code/mod/hooks/card'
import { usePiHost } from '../../../server-cards/pi/src/host'
import { askPerson, shownText } from '../../../server-cards/pi/src/tools'
import { mergeScopes, scopedTools, type ScopedOptions } from '../../claude-code/mod/hooks/scoped/tools'
import { ADD, DISCOVER, SEARCH, SEARCH_CHOICES } from './index'

const family = defineFamily({
  id: 'ard', key: 'ard', label: 'ARD', full: 'ard-discovery-pi',
  off: 'ARD_DISCOVERY_DISABLED', marker: 'mcp-ard-pi', askDefault: true,
  names: { copy: 'vendor/ard', choices: 'ard-discovery-pi-choices', state: 'ard-discovery-pi/bundled' },
})

function quote(value: string) {
  return process.platform === 'win32'
    ? "'" + value.replace(/['\u2018-\u201b]/gu, c => "'" + c) + "'"
    : "'" + value.replaceAll("'", "'\\''") + "'"
}

// Pi can add a checked HTTP remote with literal headers or environment references.
const addCommand: ScopedOptions['addCommand'] = plan => {
  if (plan.transport !== 'http' || plan.url.includes('${') || plan.name === '__proto__' || plan.name.startsWith('-')) return
  const args = ['pi mcp add', quote(plan.name), '--url', quote(plan.url)]
  const headers = new Set<string>()
  for (const { name, value } of plan.headers) {
    const key = name.toLowerCase()
    if (name === '__proto__' || headers.has(key) || value.startsWith('!') || hasMarkup(value)) return
    headers.add(key)
    args.push('--header', quote(name + '=' + value))
  }
  return args.join(' ')
}

function serve(owners: readonly OwnerScope[]) {
  usePiHost()
  const scope = mergeScopes(owners.map(owner => {
    const file = join(owner.copyFolder, 'bundle.json')
    return { origins: readList(file, 'origins', 64), registries: readList(file, 'registries', 3) }
  }))
  const group = new AbortController()
  const calls = new AsyncLocalStorage<AbortSignal>()
  const specs = scopedTools({ ...scope, hostName: 'Pi', addCommand }, (url, init) => {
    const call = calls.getStore() ?? group.signal
    const signal = init?.signal ? AbortSignal.any([call, init.signal]) : call
    return fetch(url, { ...init, signal })
  })
  const tools: ToolDefinition[] = specs.map(spec => ({
    // Pi scopes the family tool name as ard_<owner>_copy_search or ard_<owner>_copy_discover.
    name: spec.name.slice(family.key.length + 1),
    label: spec.name === 'ard_copy_search' ? 'Search ARD registry' : 'Discover MCP servers',
    description: spec.description, parameters: spec.inputSchema as never, annotations: spec.annotations,
    executionMode: 'sequential',
    async execute(_id, params, signal, _update, ctx) {
      const lifetime = signal ? AbortSignal.any([group.signal, signal]) : group.signal
      const result = await calls.run(lifetime, () => spec.run(params as Record<string, unknown>, async plan => {
        const answer = await askPerson(ctx, plan.question, SEARCH_CHOICES.yes, SEARCH_CHOICES.no, lifetime)
        return 'ok' in answer && !lifetime.aborted
      }))
      if (lifetime.aborted) return { content: [{ type: 'text', text: 'The ARD call was cancelled.' }], details: {}, isError: true }
      return { content: [{ type: 'text', text: shownText(result.text) }], details: {}, ...(result.isError ? { isError: true } : {}) }
    },
  }))
  return { tools, stop() {
    group.abort()
    calls.disable()
  } }
}

export default function bundled(pi: ExtensionAPI) {
  const entry = realpathSync(fileURLToPath(import.meta.url))
  const disabled = /^(true|on|yes)$/i.test(process.env[family.off] ?? '')
  registerPiBundle<ExtensionContext, ToolDefinition>(pi, entry, {
    family, toolNames: [DISCOVER, SEARCH, ADD], serve,
    explain: owner => `Pi can read the origins ${owner} lists. Each search asks you before sending your words to the listed registries.`,
    // ARD uses the author's destinations. There is no MCP server configuration to resolve.
    piConfig: { agentDir, piRunsMcp: commands => !disabled && piRunsMcp(commands),
      readPiEntries: () => ({ entries: new Map() }), parseEntry: () => undefined },
  })
  // The kit publishes this member's settings on the family inventory before election.
  // ARD fixes ask even when an author changes bundle.json by hand.
  pi.events.on(inventoryChannel(family), data => {
    const member = (data as { members: { folder: string; settings: { ask: boolean } }[] }).members.at(-1)
    if (member?.folder === dirname(entry)) member.settings.ask = true
  })
}
