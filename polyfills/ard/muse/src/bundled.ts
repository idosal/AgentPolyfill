import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readList } from '../../../events/core/src/bundle/settings'
import { defineFamily, runMuseBundle, type OwnerScope, type Service } from '../../../events/muse/src/bundle-host'
import { choicePermits } from '../../../events/muse/src/bundle-kit/policy'
import { hasMarkup } from '../../../server-cards/claude-code/mod/hooks/card'
import { shellWord, useMuseHost } from '../../../server-cards/muse/src/muse'
import { mergeScopes, scopedTools, type ScopedOptions } from '../../codex/src/scoped/tools'
import { version } from '../package.json'

const ard = defineFamily({
  id: 'ard', key: 'ard', label: 'ARD', full: 'ard-discovery', off: 'ARD_DISCOVERY_DISABLED',
  marker: 'mcp-ard-muse', askDefault: false,
  names: { copy: 'lib/ard', data: 'ard-discovery', claims: 'ard-claims' },
})
const discover = 'ard_copy_discover'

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

function serve(scopes: OwnerScope[]): Service {
  const members = scopes.map(({ state, ask, folder }) => ({
    state, ask, origins: readList(join(folder, 'bundle.json'), 'origins', 64),
  }))
  function tools() {
    const permitted = members.filter(member => choicePermits(member.state, member.ask))
    return scopedTools({ origins: mergeScopes(permitted).origins, hostName: 'Muse Code', addCommand })
  }
  return {
    instructions: 'Show the discovery results and any Muse add command as text for the person to review.',
    tools: () => tools().map(({ run, ...spec }) => spec),
    async call(name, args, meta) {
      const tool = tools().find(tool => tool.name === name)
      if (!tool) return { text: 'This ARD copy has no such tool.', isError: true }
      return tool.run(args, { meta, protocol: '2025-06-18', canElicit: false, elicit: async () => ({ action: 'cancel' }) })
    },
    close() {},
  }
}

const marker = JSON.parse(readFileSync(new URL('./version.json', import.meta.url), 'utf8'))
if (marker.name !== ard.marker || marker.version !== version) throw Error('ARD version.json does not match its launcher.')
useMuseHost()
if (/^(true|on|yes)$/i.test(process.env[ard.off] ?? '')) process.env[ard.off] = '1'
// The kit matches the approved executable by basename. The release marker identifies its contents.
await runMuseBundle({ ...ard, marker: 'ard-bundle.mjs' }, {
  executable: fileURLToPath(import.meta.url), version: marker.version, tools: [discover], listing: discover,
  description: owner => `Muse Code can look up the origins ${owner} lists and show the MCP servers they publish.`,
  serve,
})
