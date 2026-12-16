import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { taskService } from '../../polyfills/tasks/muse/src/bundle-service'
import { serve, type Tool } from '../../polyfills/server-cards/codex/src/mcp'
import { folder, owner, publishers, root, settings, version } from './scope'

const base = mkdtempSync(join(tmpdir(), 'agentpolyfill-tasks-'))
const servers = () => Object.fromEntries(Object.entries(publishers()).map(([label, cfg]) => ['plugin:' + owner + ':' + label, cfg]))
const service = taskService([{ owner, id: owner, root, folder, dataDir: base, state: base,
    servers: servers(), ask: false }], randomUUID(), base, version,
    () => {
        const active = servers()
        return new Map([[owner, { servers: active, skipped: {}, pluginNames: Object.keys(active) }]])
    })
const allowed = (label: unknown, name: unknown) => {
    const tools = settings.tools
    return typeof label === 'string' && typeof name === 'string' && tools && Object.hasOwn(tools, label) &&
        Array.isArray(tools[label]) && tools[label].includes(name)
}
const tools: Tool[] = service.tools().filter(t =>
    ['list_task_tools', 'run_task', 'check_task', 'cancel_task'].includes(t.name)).map(spec => ({
    ...spec,
    async run(args) {
        if (spec.name === 'run_task' && !allowed(args.source, args.tool)) {
            return { isError: true, text: 'This plugin has not enabled that job on this publisher.' }
        }
        const result = await service.call(spec.name, args)
        if (spec.name !== 'list_task_tools' || result.isError) return result
        const jobs = JSON.parse(result.text).filter((tool: { name: string }) => allowed(args.source, tool.name))
        return { text: JSON.stringify(jobs) }
    }
}))
serve({ name: owner + '-tasks', version, tools: Object.keys(servers()).length ? tools : [] })
let closing = false
async function close() {
    if (closing) return
    closing = true
    try { await service.close() } finally { rmSync(base, { recursive: true, force: true }) }
}
process.stdin.once('end', close)
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => void close().finally(() => process.exit()))
