import { join } from 'node:path'
import { readList } from '../../../events/core/src/bundle/settings.ts'
import { defineFamily } from '../../../events/opencode/src/bundle-kit/index.ts'
import { mergeScopes } from '../../claude-code/mod/hooks/scoped/lists'

export const family = defineFamily({
  id: 'ard', key: 'ard', label: 'ARD', full: 'ard-discovery',
  off: 'ARD_DISCOVERY_DISABLED', marker: 'mcp-ard-opencode', askDefault: true,
  names: { copy: 'vendor/ard', state: 'mcp-ard/bundled', choices: 'choices', owners: 'owners' },
})

export const options = (moduleUrl: string) => ({
  moduleUrl,
  explain: (owner: string) => `OpenCode can look up the origins ${owner} lists. Each search asks before sending your words to the listed registries.`,
})

export function declarations({ folder }: { folder?: string }) {
  if (!folder) return {}
  const file = join(folder, 'bundle.json')
  return { origins: readList(file, 'origins', 64), registries: readList(file, 'registries', 3) }
}

export function hasDestinations(folder: string) {
  const scope = mergeScopes([declarations({ folder })])
  return scope.origins.values.length > 0 || scope.registries.length > 0
}

// The full adapter also accepts these spellings of its global switch.
export const disabled = () => /^(true|on|yes)$/i.test(process.env[family.off] ?? '')
