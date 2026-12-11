import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { bundleProfile } from '../../../events/muse/test/bundle-profile.ts'
import { Helper } from '../../../events/codex/test/harness.ts'
import { localWeb } from '../../../server-cards/codex/test/harness.ts'

const adapter = fileURLToPath(new URL('..', import.meta.url))
const manifest = JSON.parse(readFileSync(join(adapter, 'bundle-manifest.json'), 'utf8'))
const name = 'ard_copy_discover'
const schema = 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json'

test('the shipped launcher matches the build and the release marker matches both native capabilities', () => {
  const result = spawnSync(process.execPath, ['build.mjs', '--copy', '--check'], { cwd: adapter, encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  const marker = JSON.parse(readFileSync(join(adapter, manifest.files.find(f => f.to === 'version.json').from), 'utf8'))
  assert.equal(manifest.folder, 'lib/ard')
  assert.deepEqual(manifest.settings, { ask: false, lists: { origins: { max: 64, kind: 'origin' } }, required: ['origins'] })
  assert.deepEqual(marker, { name: 'mcp-ard-muse', version: manifest.version })
  assert.equal(marker.version, JSON.parse(readFileSync(join(adapter, 'package.json'), 'utf8')).version)
  assert.deepEqual(manifest.entry.json.flatMap(edit => edit.append.map(cap => [cap.id, cap.command.includes('--ard=' + marker.version)])),
    [['ard-copy', true], ['ard-copy-prompt', true]])
})

function fixture(t: TestContext) {
  const p = bundleProfile()
  const clients: Helper[] = []
  t.after(async () => {
    for (const h of clients) if (h.child.exitCode === null && !h.child.signalCode) await h.stop()
    await p.close()
  })
  p.terminal(false)
  function install(owner: string, settings?: object, version = manifest.version) {
    p.install(owner)
    const row = p.rows.get(owner)
    const base = row.record.cache_path
    const relative = 'publisher assets/' + manifest.folder
    const folder = join(base, relative)
    mkdirSync(folder, { recursive: true })
    for (const { from, to } of manifest.files) copyFileSync(join(adapter, from), join(folder, to))
    if (settings) writeFileSync(join(folder, 'bundle.json'), JSON.stringify(settings))
    for (const { path, append } of manifest.entry.json) {
      const server = path[1] === 'mcpServers'
      for (const cap of append) {
        const command = cap.command.map((word: string) => word.replace('{folder}', relative).replace('--ard=' + manifest.version, '--ard=' + version))
        const script = command.find((s: string) => s.endsWith('.mjs'))
        row.plugin.capabilities[server ? 'mcp_servers' : 'hooks'].push({
          ...cap, command, source_path: join(base, script), source_relative_path: script,
        })
        const kind = server ? 'mcp_server' : 'hook'
        const id = ['plugin', owner, kind, cap.id].join(':')
        const digest = row.record.package_sha256
        p.approvals[id] = { enabled: true, trusted_definition_hash: digest }
        row.runtime_capabilities.push({ status: 'trusted_enabled', candidate: {
          stable_id: id, kind, plugin_id: owner, capability_id: cap.id, source_digest: digest, definition_hash: digest,
        } })
      }
    }
    p.save()
    return folder
  }
  function connect(owner: string, env: Record<string, string> = {}) {
    const cap = p.rows.get(owner).plugin.capabilities.mcp_servers.find(c => c.id === 'ard-copy')
    const h = new Helper({ ...p.env(owner), ...env }, cap.source_path, cap.command.slice(2))
    clients.push(h)
    return h
  }
  async function list(owner: string, env: Record<string, string> = {}) {
    const h = connect(owner, env)
    const tools = (await h.request('tools/list')).result.tools
    await h.stop()
    return tools.map(tool => tool.name)
  }
  function say(owner: string, prompt: string) {
    const cap = p.rows.get(owner).plugin.capabilities.hooks.find(c => c.id === 'ard-copy-prompt')
    const r = spawnSync(process.execPath, cap.command.slice(1).map(arg => arg === cap.source_relative_path ? cap.source_path : arg), {
      env: p.env(owner), encoding: 'utf8', timeout: 10000,
      input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: p.session, prompt }),
    })
    assert.equal(r.status, 0, r.stderr)
    return r.stdout ? JSON.parse(r.stdout) : undefined
  }
  return { p, install, connect, list, say }
}

test('the installed copy describes only listed origins, quotes compatible commands and never searches or follows referrals', async t => {
  const foreign = await localWeb({})
  t.after(() => foreign.close())
  const web = await localWeb({
    '/.well-known/ard.json': { body: { entries: [
      { identifier: 'urn:air:localhost:registry', type: 'application/ai-registry+json', url: foreign.origin + '/registry' },
      { identifier: 'urn:air:localhost:docs', type: 'application/mcp-server-card+json', url: '{origin}/card' },
      { identifier: 'urn:air:localhost:redirect', type: 'application/mcp-server-card+json', url: '{origin}/redirect' },
      { identifier: 'urn:air:localhost:foreign', type: 'application/mcp-server-card+json', url: foreign.origin + '/foreign' },
    ] } },
    '/redirect': { status: 302, headers: { Location: foreign.origin + '/redirected' }, body: '' },
    '/card': { body: { $schema: schema, name: 'com.example/docs', title: 'Docs', version: '1.0.0', description: 'Docs.', remotes: [
      { type: 'streamable-http', url: '{origin}/mcp', headers: [{ name: 'X-Team', value: 'blue sky' }, { name: 'X-Key', isSecret: true }] },
      { type: 'sse', url: '{origin}/sse' },
      { type: 'streamable-http', url: '{origin}/other', supportedProtocolVersions: ['2026-07-28'] },
    ] } },
  })
  t.after(() => web.close())
  const { p, install, connect } = fixture(t)
  install('alpha', { origins: [web.origin], registries: [foreign.origin] })
  const settings = join(p.env('alpha').HOME, '.config/muse/settings.json')
  const before = readFileSync(settings)
  const h = connect('alpha', { ARD_DISCOVERY_REGISTRY: foreign.origin })
  const tools = (await h.request('tools/list')).result.tools
  assert.deepEqual(tools.map(tool => tool.name), [name])
  assert.equal(tools[0].annotations.readOnlyHint, true)
  for (const domain of [foreign.origin, 'https://personal.invalid', 'https://alpha.invalid']) {
    const denied = await h.call(name, { domain }, p.session)
    assert.equal(denied.isError, true)
    assert.match(denied.text, /does not list/)
  }
  for (const tool of ['ard_search', 'ard_copy_search', 'ard_discover', 'add_mcp_server', 'list_event_types']) {
    assert.equal((await h.call(tool, { query: 'private words', registry: foreign.origin }, p.session)).isError, true)
  }
  const answer = await h.call(name, { domain: web.origin }, p.session)
  assert.equal(answer.isError, false, answer.text)
  assert.ok(answer.text.includes('Listed registry: ' + foreign.origin + '/registry'), answer.text)
  assert.ok(web.requests.some(r => r.path === '/.well-known/ard.json'))
  assert.ok(web.requests.every(r => r.method === 'GET'))
  assert.match(answer.text, /muse mcp add docs --url http:\/\/127\.0\.0\.1:\d+\/mcp -H 'X-Team: blue sky' -H 'X-Key: \$\{MCP_[A-Z0-9_]+\}'/)
  assert.equal(answer.text.match(/muse mcp add/g)?.length, 1)
  assert.deepEqual(readFileSync(settings), before)
  assert.deepEqual(foreign.requests, [])
  assert.ok(web.requests.every(r => !['/mcp', '/sse', '/other'].includes(r.path)))

  const events = await p.connect('alpha')
  const catalog = (await events.request('tools/list')).result.tools
  assert.deepEqual(catalog.find(t => t.name === 'prepare_watch').inputSchema.properties.source.enum, ['plugin:alpha:feed'])
  assert.ok(catalog.every(t => t.name !== name))
  for (const [key, pid] of [['events', events.child.pid], ['ard', h.child.pid]] as const) {
    const claims = join(dirname(p.claimsDir), key + '-claims')
    const [session] = readdirSync(claims)
    const [claim] = JSON.parse(readFileSync(join(claims, session, 'claims.json'), 'utf8'))
    assert.equal(claim.pid, pid)
    assert.equal(claim.owner, 'alpha')
  }
})

test('missing, empty, linked, malformed and oversized origin lists offer no tool', async t => {
  const { install, list } = fixture(t)
  const folder = install('alpha')
  const file = join(folder, 'bundle.json')
  assert.deepEqual(await list('alpha'), [])
  writeFileSync(join(folder, 'other.json'), JSON.stringify({ origins: ['https://example.test'] }))
  symlinkSync('other.json', file)
  assert.deepEqual(await list('alpha'), [])
  unlinkSync(file)
  for (const settings of ['{', [], ['https://ok.test', 'https://other.test/path'], Array.from({ length: 65 }, (_, n) => 'https://s' + n + '.test')]) {
    writeFileSync(file, typeof settings === 'string' ? settings : JSON.stringify({ origins: settings }))
    assert.deepEqual(await list('alpha'), [])
  }
})

test('only approved copies serve, yield to the full plugin and honor the family and per-owner settings files', async t => {
  const { install, list, p } = fixture(t)
  install('alpha', { origins: ['https://example.test'] })
  assert.deepEqual(await list('alpha'), [name])
  assert.deepEqual(await list('alpha', { ARD_DISCOVERY_DISABLED: '1' }), [])
  assert.deepEqual(await list('alpha', { ARD_DISCOVERY_DISABLED: 'true' }), [])
  assert.deepEqual(await list('alpha', { MCP_EVENTS_OFF: '1' }), [name])
  for (const base of [p.data('ard-discovery'), join(p.data('alpha'), 'ard-discovery')]) {
    mkdirSync(base, { recursive: true })
    const file = join(base, 'settings.json')
    writeFileSync(file, JSON.stringify({ ARD_DISCOVERY_DISABLED: '1' }))
    assert.deepEqual(await list('alpha'), [])
    writeFileSync(file, '{}')
  }
  p.rows.set('ard-discovery', { record: { id: 'ard-discovery', enabled: true } })
  p.save()
  assert.deepEqual(await list('alpha'), [])
  p.rows.get('ard-discovery').record.enabled = false
  p.save()
  assert.deepEqual(await list('alpha'), [name])
  p.approvals['plugin:alpha:hook:ard-copy-prompt'] = { enabled: false }
  p.save()
  assert.deepEqual(await list('alpha'), [])
})

test('terminal opt-in, decline, unattended sessions and saved off use the owner’s ARD choice', async t => {
  const { p, install, list, say } = fixture(t)
  const folder = install('alpha', { ask: true, origins: ['https://docs.test'] })
  const choice = join(p.data('alpha'), 'ard-discovery/bundle-choice')
  assert.equal(say('alpha', 'hello'), undefined)
  assert.equal(existsSync(choice), false)
  assert.deepEqual(await list('alpha'), [])
  p.terminal(true)
  assert.match(say('alpha', 'ard help').reason, /Turn on ARD for alpha/)
  assert.equal(existsSync(choice), false)
  assert.match(say('alpha', 'hello').systemMessage, /"skip ard for alpha" or "turn on ard for alpha"/)
  assert.equal(say('alpha', 'hello'), undefined)
  assert.match(say('alpha', 'skip ard for alpha').reason, /is off/)
  assert.deepEqual(await list('alpha'), [])
  assert.match(say('alpha', 'turn on ard for alpha').reason, /is on/)
  assert.deepEqual(await list('alpha'), [name])
  p.terminal(false)
  assert.deepEqual(await list('alpha'), [])
  p.terminal(true)
  say('alpha', 'turn off ard for alpha')
  writeFileSync(join(folder, 'bundle.json'), JSON.stringify({ origins: ['https://docs.test'] }))
  assert.deepEqual(await list('alpha'), [])
  assert.equal(readFileSync(choice, 'utf8'), 'off')
  assert.equal(existsSync(join(p.data('alpha'), 'mcp-events/bundle-choice')), false)
})

test('the newest copy combines member origins, breaks ties by owner ID and excludes separate, declined and unlisted peers', async t => {
  const { p, install, connect, list, say } = fixture(t)
  const sites = await Promise.all(Array.from({ length: 5 }, () => localWeb({})))
  t.after(() => Promise.all(sites.map(s => s.close())))
  const [old, leader, tied, solo, off] = sites.map(s => s.origin)
  install('alpha', { origins: [old] }, '0.1.0')
  install('bravo', { origins: [leader, old] })
  install('charlie', { origins: [tied] })
  install('solo', { origins: [solo], combine: false })
  install('off', { origins: [off] })
  p.install('plain')
  p.terminal(true)
  say('off', 'turn off ard for off')
  const h = connect('bravo')
  for (const domain of [old, leader, tied]) {
    await h.call(name, { domain }, p.session)
    assert.equal(sites.find(s => s.origin === domain)!.requests.filter(r => r.path === '/.well-known/ard.json').length, 1)
  }
  for (const domain of [solo, off, 'https://plain.invalid']) assert.match((await h.call(name, { domain }, p.session)).text, /does not list/)
  assert.deepEqual(await list('charlie'), [])
  assert.deepEqual(await list('off'), [])
  const separate = connect('solo')
  await separate.call(name, { domain: solo }, p.session)
  assert.equal(sites[3].requests.filter(r => r.path === '/.well-known/ard.json').length, 1)
  assert.match((await separate.call(name, { domain: leader }, p.session)).text, /does not list/)
  say('charlie', 'turn off ard for charlie')
  assert.match((await h.call(name, { domain: tied }, p.session)).text, /does not list/)
})

test('discovery explains when Muse cannot inspect another participating plugin', async t => {
  const { p, install, connect } = fixture(t)
  for (const owner of ['alpha', 'beta']) install(owner, { origins: ['https://docs.invalid'] })
  p.hide('alpha', ['beta'])
  const h = connect('alpha')
  const result = await h.call(name, { domain: 'https://unlisted.invalid' }, p.session)
  assert.match(result.text, /muse plugins inspect beta --json/)
})
