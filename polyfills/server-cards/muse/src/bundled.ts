import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readList } from '../../../events/core/src/bundle/settings'
import { defineFamily, runMuseBundle, type OwnerScope, type Service } from '../../../events/muse/src/bundle-host'
import { choicePermits } from '../../../events/muse/src/bundle-kit/policy'
import { hasMarkup } from '../../claude-code/mod/hooks/card'
import { createScopedDescribe } from '../../claude-code/mod/hooks/scoped/describe'
import { mergeOrigins, scopedTools, type ScopedOptions } from '../../codex/src/scoped/tools'
import { shellWord, useMuseHost } from './muse'
import { version } from '../package.json'

const cards = defineFamily({
  id: 'server-cards', key: 'cards', label: 'Server Cards', full: 'mcp-server-cards',
  off: 'MCP_SERVER_CARDS_DISABLED', marker: 'mcp-cards-muse', askDefault: false,
  names: { copy: 'lib/server-cards', data: 'mcp-server-cards', claims: 'cards-claims' },
})

// Muse accepts streamable HTTP, literal headers, whole environment references and bearer-token variables.
const addCommand: ScopedOptions['addCommand'] = plan => {
  if (plan.transport !== 'http' || plan.url.includes('${')) return
  const args = ['muse', 'mcp', 'add', plan.name, '--url', plan.url]
  const seen = new Set<string>()
  for (const { name, value } of plan.headers) {
    const lower = name.toLowerCase()
    if (seen.has(lower) || hasMarkup(name) || hasMarkup(value)) return
    seen.add(lower)
    const bearer = lower === 'authorization' && /^Bearer \$\{([A-Z0-9_]+)\}$/.exec(value)
    if (bearer) args.push('--bearer-token-env-var', bearer[1])
    else {
      if (value.includes('${') && !/^\$\{[A-Z0-9_]+\}$/.test(value)) return
      args.push('-H', name + ': ' + value)
    }
  }
  return args.map(shellWord).join(' ')
}

const tool = 'cards_discover_mcp_servers'

function serve(scopes: OwnerScope[]): Service {
  const members = scopes.map(({ state, ask, folder }) => ({ state, ask, origins: readList(join(folder, 'bundle.json'), 'origins', 64) }))
  const scope = (): ScopedOptions => ({
    origins: mergeOrigins(members.filter(m => choicePermits(m.state, m.ask)).map(m => m.origins)),
    hostName: 'Muse Code', addCommand,
  })
  return {
    instructions: 'Describe a Server Card on a listed origin and show its add command for the person to review and run.',
    tools: () => scopedTools(scope()).map(({ run, ...spec }) => spec),
    async call(name, args) {
      const describe = name === tool && createScopedDescribe(scope())
      if (!describe) return { text: 'This copy has no such tool.', isError: true }
      const result = await describe(typeof args.domain === 'string' ? args.domain : '')
      return 'text' in result ? { text: result.text } : { text: result.error, isError: true }
    },
    close() {},
  }
}

const marker = JSON.parse(readFileSync(new URL('./version.json', import.meta.url), 'utf8'))
if (marker.name !== cards.marker || marker.version !== version) throw Error('Server Cards version.json does not match its launcher.')
useMuseHost()
// The Muse kit identifies a capability by the basename of its approved executable.
await runMuseBundle({ ...cards, marker: 'cards-bundle.mjs' }, {
  executable: fileURLToPath(import.meta.url), version: marker.version, tools: [tool], listing: tool,
  description: owner => `Muse Code can look up public Server Cards on the origins ${owner} lists and show their add commands.`,
  serve,
})
