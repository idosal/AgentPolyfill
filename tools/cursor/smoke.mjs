// Run with "node smoke.mjs" at the root of the staged sample, including on another machine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { client } from './client.mjs'

const root = fileURLToPath(new URL('./plugins/ap-orchard-demo/', import.meta.url))
const source = 'orchard'
console.log('Runtime', process.version, process.platform, process.arch)
test('installed sample commands', async t => {
    for (const family of ['events', 'skills', 'tasks', 'files', 'ard', 'server-cards']) {
        await t.test(family, async step => {
            const { tools, call } = await client(step, root, family)
            let result
            if (family === 'events') {
                const [event] = await call('list_events', { source })
                const page = await call('read_events', { source, event: event.name })
                result = page.events[0].eventId
                assert.equal(result, 'e1')
            } else if (family === 'skills') {
                const [guide] = await call('discover_skills', { source })
                const request = await call('prepare_public_skill_read', { source, uri: guide.uri })
                result = (await call('read_public_skill', request)).instructions.trim()
                assert.match(result, /Plant in the spring/)
            } else if (family === 'tasks') {
                assert.deepEqual((await call('list_task_tools', { source })).map(t => t.name), ['harvest'])
                let job = await call('run_task', { source, tool: 'harvest', arguments: {} })
                for (let i = 0; i < 12 && job.status === 'working'; i++) {
                    await delay(200)
                    job = await call('check_task', { handle: job.handle })
                }
                result = job.result.content[0].text
                assert.equal(result, '19 apples')
            } else if (family === 'files') {
                result = await call('list_file_servers', {})
                assert.match(result, /orchard.*harvest/)
            } else {
                result = await call(tools[0].name, { domain: 'denied.example' }, true)
                assert.match(result, /does not list/)
            }
            console.log(family, tools.length, result)
        })
    }
})
