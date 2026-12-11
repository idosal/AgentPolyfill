import { hasMarkup } from '../../../server-cards/claude-code/mod/hooks/card'
import type { ScopedOptions } from '../../claude-code/mod/hooks/scoped/tools'

const quote = (value: string) => process.platform === 'win32'
  ? "'" + value.replace(/['\u2018-\u201b]/gu, c => "'" + c) + "'"
  : "'" + value.replaceAll("'", "'\\''") + "'"

// OpenCode expands {env:...} and {file:...} in config values. Only the planner can introduce a reference.
export const addCommand: ScopedOptions['addCommand'] = plan => {
  if (plan.transport !== 'http' || plan.name === '__proto__' || plan.name.startsWith('-')) return
  const variables = new Set(plan.envVars.map(v => v.name))
  function configValue(value: string) {
    for (const ref of value.matchAll(/\$\{([A-Z0-9_]+)\}|[{}]/g)) if (!variables.has(ref[1])) return
    return value.replace(/\$\{([A-Z0-9_]+)\}/g, '{env:$1}')
  }
  const url = configValue(plan.url)
  if (!url) return
  const args = ['opencode mcp add', quote(plan.name), '--url', quote(url)]
  const headers = new Set<string>()
  for (const { name, value } of plan.headers) {
    const header = configValue(value)
    if (header === undefined || headers.has(name.toLowerCase()) || name === '__proto__' || hasMarkup(name) || hasMarkup(value)) return
    headers.add(name.toLowerCase())
    args.push('--header', quote(name + '=' + header))
  }
  return args.join(' ')
}
