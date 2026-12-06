import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pinnedFetch, useHermesHost } from '../../../../tools/hermes/card_client'
import { readList } from '../../../events/core/src/bundle/settings'
import { createScopedDescribe } from '../../claude-code/mod/hooks/scoped/describe'
import { mergeOrigins, scopedTools, type ScopedOptions } from '../../codex/src/scoped/tools'

const quote = (value: string) => process.platform === 'win32'
  ? "'" + value.replace(/['\u2018-\u201b]/gu, c => "'" + c) + "'"
  : "'" + value.replaceAll("'", "'\\''") + "'"

const addCommand: ScopedOptions['addCommand'] = plan => {
  // Hermes negotiates HTTP or SSE from --url. Its CLI cannot set arbitrary headers.
  if (plan.headers.length) return undefined
  return `hermes mcp add ${quote(plan.name)} --url ${quote(plan.url)}`
}

async function main() {
  useHermesHost()
  // Only the native registration supplies folders. The tool accepts a domain.
  const { folders, domain } = JSON.parse(readFileSync(0, 'utf8'))
  const origins = mergeOrigins(folders.map((folder: string) => readList(join(folder, 'bundle.json'), 'origins', 64)))
  const options = { origins, hostName: 'Hermes', addCommand }
  if (process.argv[2] === 'schema') {
    const [tool] = scopedTools(options)
    return tool ? { name: tool.name, description: tool.description, parameters: tool.inputSchema } : null
  }
  if (process.argv[2] !== 'describe') throw Error('Unknown operation.')
  const describe = createScopedDescribe(options, pinnedFetch())
  if (!describe) return { error: 'The participating plugins list no origins.' }
  const result = await describe(typeof domain === 'string' ? domain : '')
  return 'error' in result ? { error: result.error } : { result: result.text }
}

process.stdout.write(JSON.stringify(await main()))
