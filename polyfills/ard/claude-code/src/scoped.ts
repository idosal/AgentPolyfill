// Node's Fetch exposes redirect status and streams for the read-only card and registry clients.
import { join } from 'node:path'
import { readList } from '../../../events/core/src/bundle/settings'
import { mergeScopes, prepareScopedSearch, scopedTools } from '../mod/hooks/scoped/tools'

type Request = {
  folders: string[]
  action: 'tools' | 'prepare' | 'run'
  tool?: string
  args?: Record<string, unknown>
  approvedQuestion?: string
}

async function answer({ folders, action, tool, args = {}, approvedQuestion }: Request) {
  const scope = mergeScopes(folders.map(folder => {
    const file = join(folder, 'bundle.json')
    return { origins: readList(file, 'origins', 64), registries: readList(file, 'registries', 3) }
  }))
  if (action === 'prepare') return prepareScopedSearch(args, scope.registries)
  const tools = scopedTools({ ...scope, hostName: 'Claude Code', addCommand: plan => plan.command })
  if (action === 'tools') {
    return tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema, isDeferred: false }))
  }
  const selected = tools.find(t => t.name === tool)
  if (!selected || action !== 'run') return { deny: 'This copy has no declarations for that tool.' }
  // Re-read the lists at execution. The question binds the exact normalized query and destination list.
  const result = await selected.run(args, async plan => plan.question === approvedQuestion)
  return result.isError ? { deny: result.text } : { result: result.text }
}

let input = ''
for await (const chunk of process.stdin.setEncoding('utf8')) input += chunk
console.log(JSON.stringify(await answer(JSON.parse(input))))
