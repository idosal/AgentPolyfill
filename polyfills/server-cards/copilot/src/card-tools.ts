import { join } from 'node:path'
import { readList } from '../../../events/core/src/bundle/settings.ts'
import { mergeOrigins, scopedTools, type ScopedOptions } from '../../codex/src/scoped/tools'
import { SAFE_NAME } from './copilot'
import { useCopilotHost } from './host'

// The displayed command preserves literal header values, including Copilot's ${VAR} references.
const quote = (value: string) => process.platform === 'win32'
  ? "'" + value.replace(/['\u2018-\u201b]/gu, ch => "'" + ch) + "'"
  : "'" + value.replaceAll("'", "'\"'\"'") + "'"

const addCommand: ScopedOptions['addCommand'] = plan => {
  if (!SAFE_NAME.test(plan.name) || !/^https?:\/\//.test(plan.url) || !['http', 'sse'].includes(plan.transport)) return
  const names = plan.headers.map(h => h.name.toLowerCase())
  if (new Set(names).size !== names.length) return
  return ['copilot mcp add', '--transport=' + plan.transport,
    ...plan.headers.map(h => quote('--header=' + h.name + ': ' + h.value)), quote(plan.name), quote(plan.url)].join(' ')
}

export function cardTools(owners: readonly { folder: string }[], fetchImpl: typeof fetch = globalThis.fetch) {
  useCopilotHost()
  const origins = mergeOrigins(owners.map(owner => readList(join(owner.folder, 'bundle.json'), 'origins', 64)))
  return scopedTools({ origins, hostName: 'Copilot CLI', addCommand }, fetchImpl)
}
