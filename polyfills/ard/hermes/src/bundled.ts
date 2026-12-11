import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { pinnedFetch, shownText, useHermesHost } from '../../../../tools/hermes/card_client'
import { readList } from '../../../events/core/src/bundle/settings'
import { mergeScopes, prepareScopedSearch, scopedTools, type ScopedOptions } from '../../claude-code/mod/hooks/scoped/tools'

const quote = (value: string) => process.platform === 'win32'
  ? "'" + value.replace(/['\u2018-\u201b]/gu, c => "'" + c) + "'"
  : "'" + value.replaceAll("'", "'\\''") + "'"

const addCommand: ScopedOptions['addCommand'] = plan => {
  if (plan.headers.length) return undefined
  return `hermes mcp add ${quote(plan.name)} --url ${quote(plan.url)}`
}

async function main() {
  useHermesHost()
  // Only the native registration supplies the participating folders and the approved plan.
  const { folders, args, approved } = JSON.parse(readFileSync(0, 'utf8'))
  const scope = mergeScopes(folders.map((folder: string) => {
    const file = join(folder, 'bundle.json')
    return { origins: readList(file, 'origins', 64), registries: readList(file, 'registries', 3) }
  }))
  const operation = process.argv[2]
  if (operation === 'prepare') return prepareScopedSearch(args, scope.registries)
  const tools = scopedTools({ ...scope, hostName: 'Hermes', addCommand }, pinnedFetch())
  if (operation === 'schemas') {
    return tools.map(t => ({ name: t.name, description: t.description, parameters: t.inputSchema }))
  }
  const tool = tools.find(t => t.name === operation)
  if (!tool) return { error: 'The participating plugins do not list a destination for this tool.' }
  const result = await tool.run(args, async current => isDeepStrictEqual(approved, current))
  return result.isError ? { error: shownText(result.text) } : { result: shownText(result.text) }
}

process.stdout.write(JSON.stringify(await main()))
