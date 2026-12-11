// Inspect the installed plugin through Copilot's session RPC without sending a model turn.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

if (process.platform === 'darwin' && !process.argv.includes('--loopback-only')) {
  const policy = '(version 1)(allow default)(deny network-outbound (remote ip "*:*"))(allow network-outbound (remote ip "localhost:*"))'
  const child = spawnSync('/usr/bin/sandbox-exec', ['-p', policy, process.execPath, fileURLToPath(import.meta.url), '--loopback-only'], { stdio: 'inherit' })
  if (child.error) throw child.error
  process.exit(child.status ?? 1)
}

const repo = fileURLToPath(new URL('../../../../', import.meta.url))
const binary = process.env.COPILOT_BIN || 'copilot'
const cache = process.platform === 'darwin' ? join(homedir(), 'Library/Caches') : process.env.XDG_CACHE_HOME || join(homedir(), '.cache')
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'real-copilot-ard-')))
const home = join(dir, '.copilot')
const proxy = 'http://127.0.0.1:1'
const env = { PATH: process.env.PATH, HOME: dir, TMPDIR: dir, COPILOT_HOME: home,
  XDG_CONFIG_HOME: join(dir, 'config'), XDG_DATA_HOME: join(dir, 'data'), XDG_CACHE_HOME: join(dir, 'cache'),
  COPILOT_OFFLINE: 'true', COPILOT_AUTO_UPDATE: 'false', COPILOT_TELEMETRY: 'false',
  COPILOT_PROVIDER_BASE_URL: proxy + '/v1', COPILOT_PROVIDER_API_KEY: 'offline', COPILOT_MODEL: 'gpt-4.1',
  HTTP_PROXY: proxy, HTTPS_PROXY: proxy, ALL_PROXY: proxy, NO_PROXY: 'localhost,127.0.0.1',
}
const run = (exe, ...args) => execFileSync(exe, args, { env, cwd: dir, encoding: 'utf8', timeout: 20_000 })
const write = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n')
const names = ['ard_copy_discover', 'ard_copy_search']
const serverName = 'acme-deploys-ard'
const requests = []
const web = createServer(async (req, res) => {
  let body = ''
  for await (const chunk of req) body += chunk
  requests.push({ path: req.url, method: req.method, body })
  res.setHeader('Content-Type', 'application/json')
  if (req.url === '/.well-known/ard.json') return res.end(JSON.stringify({ entries: [{
    identifier: 'urn:air:localhost:deploys', type: 'application/mcp-server-card+json', data: {
      $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json', name: 'example/deploys',
      description: 'Deployment docs', version: '1', remotes: [{ type: 'streamable-http', url: origin + '/mcp' }],
    },
  }] }))
  if (req.url === '/registry/search') return res.end(JSON.stringify({ results: [], referrals: [{ url: origin + '/referral' }] }))
  res.writeHead(404).end()
})

let client, origin
try {
  await new Promise((resolve, reject) => web.once('error', reject).listen(0, '127.0.0.1', resolve))
  origin = 'http://127.0.0.1:' + web.address().port
  const version = /Copilot binary version: (\S+)/.exec(run(binary, '--binary-version'))?.[1]
  assert.ok(version, 'Cannot identify the installed Copilot binary')
  const runtime = process.env.COPILOT_CLI_DIST_DIR || join(cache, 'copilot/pkg', process.platform + '-' + process.arch, version)
  assert.equal(JSON.parse(readFileSync(join(runtime, 'package.json'), 'utf8')).version, version)
  env.COPILOT_CLI_DIST_DIR = runtime
  const cli = join(runtime, 'index.js')
  const source = join(dir, 'owner')
  mkdirSync(source)
  write(join(source, 'plugin.json'), { name: 'acme-deploys', version: '1.0.0', description: 'Deploys' })
  const setup = (plugin, ...args) => run(process.execPath, join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs'),
    '--from', repo, '--plugin', plugin, '--host', 'copilot', ...args)
  setup(source, 'events')
  setup(source, 'ard', '--origin', origin, '--registry', origin + '/registry')
  write(join(source, 'lib/ard/bundle.json'), { ask: false, origins: [origin], registries: [origin + '/registry'] })
  run(process.execPath, cli, 'plugin', 'install', source)
  const { CopilotClient } = await import(pathToFileURL(join(runtime, 'copilot-sdk/index.js')).href)
  const forms = []
  let session
  let answer = { action: 'decline' }
  async function restart() {
    await client?.stop()
    client = new CopilotClient({ mode: 'coding-agent', github: { useLoggedInUser: false },
      runtime: { kind: 'spawned-stdio', path: cli, env, workingDirectory: dir } })
    await client.start()
    session = await client.createSession({ model: 'gpt-4.1', workingDirectory: dir, enableConfigDiscovery: true,
      permissions: { onRequest: r => ({ kind: r.kind === 'mcp' && r.serverName === serverName &&
        names.some(n => r.toolName === serverName + '-' + n) ? 'approve-once' : 'reject' }) },
      interaction: { onElicitationRequest: form => { forms.push(form.message); return answer } },
    })
    await session.rpc.mcp.list()
  }
  const list = async (server = serverName) => (await session.rpc.mcp.listTools({ serverName: server })).tools.map(t => t.name)
  const call = (toolName, args) => session.rpc.mcp.callTool({ serverName, toolName, arguments: args })

  await restart()
  const { plugins } = await client.rpc.plugins.list()
  const owner = plugins.find(p => p.name === 'acme-deploys' && p.enabled)
  assert.ok(owner?.rootPath)
  const choose = state => run(process.execPath, join(owner.rootPath, 'lib/ard/choice.mjs'), state)
  await test('Copilot ' + version + ' leaves the unanswered copy off unattended, including with ask false', async () => {
    assert.ok(existsSync(join(owner.rootPath, 'lib/events/bundle.mjs')))
    assert.deepEqual(await list(), [])
    assert.deepEqual(forms, [])
    assert.equal(existsSync(join(home, 'ard-choices')), false)
    assert.equal(readdirSync(join(home, 'ard-notices')).length, 1)
  })
  choose('on')
  await restart()
  await test('the installed owner lists both scoped tools and discovers only its declared loopback origin', async () => {
    assert.deepEqual(await list(), names)
    const refused = await call(names[0], { domain: 'https://unlisted.invalid' })
    assert.match(JSON.stringify(refused), /does not list/)
    assert.deepEqual(requests, [])
    const result = await call(names[0], { domain: origin })
    assert.ok(!result.isError, JSON.stringify(result))
    const text = result.content.map(item => item.text).join('\n')
    assert.match(text, /example\/deploys/)
    assert.ok(text.includes("copilot mcp add --transport=http 'deploys' '" + origin + "/mcp'"), text)
    assert.ok(requests.some(r => r.path === '/.well-known/ard.json'))
  })
  await test('Copilot presents the exact search twice and only its accepted form sends a POST', async () => {
    const query = 'find deployment docs'
    const question = 'Send this search to ' + origin + '/registry/search?\nQuery: "' + query + '"\nReferrals are listed and never followed.'
    const refused = await call(names[1], { query })
    assert.match(JSON.stringify(refused), /Nothing was sent/)
    assert.deepEqual(forms, [question])
    assert.equal(requests.filter(r => r.method === 'POST').length, 0)
    answer = { action: 'accept', content: { decision: 'search' } }
    const result = await call(names[1], { query })
    assert.deepEqual(forms, [question, question])
    assert.match(JSON.stringify(result), /Referrals \(not followed\)/)
    const posts = requests.filter(r => r.method === 'POST')
    assert.deepEqual(posts.map(r => [r.path, JSON.parse(r.body).query.text]), [['/registry/search', query]])
    assert.ok(!requests.some(r => r.path === '/referral'))
  })
  await test('off and reset both leave the installed copy empty after restart', async () => {
    for (const state of ['off', 'reset']) {
      choose(state)
      await restart()
      assert.deepEqual(await list(), [])
    }
  })
  choose('on')
  const peer = 'acme-docs'
  const second = join(dir, 'second')
  mkdirSync(second)
  write(join(second, 'plugin.json'), { name: peer, version: '1.0.0', description: 'Docs' })
  setup(second, 'ard', '--registry', origin + '/docs')
  run(process.execPath, cli, 'plugin', 'install', second)
  await restart()
  const installed = (await client.rpc.plugins.list()).plugins.find(p => p.name === peer && p.enabled)
  assert.ok(installed?.rootPath)
  assert.deepEqual(await list(peer + '-ard'), [])
  const peerFolder = join(installed.rootPath, 'lib/ard')
  run(process.execPath, join(peerFolder, 'choice.mjs'), 'on')
  await test('the elected copy alone offers the combined registries in its approval', async () => {
    await restart()
    assert.deepEqual(await list(peer + '-ard'), [])
    assert.deepEqual(await list(), names)
    answer = { action: 'decline' }
    await call(names[1], { query: 'both plugins' })
    assert.ok(forms.at(-1).includes(origin + '/registry/search, ' + origin + '/docs/search?'))
    assert.equal(requests.filter(r => r.method === 'POST').length, 1)
  })
  await test('a separate peer offers its own search and leaves the first owner its own endpoint', async () => {
    write(join(peerFolder, 'bundle.json'), { registries: [origin + '/docs'], combine: false })
    await restart()
    assert.deepEqual(await list(peer + '-ard'), [names[1]])
    assert.deepEqual(await list(), names)
    await call(names[1], { query: 'first plugin' })
    assert.equal(forms.at(-1).split('?')[0], 'Send this search to ' + origin + '/registry/search')
  })
  await test('the full plugin takes over from both enabled copies', async () => {
    run(process.execPath, cli, 'plugin', 'install', join(repo, 'polyfills/ard/copilot/plugin'))
    await restart()
    assert.deepEqual(await list('ard-discovery'), ['ard_discover', 'ard_search', 'add_mcp_server'])
    assert.deepEqual(await list(peer + '-ard'), [])
    assert.deepEqual(await list(), [])
  })
} finally {
  try { await client?.stop() }
  finally {
    await new Promise(resolve => web.close(resolve))
    rmSync(dir, { recursive: true, force: true })
  }
}
