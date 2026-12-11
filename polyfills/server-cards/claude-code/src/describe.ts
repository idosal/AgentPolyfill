// Node supplies the Fetch redirect mode and stream reader used by the scoped card checks.
import { join } from 'node:path'
import { readList } from '../../../events/core/src/bundle/settings'
import { createScopedDescribe, mergeOrigins, type ScopedOptions } from '../mod/hooks/scoped/describe'
import { scopedTools } from '../../codex/src/scoped/tools'

type Request = { folders: string[]; domain?: string }
async function answer({ folders, domain }: Request) {
  const options: ScopedOptions = {
    origins: mergeOrigins(folders.map(folder => readList(join(folder, 'bundle.json'), 'origins', 64))),
    hostName: 'Claude Code',
    addCommand: plan => plan.command,
  }
  if (domain === undefined) {
    return scopedTools(options).map(({ name, description, inputSchema }) => ({ name, description, inputSchema, isDeferred: false }))
  }
  const describe = createScopedDescribe(options)
  if (!describe) return { deny: 'This copy has no listed origins.' }
  const result = await describe(domain)
  return 'text' in result ? { result: result.text } : { deny: result.error }
}

let input = ''
for await (const chunk of process.stdin.setEncoding('utf8')) input += chunk
console.log(JSON.stringify(await answer(JSON.parse(input))))
