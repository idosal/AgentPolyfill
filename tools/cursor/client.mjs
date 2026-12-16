import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const json = path => JSON.parse(readFileSync(path))
// Run the exact commands from the relocated plugin. No host configuration or credentials.
export async function client(t, path, family, preload) {
    const owner = json(join(path, '.cursor-plugin/plugin.json')).name
    const spec = json(join(path, '.mcp.json')).mcpServers['ap-' + owner + '-' + family]
    assert.equal(spec.command, 'node')
    const args = spec.args.map(arg => arg.replace('${CLAUDE_PLUGIN_ROOT}', path))
    if (preload) args.unshift('--import', preload)
    const child = spawn(process.execPath, args, {
        cwd: tmpdir(), env: { HOME: path, PATH: process.env.PATH }, stdio: 'pipe'
    })
    const exit = once(child, 'close')
    const timer = setTimeout(() => child.kill('SIGKILL'), 15000)
    t.after(async () => {
        child.stdin.end()
        await exit
        clearTimeout(timer)
    })
    let stderr = '', id = 0
    child.stderr.on('data', data => { stderr = (stderr + data).slice(-1000) })
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
    const send = msg => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n')
    async function rpc(method, params) {
        send({ id: ++id, method, params })
        for (;;) {
            const line = await lines.next()
            assert.equal(line.done, false, stderr)
            const m = JSON.parse(line.value)
            if (m.method === 'elicitation/create') {
                send({ id: m.id, result: { action: 'decline' } })
                continue
            }
            if (m.id !== id) continue
            assert.equal(m.error, undefined, JSON.stringify(m.error))
            return m.result
        }
    }
    await rpc('initialize', { clientInfo: { name: 'test', version: '1' }, capabilities: { elicitation: { form: {} } }, protocolVersion: '2025-11-25' })
    send({ method: 'notifications/initialized' })
    const { tools } = await rpc('tools/list', {})
    async function call(name, args, failure = false) {
        const response = await rpc('tools/call', { name, arguments: args })
        const text = response.content[0].text
        assert.equal(Boolean(response.isError), failure, name + ' ' + text)
        try { return JSON.parse(text) } catch { return text }
    }
    return { call, tools }
}
