import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { App } from '../../../polyfills/tasks/codex/src/app.ts'
import { takeOverTasks } from '../../../polyfills/tasks/core/src/takeover.ts'
import { claimSessionOwner } from '../../../polyfills/tasks/core/src/owner.ts'
import { fingerprintOf } from '../../../polyfills/tasks/core/src/connection.ts'
import { takeOverWatches } from '../../../polyfills/events/core/src/bundle/watch-takeover.ts'
import { ProjectState } from '../../../polyfills/events/core/src/store.ts'

const put = (path, data) => {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  writeFileSync(path, JSON.stringify(data), { mode: 0o600 })
}
const read = path => JSON.parse(readFileSync(path, 'utf8'))
const cfg = { command: 'node', args: ['job.mjs'] }
const baseRecord = { server: 'queue', createdAt: '2026-01-01T00:00:00Z', fingerprint: fingerprintOf(cfg) }
const publisher = 'orchard@local'
function setup(t, host) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'handover-')))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const origins = new Map([['queue', publisher]])
  return { base, host, origins, allowed: () => true, bundled: join(base, 'bundled'), servers: { queue: cfg } }
}

for (const host of ['codex', 'pi']) {
  test(host + ' upgrades keep task handles, permissions and wake budget across a restart', t => {
    const o = setup(t, host)
    const id = randomUUID()
    const target = join(o.base, 'threads', id)
    const source = join(o.bundled, 'combined', 'threads', id)
    const task = { ...baseRecord, server: 'queue_2', id: 't-001234', taskId: 'remote-1', tool: 'slow', outcome: 'open' }
    const records = { tasks: [task, { ...task, id: 't-001235', fingerprint: 'changed' }], wakes: [5, 10] }
    const input = join(source, 'tasks.json'), output = join(target, 'tasks.json')
    put(input, records)
    put(output, { tasks: [], wakes: [5] })
    if (host === 'pi') put(join(source, 'publishers/scope.json'), { sources: { queue_2: JSON.stringify([publisher, 'queue']) } })
    else put(join(source, 'routing/publishers.json'), { groups: { combined: {
      members: [publisher], sources: { queue_2: { owner: publisher, name: 'queue' } }
    } } })
    const run = () => takeOverTasks({ ...o, table: { servers: o.servers, skipped: {} } }, id, target)
    const release = claimSessionOwner(source, { storeBase: o.bundled })
    assert.ok(release)
    run()
    release()
    o.allowed = () => false
    run()
    o.allowed = () => true
    o.origins.set('queue', 'other')
    run()
    o.origins.set('queue', publisher)
    o.servers.queue = { ...cfg, disabledTools: ['slow'] }
    run()
    assert.deepEqual(read(output).tasks, [])
    assert.deepEqual(read(input), records)
    o.servers.queue = cfg
    run()
    // Simulate interruption between destination commit and source cleanup.
    put(input, records)
    run()
    assert.deepEqual(read(output), { tasks: [{ ...task, server: 'queue' }], wakes: [5, 10] })
    assert.deepEqual(read(input).tasks, [records.tasks[1]])
  })

  test(host + ' upgrades preserve cursors, leave active owners and private relay bindings alone', t => {
    const o = setup(t, host)
    const id = randomUUID(), folder = host === 'pi' ? 'watches' : 'threads'
    const source = join(o.bundled, publisher, folder, id)
    const input = join(source, 'watches.json'), output = join(o.base, folder, id, 'watches.json')
    const watch = { ...baseRecord, id: 'w-live', event: 'job.progress', mode: 'poll', cursor: 'last', seen: ['old'] }
    const blocked = [{ ...watch, mode: 'webhook', id: 'w-relay' }, { ...watch, id: 'w-collision' }]
    put(input, { version: 1, watches: [watch, ...blocked] })
    put(output, { version: 1, watches: [{ ...blocked[1], server: 'other' }] })
    const held = new ProjectState(o.bundled, 'publisher', { dir: source })
    assert.ok(held.claim(id).owner)
    takeOverWatches(id, o)
    held.release()
    takeOverWatches(id, { ...o, allowed: () => false })
    takeOverWatches(id, { ...o, servers: { queue: { command: 'another' } } })
    assert.equal(read(output).watches.length, 1)
    takeOverWatches(id, o)
    takeOverWatches(id, o)
    assert.deepEqual(read(input).watches, blocked)
    assert.deepEqual(read(output).watches, [{ ...blocked[1], server: 'other' }, watch])
  })
}

test('Codex checks a fallback group again after the HTTP server becomes available', async t => {
  const o = setup(t, 'codex')
  const id = randomUUID(), group = 'group-' + 'f'.repeat(64)
  const config = { url: 'https://example.invalid/tasks' }
  const input = join(o.bundled, group, 'threads', id, 'tasks.json')
  const task = { ...baseRecord, id: 't-abcdef', taskId: 'remote-2', tool: 'slow',
    fingerprint: fingerprintOf(config), outcome: 'open' }
  put(input, { tasks: [task] })
  put(join(o.bundled, 'combined', 'threads', id, 'routing/publishers.json'), {
    groups: { [group]: { members: [publisher], sources: { queue: { owner: publisher, name: 'queue' } } } }
  })
  const table = { servers: {}, skipped: {} }
  const app = new App({ table, base: o.base, clientInfo: { name: 'test', version: '1' },
    wake: async () => ({ ok: true }), takeOver: (thread, dir) => takeOverTasks({ ...o, table }, thread, dir) })
  t.after(() => app.stop())
  const session = app.session(id)
  assert.deepEqual(session.store.all(), [])
  const scheduled = t.mock.method(session.runner, 'schedule', () => {})
  await app.addServers(table, { queue: config })
  await app.addServers(table, { queue: config, second: cfg })
  assert.deepEqual(session.store.all(), [task])
  assert.deepEqual(scheduled.mock.calls.map(c => c.arguments), [[task.id, 0]])
  assert.deepEqual(read(input).tasks, [])
})
