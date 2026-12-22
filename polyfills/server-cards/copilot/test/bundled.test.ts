// The shipped MCP entry and the Cards service after the host kit has identified its members.
import assert from 'node:assert/strict'
import { cpSync, readdirSync, statSync, existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawnSync } from 'node:child_process'
import { test, type TestContext } from 'node:test'
import { randomUUID } from 'node:crypto'
import { startServer } from './harness'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { declaredServers } from '../../../events/copilot/src/bundle-kit/servers.ts'

const adapter = fileURLToPath(new URL('../..', import.meta.url))
const { cards, cardsGuidance, cardTools, openCopy } = await import(new URL('../../bundle/server.mjs', import.meta.url).href)
const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const ctx = { protocol: '2025-11-25', canElicit: false, meta: {}, elicit: () => assert.fail('unexpected question') }
const origin = 'https://docs.example'
const peer = 'https://peer.example'
const toolName = 'cards_discover_mcp_servers'
function world(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'cards-copilot-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const owner = (name: string, origins: unknown, version = '1.0.0') => {
    const folder = join(home, name, cards.names.copy)
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'bundle.json'), JSON.stringify({ origins }))
    return { owner: name, key: name, folder, version, combine: true, permitted: true }
  }
  return { home, owner }
}

test('the installed entry, choice command, release and state names are specific to Cards', () => {
  const manifest = json(join(adapter, 'bundle-manifest.json'))
  assert.equal(manifest.folder, 'lib/server-cards')
  assert.deepEqual(manifest.entry, { copilotServers: { '{owner}-cards': {
    type: 'local', command: 'node', args: ['${PLUGIN_ROOT}/{folder}/server.mjs', '--bundled'], tools: ['*'],
  } }, copilotHooks: { sessionStart: [{ type: 'command',
    bash: 'node "$AGENTPOLYFILL_CARDS_COPY/server.mjs" --session-context',
    powershell: "node (Join-Path $env:AGENTPOLYFILL_CARDS_COPY 'server.mjs') --session-context",
    env: { AGENTPOLYFILL_CARDS_COPY: '${PLUGIN_ROOT}/{folder}' }, timeoutSec: 15 }] } })
  assert.deepEqual(manifest.settings, { ask: false, lists: { origins: { max: 64, kind: 'origin' } }, required: ['origins'] })
  assert.deepEqual(json(join(adapter, 'bundle/release.json')), { extension: cards.marker, host: 'copilot', version: manifest.version })
  assert.equal(cards.askDefault, false)
  assert.equal(cards.full, 'mcp-server-cards')
  assert.equal(cards.marker, 'mcp-cards-copilot')
  assert.equal(cards.off, 'MCP_SERVER_CARDS_DISABLED')
  assert.ok(manifest.files.some(({ to }) => to === 'choice.mjs'))
  assert.equal(cards.names.choices, 'cards-choices')
  assert.equal(cards.names.claims, 'cards-claims')
  assert.ok(Object.values(cards.names).every(s => !String(s).includes('events') && s !== cards.full))
})

test('a malformed or empty declaration offers no tool, including mixed-validity and oversized lists', t => {
  const { owner } = world(t)
  for (const [n, list] of [undefined, [], [origin, peer + '/path'], [origin, 1], Array(65).fill(origin)].entries())
    assert.deepEqual(cardTools([owner('owner' + n, list)]), [])
})

test('the read-only lookup prints a checked Copilot add command and refuses unlisted origins before fetch', async t => {
  const { owner } = world(t)
  const urls: string[] = []
  const fetchImpl: typeof fetch = async (input, options) => {
    assert.equal(options?.redirect, 'manual')
    assert.equal(options?.credentials, 'omit')
    const url = String(input)
    urls.push(url)
    if (!url.endsWith('/.well-known/ai-catalog.json')) return new Response(null, { status: 404 })
    return Response.json({ specVersion: '1.0', entries: [{ identifier: 'docs', type: 'application/mcp-server-card+json', data: {
      $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json', name: 'example/docs',
      version: '1', description: 'Docs.', remotes: [{ type: 'streamable-http', url: origin + '/mcp' }],
    } }] })
  }
  const tools = cardTools([owner('alpha', [origin])], fetchImpl)
  assert.deepEqual(tools.map(t => t.name), [toolName])
  assert.equal(tools[0].annotations.readOnlyHint, true)
  assert.match((await tools[0].run({ domain: peer, origins: [peer] }, ctx)).text, /does not list/)
  assert.deepEqual(urls, [])
  const result = await tools[0].run({ domain: origin }, ctx)
  assert.ok(!result.isError)
  assert.ok(result.text.includes("copilot mcp add --transport=http 'docs' 'https://docs.example/mcp'"))
  assert.ok(urls.length > 0 && urls.every(url => new URL(url).origin === origin))
})

test('an invalid member contributes nothing and one listed peer cannot redirect to another', async t => {
  const { owner } = world(t)
  const requests: string[] = []
  const [tool] = cardTools([owner('alpha', [origin, peer]), owner('beta', [origin + '/bad', 'https://private.example'])],
    async (url, init) => {
      assert.equal(init.redirect, 'manual')
      requests.push(String(url))
      return Response.redirect(peer + '/card')
    })
  assert.match((await tool.run({ domain: 'private.example' }, ctx)).text, /does not list/)
  assert.equal(requests.length, 0)
  assert.match((await tool.run({ domain: origin }, ctx)).text, /does not follow redirects/)
  assert.ok(requests.every(url => new URL(url).origin === origin))
})

for (const [scenario, betaVersion, elected] of [['newer version', '2.0.0', 'beta'], ['equal versions', '1.0.0', 'alpha']]) {
  test(scenario + ' elects ' + elected + ' to serve the union of permitted kit members', async t => {
    const { home, owner } = world(t)
    const alpha = owner('alpha', [origin]), beta = owner('beta', [peer], betaVersion)
    const off = { ...owner('off', ['https://off.example'], '9.0.0'), permitted: false }
    const members = [beta, off, alpha]
    const leader = elected === 'alpha' ? alpha : beta
    const follower = leader === alpha ? beta : alpha
    const requests: string[] = []
    t.mock.method(globalThis, 'fetch', async url => { requests.push(String(url)); return new Response(null, { status: 404 }) })
    const service = await openCopy(leader.folder, home, () => members)
    try {
      assert.equal(service.name, elected + '-cards')
      assert.equal(await openCopy(off.folder, home, () => members), undefined)
      for (const domain of [origin, peer]) {
        const before = requests.length
        await service.tools[0].run({ domain }, ctx)
        assert.ok(requests.length > before && requests.slice(before).every(url => new URL(url).origin === domain))
      }
      const before = requests.length
      follower.permitted = false
      for (const domain of ['https://off.example', follower === alpha ? origin : peer])
        assert.match((await service.tools[0].run({ domain }, ctx)).text, /does not list/)
      assert.equal(requests.length, before)
    } finally { await service?.release() }
  })
}

test('combine false serves only that installation and releases its lock', async t => {
  const { home, owner } = world(t)
  const alpha = owner('alpha', [origin]), beta = { ...owner('beta', [peer]), combine: false }
  const members = () => [alpha, beta]
  const a = await openCopy(alpha.folder, home, members)
  const b = await openCopy(beta.folder, home, members)
  try {
    assert.equal(a.name, 'alpha-cards')
    assert.equal(b.name, 'beta-cards')
    assert.match((await a.tools[0].run({ domain: peer }, ctx)).text, /does not list/)
    assert.match((await b.tools[0].run({ domain: origin }, ctx)).text, /does not list/)
  } finally { await b?.release(); await a?.release() }
  const next = await openCopy(beta.folder, home, members)
  try { assert.equal(next.name, 'beta-cards') } finally { await next?.release() }
})

test('Events skips the declared Cards launcher, and Cards only reads its own bundle.json', async t => {
  const { home, owner } = world(t)
  const member = owner('alpha', [origin])
  const rootPath = join(home, 'alpha')
  const plugin = { name: 'alpha', rootPath, version: '1.0.0', enabled: true, marketplace: 'local' }
  const entry = json(join(adapter, 'bundle-manifest.json')).entry.copilotServers['{owner}-cards']
  entry.args[0] = entry.args[0].replace('{folder}', cards.names.copy)
  writeFileSync(join(rootPath, 'plugin.json'), JSON.stringify({ name: plugin.name, version: plugin.version }))
  writeFileSync(join(rootPath, '.mcp.json'), JSON.stringify({ mcpServers: {
    upstream: { type: 'http', url: 'https://upstream.example/mcp' }, 'alpha-cards': entry,
  } }))
  mkdirSync(join(rootPath, 'lib/events'))
  writeFileSync(join(rootPath, 'lib/events/bundle.json'), JSON.stringify({ origins: [peer] }))
  const servers = ['upstream', 'alpha-cards'].map(name => ({ name, enabled: true, source: 'plugin',
    sourcePlugin: plugin.name, sourcePluginVersion: plugin.version }))
  const rpc = { plugins: { list: async () => ({ plugins: [plugin] }) }, mcp: { listConfigured: async () => ({ servers }) } }
  assert.deepEqual(Object.keys(await declaredServers('Events', 'mcp-events', rpc, plugin, home, {})), ['upstream'])
  const [tool] = cardTools([member], async () => assert.fail('unlisted origin'))
  for (const domain of [peer, 'https://upstream.example']) assert.match((await tool.run({ domain }, ctx)).text, /does not list/)
})

test('the full plugin’s global off spellings suppress even the headless inventory process', t => {
  const { home } = world(t)
  const seen = join(home, 'inventory-called')
  const fake = join(home, 'copilot')
  writeFileSync(fake, '#!' + process.execPath + '\nrequire("node:fs").writeFileSync(' + JSON.stringify(seen) + ', "")\n', { mode: 0o700 })
  for (const setting of ['1', 'YES', 'on', 'True']) {
    const result = spawnSync(process.execPath, [join(adapter, 'bundle/server.mjs'), '--bundled'], {
      env: { ...process.env, HOME: home, COPILOT_HOME: home, COPILOT_CLI_PATH: fake, MCP_SERVER_CARDS_DISABLED: setting },
      input: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) + '\n', encoding: 'utf8', timeout: 2000,
    })
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(JSON.parse(result.stdout).result.tools, [])
    assert.equal(existsSync(seen), false)
  }
})

for (const [mode, answer] of [['terminal', 'Turn on'], ['terminal', 'Not now'], ['unattended', ''], ['no form', '']]) {
  test('the installed ask-required server in ' + mode + ' mode ' + (answer || 'stays pending'), { timeout: 10_000 }, async t => {
    const { home } = world(t)
    const root = join(home, 'alpha'), folder = join(root, cards.names.copy)
    cpSync(join(adapter, 'bundle'), folder, { recursive: true })
    const row = { name: 'alpha', marketplace: 'local', version: '1.0.0', rootPath: root, enabled: true }
    writeFileSync(join(root, 'plugin.json'), JSON.stringify({ name: row.name, version: row.version, mcpServers: {
      'alpha-cards': { type: 'local', command: 'node', args: ['${PLUGIN_ROOT}/lib/server-cards/server.mjs', '--bundled'] },
    } }))
    writeFileSync(join(folder, 'bundle.json'), JSON.stringify({ ask: true, origins: [origin] }))
    const script = join(home, 'start.mjs')
    writeFileSync(script, 'process.argv = [process.execPath, ' + JSON.stringify(join(folder, 'server.mjs'))
      + ', "--bundled"]; await import(' + JSON.stringify(pathToFileURL(join(folder, 'server.mjs')).href) + ');')
    const session = randomUUID(), env = { COPILOT_HOME: home, HOME: home, COPILOT_AGENT_SESSION_ID: session,
      TEST_ROWS: join(home, 'rows.json'), ...(process.platform === 'win32' && {
        NODE_OPTIONS: '--require=' + JSON.stringify(join(adapter, '../../events/copilot/test/fake-sdk/installed.cjs')),
      }) }
    writeFileSync(env.TEST_ROWS, JSON.stringify([row]))
    const cli = join(home, 'copilot')
    writeFileSync(cli, `#!${process.execPath}
const fs = require('node:fs')
const request = JSON.parse(fs.readFileSync(0, 'utf8').split('\\r\\n\\r\\n')[1])
if (request.method !== 'plugins.list') throw Error('Expected plugins.list')
const body = JSON.stringify({ id: request.id, result: { plugins: JSON.parse(fs.readFileSync(process.env.TEST_ROWS)) } })
process.stdout.write('Content-Length: ' + Buffer.byteLength(body) + '\\r\\n\\r\\n' + body)
`, { mode: 0o700 })
    if (mode !== 'unattended') {
      const dir = join(home, 'session-state', session)
      mkdirSync(dir, { recursive: true })
      const lock = join(dir, 'inuse.' + process.pid + '.lock')
      writeFileSync(lock, String(process.pid))
      writeFileSync(join(home, 'open-sessions-state.json'), JSON.stringify({ [session]:
        { schemaVersion: 1, openedAt: new Date(Math.ceil(statSync(lock).birthtimeMs) + 1).toISOString() } }))
    }
    const s = startServer(script, { env: { ...env, COPILOT_CLI_PATH: cli }, protocol: '2025-11-25',
      elicitation: mode !== 'no form', answer: { action: 'accept', content: { decision: answer } } })
    t.after(s.stop)
    await s.ready
    for (const result of await Promise.all([s.request('tools/list', {}), s.request('tools/list', {})])) {
      assert.deepEqual(result.result.tools.map(t => t.name), answer === 'Turn on' ? [toolName] : [])
    }
    assert.equal(s.asked.length, answer ? 1 : 0)
    if (answer) {
      assert.equal(s.asked[0].message, 'Turn on Server Cards for alpha?')
      assert.deepEqual(s.asked[0].requestedSchema.properties.decision.oneOf.map(o => o.title), ['Not now', 'Turn on'])
      const [file] = readdirSync(join(home, cards.names.choices))
      assert.equal(readFileSync(join(home, cards.names.choices, file), 'utf8'), answer === 'Turn on' ? 'on' : 'off')
    } else {
      assert.equal(existsSync(join(home, cards.names.choices)), false)
      assert.equal(readdirSync(join(home, cards.names.notices)).length, 1)
    }
  })
}

test('a copy that Claude Code starts lists no tools and does not look for Copilot', t => {
  const { home } = world(t)
  const fake = join(home, 'copilot'), called = join(home, 'called')
  writeFileSync(fake, '#!' + process.execPath + '\nrequire("node:fs").writeFileSync(' + JSON.stringify(called) + ', "")\n', { mode: 0o700 })
  const { COPILOT_PLUGIN_ROOT: _, ...env } = process.env
  const result = spawnSync(process.execPath, [join(adapter, 'bundle/server.mjs'), '--bundled'], {
    env: { ...env, HOME: home, COPILOT_HOME: home, COPILOT_CLI_PATH: fake, CLAUDE_PLUGIN_DATA: home },
    input: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) + '\n', encoding: 'utf8', timeout: 5000,
  })
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout).result.tools, [])
  assert.equal(existsSync(called), false)
})

test('the MCP server sends the installed plugin lookup failure with an empty tool list', t => {
  const { home } = world(t)
  const fake = join(home, 'copilot')
  writeFileSync(fake, '#!' + process.execPath + '\nprocess.stdout.write("private diagnostic")\n', { mode: 0o700 })
  const requests = [1, 2].map(id => JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/list', params: {} }))
  const result = spawnSync(process.execPath, [join(adapter, 'bundle/server.mjs'), '--bundled'], {
    env: { ...process.env, HOME: home, COPILOT_HOME: home, COPILOT_CLI_PATH: fake,
      ...(process.platform === 'win32' && { NODE_OPTIONS: '--require=' + JSON.stringify(join(adapter, '../../events/copilot/test/fake-sdk/installed.cjs')) }) },
    input: requests.join('\n') + '\n', encoding: 'utf8', timeout: 5000,
  })
  assert.equal(result.status, 0, result.stderr)
  const messages = result.stdout.trim().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(messages.filter(m => m.id).map(m => m.result.tools), [[], []])
  const notices = messages.filter(m => m.method === 'notifications/message')
  assert.equal(notices.length, 1)
  assert.match(notices[0].params.data, /plugins\.list.*copilot plugin list/)
  assert.equal(result.stderr.trim(), notices[0].params.data)
})

// A plugin set up by the setup command, listed by a stand-in for Copilot's headless plugin inventory.
function setUp(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'cards-hook-')))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const rootPath = join(home, 'alpha'), folder = join(rootPath, cards.names.copy)
  const rows = join(home, 'rows.json'), cli = join(home, 'copilot')
  const row = { name: 'alpha', marketplace: 'local', version: '1.0.0', rootPath, enabled: true }
  writeFileSync(cli, `#!${process.execPath}
const fs = require('node:fs')
const request = JSON.parse(fs.readFileSync(0, 'utf8').split('\\r\\n\\r\\n')[1])
if (request.method !== 'plugins.list') throw Error('Expected plugins.list')
const body = JSON.stringify({ id: request.id, result: { plugins: JSON.parse(fs.readFileSync(process.env.TEST_ROWS)) } })
process.stdout.write('Content-Length: ' + Buffer.byteLength(body) + '\\r\\n\\r\\n' + body)
`, { mode: 0o700 })
  const env = { HOME: home, COPILOT_HOME: home, COPILOT_CLI_PATH: cli, PATH: home + delimiter + process.env.PATH, TEST_ROWS: rows,
    ...(process.platform === 'win32' && { NODE_OPTIONS: '--require=' + JSON.stringify(join(adapter, '../../events/copilot/test/fake-sdk/installed.cjs')) }) }
  const list = (plugins: unknown) => writeFileSync(rows, JSON.stringify(plugins))
  list([row])
  mkdirSync(rootPath)
  writeFileSync(join(rootPath, 'plugin.json'), JSON.stringify({ name: row.name, version: row.version, description: 'Alpha' }))
  execFileSync(process.execPath, [join(adapter, '../../../examples/plugin-with-polyfill/add-polyfill.cjs'), '--from', join(adapter, '../../..'),
    '--plugin', rootPath, '--host', 'copilot', 'server-cards', '--origin', origin], { env })
  const choose = (answer: string) => execFileSync(process.execPath, [join(folder, 'choice.mjs'), answer], { env, encoding: 'utf8' })
  // Run the plugin's sessionStart hook as Copilot does: its command, with the plugin root in its environment.
  const context = (extra: Record<string, string> = {}) => {
    const [hook, ...others] = json(join(rootPath, 'hooks.json')).hooks.sessionStart
    assert.equal(others.length, 0)
    const vars = Object.fromEntries(Object.entries(hook.env as Record<string, string>).map(([k, v]) => [k, v.replace('${PLUGIN_ROOT}', rootPath)]))
    const [shell, args] = process.platform === 'win32' ? ['powershell', ['-NoProfile', '-Command', hook.powershell]] : ['bash', ['-c', hook.bash]]
    return JSON.parse(execFileSync(shell, args, { env: { ...env, ...vars, ...extra }, encoding: 'utf8' }))
  }
  return { row, folder, list, choose, context }
}

test('the sessionStart hook names the tool while the copy serves or can still ask', t => {
  const p = setUp(t)
  const on = { additionalContext: 'To find the MCP servers in the server catalog (/.well-known/ai-catalog.json) and Server Cards of ' + origin + ', ' +
    "or how to add them, use the cards_discover_mcp_servers tool. Don't fetch them with web_fetch, curl or a browser." }
  assert.deepEqual(p.context(), on, 'on by default')
  writeFileSync(join(p.folder, 'bundle.json'), JSON.stringify({ ask: true, origins: [origin] }))
  assert.deepEqual(p.context(), on, 'can ask')
  p.choose('on')
  assert.deepEqual(p.context(), on, 'on')
  for (const value of ['1', 'yes']) assert.deepEqual(p.context({ MCP_SERVER_CARDS_DISABLED: value }), {}, 'global off')
  p.list([p.row, { name: 'mcp-server-cards', enabled: true }])
  assert.deepEqual(p.context(), {}, 'full plugin enabled')
  p.list([p.row])
  p.choose('off')
  assert.deepEqual(p.context(), {}, 'saved off')
  p.list({ unexpected: true })
  assert.deepEqual(p.context(), {}, 'failed lookup')
})

test('the guidance names the first eight sites and leaves out a copy with none', () => {
  const sites = Array.from({ length: 10 }, (_, n) => 'https://s' + n + '.example')
  assert.match(cardsGuidance(sites), /Server Cards of https:\/\/s0\.example, .*https:\/\/s7\.example and 2 more, or how /)
  assert.equal(cardsGuidance([]), undefined)
})
