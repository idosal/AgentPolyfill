import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer, type RequestListener } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../../bundle/describe.mjs', import.meta.url))
function helper(method: string, folders: string[], domain?: string) {
  return new Promise<any>((resolve, reject) => {
    const child = spawn(process.execPath, [script, method], { stdio: ['pipe', 'pipe', 'pipe'] })
    let out = '', errors = ''
    child.stdout.on('data', chunk => { out += chunk })
    child.stderr.on('data', chunk => { errors += chunk })
    child.on('error', reject)
    child.on('close', code => {
      if (code !== 0) return reject(Error(errors))
      try { resolve(JSON.parse(out)) } catch (error) { reject(error) }
    })
    child.stdin.end(JSON.stringify({ folders, domain }))
  })
}

function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'hermes-cards-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return (name: string, origins?: string[]) => {
    const dir = join(root, name)
    mkdirSync(dir)
    if (origins) writeFileSync(join(dir, 'bundle.json'), JSON.stringify({ origins }))
    return dir
  }
}

async function listen(t: TestContext, handler: RequestListener) {
  const server = createServer(handler)
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise<void>(done => server.close(() => done())))
  return 'http://127.0.0.1:' + (server.address() as { port: number }).port
}

test('the installed schema requires an entire valid origin list from a regular bundle.json', async t => {
  const folder = workspace(t)
  const valid = folder('valid', ['https://one.test'])
  const link = folder('link')
  symlinkSync(join(valid, 'bundle.json'), join(link, 'bundle.json'))
  for (const owner of [link, folder('empty', []), folder('absent'), folder('mixed', ['https://one.test', 'https://two.test/path']),
    folder('duplicates', ['https://one.test', 'https://one.test']), folder('too-many', Array(65).fill('https://one.test'))]) {
    assert.equal(await helper('schema', [owner]), null)
  }
  const schema = await helper('schema', [valid, link])
  assert.equal(schema.name, 'cards_discover_mcp_servers')
  assert.deepEqual(Object.keys(schema.parameters.properties), ['domain'])
  assert.equal(schema.parameters.additionalProperties, false)
})

test('combined lists retain a second publisher beyond the first 64 origins', async t => {
  const folder = workspace(t)
  let hits = 0
  const origin = await listen(t, (_req, res) => { hits++; res.writeHead(404).end() })
  const first = folder('first', Array.from({ length: 64 }, (_, i) => 'https://site' + i + '.test'))
  const second = folder('second', ['https://site0.test/', origin])
  assert.match((await helper('describe', [first], origin)).error, /does not list/)
  assert.equal(hits, 0)
  await helper('describe', [first, second], origin)
  assert.ok(hits > 0)
})

test('the copied helper reads same-origin documents and only prints executable Hermes add commands', async t => {
  const calls: string[] = []
  let foreignHits = 0
  const foreign = await listen(t, (_req, res) => { foreignHits++; res.end() })
  const type = 'application/mcp-server-card+json'
  const origin: string = await listen(t, (req, res) => {
    calls.push(req.method + ' ' + req.url)
    const send = (data: unknown) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(data))
    if (req.url === '/.well-known/ai-catalog.json') return send({ specVersion: '1.0', entries: [
      { identifier: 'docs', type, url: origin + '/card' },
      { identifier: 'redirect', type, url: origin + '/redirect' },
      { identifier: 'foreign', type, url: foreign + '/card' },
    ] })
    if (req.url === '/redirect') return res.writeHead(302, { location: origin + '/redirect-target' }).end()
    if (req.url === '/card') return send({ $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
      name: 'org.example/docs', version: '1.0.0', description: 'Example cards', remotes: [
        { type: 'streamable-http', url: origin + "/mcp?x=a'b&y=2" },
        { type: 'sse', url: origin + '/events' },
        { type: 'streamable-http', url: origin + '/headers', headers: [{ name: 'X-Mode', value: 'test' }] },
        { type: 'streamable-http', url: origin + '/future', supportedProtocolVersions: ['2026-07-28'] },
      ] })
    res.writeHead(404).end()
  })
  const owner = workspace(t)('owner', [origin])
  const { result } = await helper('describe', [owner], origin)
  const commands = result.split('\n').filter((line: string) => line.includes(': hermes mcp add'))
  assert.equal(commands.length, 2, result)
  assert.ok(commands[0].endsWith("hermes mcp add 'docs' --url '" + origin + "/mcp?x=a'\\''b&y=2'"))
  assert.ok(commands[1].endsWith("hermes mcp add 'docs' --url '" + origin + "/events'"))
  assert.equal(calls.filter(path => path === 'GET /card').length, 1)
  assert.ok(calls.includes('GET /redirect'))
  assert.ok(!calls.includes('GET /redirect-target'))
  assert.ok(calls.every(path => path.startsWith('GET ')))
  assert.equal(foreignHits, 0)
})
