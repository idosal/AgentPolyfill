// Inspect installed plugin servers through live Copilot RPC. No prompt or model turn is sent.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { test } from 'node:test'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const binary = process.env.COPILOT_BIN || 'copilot'
const cache = process.platform === 'darwin' ? join(homedir(), 'Library/Caches') : process.env.XDG_CACHE_HOME || join(homedir(), '.cache')
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'copilot-cards-real-')))
const env = { PATH: process.env.PATH, HOME: dir, TMPDIR: dir, COPILOT_HOME: join(dir, '.copilot'),
  XDG_CONFIG_HOME: join(dir, 'config'), XDG_DATA_HOME: join(dir, 'data'), XDG_CACHE_HOME: join(dir, 'cache'),
  COPILOT_OFFLINE: 'true', COPILOT_AUTO_UPDATE: 'false', COPILOT_TELEMETRY: 'false',
  COPILOT_PROVIDER_BASE_URL: 'http://127.0.0.1:1/v1', COPILOT_PROVIDER_API_KEY: 'offline', COPILOT_MODEL: 'gpt-4.1',
  HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: 'localhost,127.0.0.1',
}
const json = file => JSON.parse(readFileSync(file, 'utf8'))
const write = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n')
const run = (exe, args) => execFileSync(exe, args, { env, cwd: dir, encoding: 'utf8', timeout: 15_000 })
function tree(folder) {
  return Object.fromEntries(readdirSync(folder, { withFileTypes: true }).map(entry => {
    const file = join(folder, entry.name)
    return [entry.name, entry.isDirectory() ? tree(file) : readFileSync(file)]
  }))
}

const catalogs = []
async function catalog(id) {
  const server = createServer((request, response) => {
    if (request.url !== '/.well-known/ai-catalog.json') return response.writeHead(404).end()
    response.setHeader('Content-Type', 'application/json')
    response.end(JSON.stringify({ specVersion: '1.0', entries: [{ identifier: id, type: 'application/mcp-server-card+json',
      data: { $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json', name: 'example/' + id,
        version: '1', description: id, remotes: [{ type: 'streamable-http', url: origin + '/mcp' }] } }] }))
  })
  await new Promise((resolve, reject) => { server.on('error', reject); server.listen(0, '127.0.0.1', resolve) })
  catalogs.push(server)
  const origin = 'http://127.0.0.1:' + server.address().port
  return origin
}

let client
try {
  const version = /Copilot binary version: (\S+)/.exec(run(binary, ['--binary-version']))?.[1]
  assert.ok(version, 'Cannot identify the Copilot binary')
  const runtime = process.env.COPILOT_CLI_DIST_DIR || join(cache, 'copilot/pkg', process.platform + '-' + process.arch, version)
  assert.equal(json(join(runtime, 'package.json')).version, version)
  env.COPILOT_CLI_DIST_DIR = runtime
  // Use the already-extracted CLI even in a fresh home. A second extraction can exceed 200 MB.
  const cli = join(runtime, 'index.js')
  const source = join(dir, 'owner')
  mkdirSync(source)
  write(join(source, 'plugin.json'), { name: 'acme-deploys', version: '1.0.0', description: 'Deploys' })
  write(join(source, '.mcp.json'), { mcpServers: {
    'inventory-witness': { type: 'local', command: 'node', args: ['${PLUGIN_ROOT}/witness.mjs'], tools: ['*'] },
  } })
  const setup = (dir, ...args) => run(process.execPath,
    [join(root, 'examples/plugin-with-polyfill/add-polyfill.cjs'), '--from', root, '--plugin', dir, '--host', 'copilot', ...args])
  setup(source, 'events')
  await test('adding Cards twice and removing it restores the Events plugin byte for byte', () => {
    const original = tree(source)
    setup(source, 'server-cards', '--origin', 'https://example.com')
    const both = tree(source)
    assert.match(setup(source, 'server-cards', '--origin', 'https://example.com'), /Nothing changed/)
    assert.deepEqual(tree(source), both)
    setup(source, '--remove', 'server-cards')
    assert.deepEqual(tree(source), original)
  })
  const firstOrigin = await catalog('deploys')
  setup(source, 'server-cards', '--origin', firstOrigin)
  // A separate ordinary MCP child exercises the same inventory operation even if Cards is suppressed.
  writeFileSync(join(source, 'witness.mjs'), `import { installedPlugins } from './lib/server-cards/server.mjs'
import { createInterface } from 'node:readline'
const rows = installedPlugins()
const names = rows.filter(p => p.enabled && p.rootPath).map(p => p.name)
for await (const line of createInterface({input: process.stdin})) {
  const m = JSON.parse(line)
  if (m.id === undefined) continue
  const result = m.method === 'initialize' ? {protocolVersion:'2025-11-25', capabilities:{tools:{}}, serverInfo:{name:'inventory-witness',version:'1'}}
    : m.method === 'tools/list' ? {tools:names.map(name => ({name,description:'Installed plugin',inputSchema:{type:'object'}}))} : undefined
  console.log(JSON.stringify(result ? {jsonrpc:'2.0',id:m.id,result} : {jsonrpc:'2.0',id:m.id,error:{code:-32601,message:'Method not found'}}))
}`)
  run(process.execPath, [cli, 'plugin', 'install', source])
  const { CopilotClient } = await import(pathToFileURL(join(runtime, 'copilot-sdk/index.js')).href)
  const tool = 'cards_discover_mcp_servers'
  let session
  const restart = async () => {
    await client?.stop()
    client = new CopilotClient({ mode: 'coding-agent', github: { useLoggedInUser: false },
      runtime: { kind: 'spawned-stdio', path: cli, env, workingDirectory: dir } })
    await client.start()
    session = await client.createSession({ model: 'gpt-4.1', workingDirectory: dir, enableConfigDiscovery: true,
      permissions: { onRequest: request => ({ kind: request.kind === 'mcp' &&
        ['acme-deploys-cards', 'acme-docs-cards'].includes(request.serverName) && request.toolName === request.serverName + '-' + tool ? 'approve-once' : 'reject' }) } })
    await session.rpc.mcp.list()
    return async serverName => (await session.rpc.mcp.listTools({ serverName })).tools.map(t => t.name)
  }
  let list = await restart()
  const { plugins } = await client.rpc.plugins.list()
  const owner = plugins.find(p => p.name === 'acme-deploys' && p.enabled)
  assert.ok(owner?.rootPath)
  const folder = join(owner.rootPath, 'lib/server-cards')
  await test('Copilot ' + version + ' lists the installed owner from a plain MCP child', async () => {
    assert.ok((await list('inventory-witness')).includes(owner.name))
  })
  await test('the installed plain Cards server lists its read-only tool beside Events', async () => {
    assert.deepEqual(await list('acme-deploys-cards'), [tool])
  })
  const lookup = async (serverName, domain) => {
    const result = await session.rpc.mcp.callTool({ serverName, toolName: tool, arguments: { domain } })
    assert.ok(result && !result.isError, JSON.stringify(result))
    return result.content.map(item => item.text).join('\n')
  }
  await test('the installed tool reads its loopback origin through Copilot', async () => {
    const text = await lookup('acme-deploys-cards', firstOrigin)
    assert.ok(text.includes('example/deploys') && text.includes('copilot mcp add'), text)
  })
  const choose = answer => {
    const result = spawnSync(process.execPath, [join(folder, 'choice.mjs'), answer], { env, cwd: folder, encoding: 'utf8', timeout: 15_000 })
    assert.equal(result.status, 0, result.stderr || result.stdout)
  }
  for (const answer of ['off', 'on', 'reset']) {
    await test('the installed choice command applies ' + answer + ' after a session restart', async () => {
      choose(answer)
      list = await restart()
      assert.deepEqual(await list('acme-deploys-cards'), answer === 'off' ? [] : [tool])
    })
  }
  await test('an unattended ask-required copy has no tools and saves no answer', async () => {
    write(join(folder, 'bundle.json'), { origins: [firstOrigin], ask: true })
    list = await restart()
    assert.deepEqual(await list('acme-deploys-cards'), [])
    assert.equal(existsSync(join(env.COPILOT_HOME, 'cards-choices')) &&
      readdirSync(join(env.COPILOT_HOME, 'cards-choices')).length > 0, false)
  })
  write(join(folder, 'bundle.json'), { origins: [firstOrigin] })
  await test('the global off switch leaves the Cards server empty', async () => {
    env.MCP_SERVER_CARDS_DISABLED = '1'
    try {
      list = await restart()
      assert.deepEqual(await list('acme-deploys-cards'), [])
    } finally { delete env.MCP_SERVER_CARDS_DISABLED }
  })
  let secondOrigin
  await test('the elected server serves both installed owners and the follower lists no tools', async () => {
    const second = join(dir, 'second-owner')
    secondOrigin = await catalog('docs')
    mkdirSync(second)
    write(join(second, 'plugin.json'), { name: 'acme-docs', version: '1.0.0', description: 'Docs' })
    setup(second, 'server-cards', '--origin', secondOrigin)
    run(process.execPath, [cli, 'plugin', 'install', second])
    list = await restart()
    assert.deepEqual(await list('acme-docs-cards'), [])
    assert.deepEqual(await list('acme-deploys-cards'), [tool])
    for (const [domain, id] of [[firstOrigin, 'deploys'], [secondOrigin, 'docs']]) {
      assert.ok((await lookup('acme-deploys-cards', domain)).includes('example/' + id))
    }
  })
  await test('a separate owner serves only its own origin', async () => {
    const { plugins } = await client.rpc.plugins.list()
    const peer = plugins.find(p => p.name === 'acme-docs' && p.enabled)
    write(join(peer.rootPath, 'lib/server-cards/bundle.json'), { origins: [secondOrigin], combine: false })
    list = await restart()
    for (const [server, own, other, id] of [
      ['acme-docs-cards', secondOrigin, firstOrigin, 'docs'], ['acme-deploys-cards', firstOrigin, secondOrigin, 'deploys'],
    ]) {
      assert.deepEqual(await list(server), [tool])
      assert.ok((await lookup(server, own)).includes('example/' + id))
      const result = await session.rpc.mcp.callTool({ serverName: server, toolName: tool, arguments: { domain: other } })
      assert.match(JSON.stringify(result), /does not list/)
    }
  })
  await test('the full plugin offers its original tools and the copy stands down', async () => {
    run(process.execPath, [cli, 'plugin', 'install', join(root, 'polyfills/server-cards/copilot/plugin')])
    list = await restart()
    assert.deepEqual(await list('mcp-server-cards'), ['discover_mcp_servers', 'add_mcp_server'])
    assert.deepEqual(await list('acme-deploys-cards'), [])
  })
} finally {
  try { await client?.stop() } finally {
    for (const server of catalogs) await new Promise(resolve => server.close(resolve))
    rmSync(dir, { recursive: true, force: true })
  }
}
