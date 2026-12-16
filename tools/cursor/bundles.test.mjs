import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { client } from './client.mjs'
import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const examples = fileURLToPath(new URL('../../examples/plugin-with-polyfill/', import.meta.url))
const json = path => JSON.parse(readFileSync(path))
const write = (path, data) => writeFileSync(path, JSON.stringify(data, null, 2) + '\n')
function plugin(t) {
    const base = mkdtempSync(join(tmpdir(), 'ap-cursor-'))
    t.after(() => rmSync(base, { recursive: true, force: true }))
    const path = join(base, 'publisher')
    cpSync(join(examples, 'cursor'), path, { recursive: true })
    const run = (...args) => execFileSync(process.execPath, [join(examples, 'add-polyfill.cjs'),
        ...args, '--plugin', path], { encoding: 'utf8', stdio: 'pipe', timeout: 30000 })
    return { path, base, run, file: join(path, '.mcp.json') }
}

test('one shared registration, automatic discovery, relocation and exact removal', t => {
    const p = plugin(t)
    const initial = readFileSync(p.file, 'utf8')
    const auto = ['add', '--host', 'grok-bot,cursor', '--auto', '--task-tool', 'orchard:harvest']
    p.run(...auto)
    assert.equal(Object.keys(json(p.file).mcpServers).length, 5)
    assert.doesNotMatch(p.run(...auto), / \/ ap-ap-orchard/)
    p.run('add', 'ard@cursor', 'server-cards@grok-bot', '--origin', 'https://example.org')
    const saved = readFileSync(p.file, 'utf8')
    p.run('update', '--host', 'grok-bot')
    assert.equal(readFileSync(p.file, 'utf8'), saved)
    assert.equal(Object.keys(json(p.file).mcpServers).length, 7)
    p.run('remove', 'all', '--host', 'cursor')
    assert.equal(readFileSync(p.file, 'utf8'), initial)
})

test('discovery, single-use verified guide read, and refusing a changed server', async t => {
    const p = plugin(t)
    p.run('add', 'skills@grok-bot')
    const dir = join(p.base, 'installed copy')
    renameSync(p.path, dir)
    const { call } = await client(t, dir, 'skills')
    const source = 'orchard'
    await call('discover_skills', { source: 'another' }, true)
    const [guide] = await call('discover_skills', { source })
    const claim = await call('prepare_public_skill_read', { source, uri: guide.uri })
    assert.match((await call('read_public_skill', claim)).instructions, /Plant in the spring/)
    await call('read_public_skill', claim, true)
    const file = join(dir, '.mcp.json')
    const config = json(file)
    config.mcpServers.orchard = { url: 'https://other.example' }
    write(file, config)
    await call('discover_skills', { source }, true)
    assert.deepEqual((await client(t, dir, 'skills')).tools, [])
})

test('an allowlisted job completes, its handle cannot cross processes, other jobs stay blocked', async t => {
    const p = plugin(t)
    p.run('add', 'tasks', '--task-tool', 'orchard:harvest')
    const { call } = await client(t, p.path, 'tasks')
    const source = 'orchard'
    assert.deepEqual((await call('list_task_tools', { source })).map(t => t.name), ['harvest'])
    await call('run_task', { source, tool: 'preview', arguments: {} }, true)
    const job = await call('run_task', { source, tool: 'harvest', arguments: {} })
    assert.equal(job.status, 'working')
    const other = await client(t, p.path, 'tasks')
    await other.call('check_task', { handle: job.handle }, true)
    await delay(300)
    const done = await call('check_task', { handle: job.handle })
    assert.equal(done.status, 'completed')
    assert.equal(done.result.content[0].text, '19 apples')
})

test('polling resumes from the returned cursor and rejects unknown events', async t => {
    const p = plugin(t)
    p.run('add', 'events@cursor')
    const { call } = await client(t, p.path, 'events')
    const source = 'orchard'
    const [event] = await call('list_events', { source })
    await call('read_events', { source, event: 'unknown' }, true)
    const page = await call('read_events', { source, event: event.name })
    assert.equal(page.events[0].data.apples, 19)
    assert.deepEqual((await call('read_events', { source, event: event.name, cursor: page.cursor })).events, [])
})

test('files respect refusal and discovery tools refuse other origins', async t => {
    const p = plugin(t)
    p.run('add', 'files', 'server-cards', 'ard', '--origin', 'https://example.org')
    const { call } = await client(t, p.path, 'files')
    assert.match(await call('list_file_servers', {}), /orchard.*harvest/)
    const refused = await call('call_file_tool', { server: 'orchard', tool: 'preview', arguments: {} })
    assert.match(refused, /tool was not called/)
    for (const family of ['ard', 'server-cards']) {
        const c = await client(t, p.path, family)
        assert.match(await c.call(c.tools[0].name, { domain: 'denied.example' }, true), /does not list/)
    }
})

test('reject collisions and unsupported servers before any writes', t => {
    const p = plugin(t)
    const name = 'ap-ap-orchard-demo-skills'
    const config = json(p.file)
    config.mcpServers[name] = { url: 'https://other.example/mcp' }
    write(p.file, config)
    assert.throws(() => p.run('add', 'tasks', 'skills'), /in use/)
    assert.deepEqual(json(p.file), config)
    write(p.file, { mcpServers: { private: { url: 'https://source.example/mcp', headers: { Authorization: 'secret' } } } })
    assert.throws(() => p.run('add', 'skills'), /No eligible/)
    assert.throws(() => p.run('add', 'skills', '--offer'), /bundling only/)
    assert.throws(() => p.run('add', 'skills', '--ask'), /host tool approval/)
})

test('job permissions stay with the original publisher when a label is reused', t => {
    const p = plugin(t)
    const settings = () => json(join(p.path, 'lib/agentpolyfill/tasks/bundle.json'))
    p.run('add', 'tasks', '--task-tool', 'orchard:harvest')
    p.run('update')
    assert.deepEqual(settings().tools, { orchard: ['harvest'] })
    const config = json(p.file)
    config.mcpServers.orchard = { url: 'https://other.example/mcp' }
    write(p.file, config)
    p.run('update')
    assert.deepEqual(settings().tools, {})
    p.run('add', 'tasks', '--task-tool', 'orchard:preview')
    assert.deepEqual(settings().tools, { orchard: ['preview'] })
})

test('custom MCP files and inline declarations round-trip independently of other hosts', t => {
    for (const inline of [true, false]) {
        const p = plugin(t)
        const file = join(p.path, '.cursor-plugin/plugin.json')
        const manifest = json(file)
        const original = json(p.file)
        const target = inline ? file : join(p.path, 'cursor.json')
        if (!inline) write(target, original)
        manifest.mcpServers = inline ? original.mcpServers : 'cursor.json'
        write(file, manifest)
        p.run('add', 'events@cursor', 'skills@grok-bot')
        assert.equal(Object.keys(json(target).mcpServers).length, 3)
        p.run('check')
        p.run('remove', 'all')
        assert.deepEqual(json(file), manifest)
        assert.deepEqual(json(p.file), original)
        if (!inline) assert.deepEqual(json(target), original)
    }
})

test('the installed discovery tools resolve cards on their declared origin only', async t => {
    const p = plugin(t)
    p.run('add', 'ard', 'server-cards', '--origin', 'https://example.org')
    for (const family of ['ard', 'server-cards']) {
        const filename = family === 'ard' ? 'ard.json' : 'ai-catalog.json'
        const preload = join(p.base, family + '.mjs')
        writeFileSync(preload, `
            globalThis.fetch = async input => {
                const url = new URL(input.url ?? input)
                if (url.origin !== 'https://example.org') throw Error('Unexpected origin')
                if (url.pathname !== '/.well-known/${filename}') return new Response(null, { status: 404 })
                const card = { $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
                    name: 'orchard/docs', version: '1.0', description: 'Orchard guide.',
                    remotes: [{ type: 'streamable-http', url: 'https://example.org/orchard' }] }
                return Response.json({ specVersion: '1.0', entries: [
                    { identifier: 'guide', type: 'application/mcp-server-card+json', data: card }
                ] })
            }
        `)
        const c = await client(t, p.path, family, preload)
        const result = await c.call(c.tools[0].name, { domain: 'example.org' })
        assert.match(result, /https:\/\/example\.org\/orchard/)
        assert.doesNotMatch(result, /undefined|codex mcp add/)
    }
})
