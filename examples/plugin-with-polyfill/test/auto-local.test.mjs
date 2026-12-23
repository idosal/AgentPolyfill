// What plain --auto reads, and that it reads only files.
//   node --test examples/plugin-with-polyfill/test/auto-local.test.mjs
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '../../..')
const SCRIPT = join(HERE, '../add-polyfill.cjs')
const scratch = mkdtempSync(join(realpathSync(tmpdir()), 'auto-local-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

const write = (file, value) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n')
}
const mcp = mcpServers => ({ mcpServers })
const codex = '.codex-plugin/plugin.json'
const claude = '.claude-plugin/plugin.json'
const manifest = { name: 'acme-deploys', version: '1.0.0', description: 'Deploys' }
const events = "{ 'io.modelcontextprotocol/events': {} }"

// Every way the command could start a program or open a connection leaves a line in this file and fails.
const denied = join(scratch, 'denied')
const deny = join(scratch, 'deny.cjs')
write(deny, `
const refuse = name => function () {
  require('node:fs').appendFileSync(${JSON.stringify(denied)}, name + '\\n')
  throw Error('refused ' + name)
}
const cp = require('node:child_process')
// Git tells the command which files the repository ignores.
for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
  const real = cp[name]
  cp[name] = (program, ...rest) => program === 'git' ? real(program, ...rest) : refuse(name + ' ' + program)()
}
const net = require('node:net')
for (const name of ['connect', 'createConnection']) net[name] = refuse('net.' + name)
net.Socket.prototype.connect = refuse('socket')
require('node:dns').lookup = refuse('dns')
for (const lib of ['http', 'https']) for (const name of ['request', 'get']) require('node:' + lib)[name] = refuse(lib + '.' + name)
globalThis.fetch = refuse('fetch')
`)

/** A Git repository with a plugin in one of its folders, and other files beside it. */
function repository(files, folder = 'plugin', beside = {}) {
  const root = mkdtempSync(join(scratch, 'repo-'))
  const dir = join(root, folder)
  mkdirSync(join(root, '.git'))
  for (const [file, value] of Object.entries(files)) write(join(dir, file), value)
  for (const [file, value] of Object.entries(beside)) write(join(root, file), value)
  const run = (...args) => {
    const ran = spawnSync(process.execPath, ['--require', deny, SCRIPT, '--from', REPO, ...args], { cwd: dir, encoding: 'utf8' })
    return { ...ran, text: ran.stdout + ran.stderr }
  }
  const json = file => JSON.parse(readFileSync(join(dir, file), 'utf8'))
  return { root, dir, run, json, bundles: (host = 'codex') => {
    const file = join(dir, '.' + host + '-plugin/.add-polyfill.json')
    return existsSync(file) ? Object.keys(JSON.parse(readFileSync(file, 'utf8')).bundles ?? {}).sort() : []
  } }
}
function snapshot(dir) {
  return Object.fromEntries(readdirSync(dir, { recursive: true }).sort().map(name => {
    const file = join(dir, name)
    return [name, statSync(file).isFile() ? readFileSync(file, 'utf8') : '']
  }))
}
const untouched = () => assert.equal(existsSync(denied), false, existsSync(denied) ? readFileSync(denied, 'utf8') : '')
const ok = ran => { assert.equal(ran.status, 0, ran.text); return ran.text }
const node = (...args) => ({ command: 'node', args, cwd: '.' })

test('plain --auto starts no server and makes no request, with --check and for real', () => {
  const p = repository({ [codex]: manifest, [claude]: manifest, '.mcp.json': mcp({
    clock: node('./clock.mjs'), hidden: node('./hidden.mjs'), other: { command: 'acme-server', args: [] },
    remote: { url: 'https://mcp.example.org/mcp' }, local: { url: 'http://127.0.0.1:9/mcp' },
  }), 'clock.mjs': `server.registerCapabilities({ extensions: ${events} })`,
    'hidden.mjs': 'server.registerCapabilities(await features())' })
  const before = snapshot(p.root)
  for (const flags of [['--auto', '--check'], ['--source-only', '--check']]) {
    const preview = p.run(...flags)
    assert.equal(preview.status, 1, preview.text)
    assert.match(preview.text, /Nothing was written/)
    assert.deepEqual(snapshot(p.root), before)
  }
  const ran = p.run('--auto')
  assert.match(ok(ran), /No server was started or contacted/)
  assert.match(ran.text, /clock uses events \(clock\.mjs\)/)
  assert.deepEqual(p.bundles(), ['events'])
  assert.match(ok(p.run('--auto')), /Nothing changed/)
  ok(p.run('--auto', 'events'))
  untouched()
})

test('--probe is what contacts a server, and it names each one first', { timeout: 60000 }, async t => {
  const requests = []
  const server = createServer((req, res) => { requests.push(req.url); res.writeHead(401).end() }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.closeAllConnections(); server.close() })
  const url = 'http://127.0.0.1:' + server.address().port + '/secret-path'
  const root = mkdtempSync(join(scratch, 'probe-'))
  write(join(root, codex), manifest)
  write(join(root, '.mcp.json'), mcp({ docs: { url } }))
  const run = async (...args) => {
    const child = spawn(process.execPath, [SCRIPT, '--from', REPO, ...args], { cwd: root })
    let text = ''
    for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { text += data })
    const [status] = await once(child, 'close')
    return { status, text }
  }
  const plain = await run('--auto')
  assert.equal(plain.status, 1)
  assert.deepEqual(requests, [])
  const asked = await run('--auto', '--probe')
  assert.equal(asked.status, 1)
  assert.ok(requests.length)
  assert.match(asked.text, /contacts 127\.0\.0\.1/)
  assert.match(asked.text, /docs: .*sign-in/)
  assert.doesNotMatch(asked.text + plain.text, /secret-path/)
  assert.doesNotMatch(asked.text, /--auto --probe/)
})

test('a plugin with only an address is told which server, why, and the next command', () => {
  const p = repository({ [codex]: manifest, [claude]: manifest, '.mcp.json': mcp({ huggingface: { type: 'http', url: 'https://huggingface.co/mcp' } }) })
  const before = snapshot(p.root)
  const ran = p.run('--auto')
  assert.equal(ran.status, 1)
  assert.match(ran.text, /huggingface: .*only its address.*huggingface\.co/)
  assert.match(ran.text, /\n    node add-polyfill\.cjs --auto --probe --from \S+\n/)
  assert.match(ran.text, /If you know what it uses, name it \(apps, events, tasks, files or skills\)/)
  assert.match(ran.text, /\n    node add-polyfill\.cjs events --from \S+\n/)
  assert.match(ran.text, /Nothing was changed/)
  assert.deepEqual(snapshot(p.root), before)
  untouched()
})

const canDriveTerminal = process.platform !== 'win32' && spawnSync('python3', ['--version']).status === 0
const question = 'Contact 127.0.0.1 once to see what it supports? (y/N)'
/** Run in a terminal. `locked` refuses every request and program, as in the runs above. */
function terminal(p, args, steps, { locked = false, env = {} } = {}) {
  const ran = spawnSync('python3', [join(HERE, 'cli-terminal.py'), process.execPath, ...(locked ? ['--require', deny] : []), SCRIPT, '--from', REPO, ...args], {
    cwd: p.dir, input: JSON.stringify(steps), encoding: 'utf8',
    env: { ...process.env, AI_AGENT: '', CLAUDECODE: '', CODEX_SANDBOX: '', CURSOR_AGENT: '', GEMINI_CLI: '', CI: '', TERM: 'dumb', ...env } })
  assert.equal(ran.status, 0, ran.stderr)
  const result = JSON.parse(ran.stdout)
  assert.equal(result.restored, true, result.output)
  return result
}
/** An MCP server in a process of its own, and the requests it got. Status 0 never answers. */
async function publisher(t, status = 200) {
  const log = join(mkdtempSync(join(scratch, 'server-')), 'log')
  write(log, '')
  const child = spawn(process.execPath, ['-e', `
    require('node:http').createServer(async (req, res) => {
      let body = ''
      for await (const chunk of req) body += chunk
      const { id, method } = JSON.parse(body)
      require('node:fs').appendFileSync(${JSON.stringify(log)}, method + ' ' + (req.headers.authorization ?? '') + '\\n')
      if (${status}) res.writeHead(${status}, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id, result: {
        supportedVersions: ['2026-07-28'], capabilities: { extensions: ${events} } } }))
    }).listen(0, '127.0.0.1', function () { console.log(this.address().port) })`], { stdio: ['ignore', 'pipe', 'inherit'] })
  t.after(() => child.kill())
  const [port] = await once(child.stdout, 'data')
  return { url: `http://127.0.0.1:${String(port).trim()}/secret-path`, requests: () => readFileSync(log, 'utf8').split('\n').filter(Boolean) }
}

test('at a terminal, --auto contacts a server that has only an address after a yes, and only then', { skip: !canDriveTerminal, timeout: 120000 }, async t => {
  const server = await publisher(t)
  const p = repository({ [codex]: manifest, [claude]: manifest, '.mcp.json': mcp({ acme: { type: 'http', url: server.url },
    local: node('./local.mjs'), keyed: { type: 'http', url: 'https://keyed.example/mcp', headers: { 'x-key': 'SECRET' } } }),
  'local.mjs': "import { writeFileSync } from 'node:fs'\nwriteFileSync('started', '')\nserver.registerCapabilities(await features())" })
  const before = snapshot(p.root)
  for (const answer of ['\r', 'n\r', 'No\r']) {
    const ran = terminal(p, ['--auto'], [[question, answer]], { locked: true })
    assert.equal(ran.status, 1, ran.output)
    assert.match(ran.output, /acme is only an address here, and nothing in this repository says which code runs there/)
    assert.match(ran.output, /Read your files only\. No server was started or contacted\./)
    assert.match(ran.output, /--auto --probe/)
    assert.match(ran.output, /Nothing was changed/)
  }
  const stopped = terminal(p, ['--auto'], [[question, '\x1b']], { locked: true })
  assert.equal(stopped.status, 130, stopped.output)
  untouched()
  assert.deepEqual(server.requests(), [])
  assert.deepEqual(snapshot(p.root), before)

  const preview = terminal(p, ['--auto', '--check'], [[question, 'y\r']])
  assert.equal(preview.status, 1, preview.output)
  assert.match(preview.output, /acme uses events \(from its answer\)/)
  assert.deepEqual(snapshot(p.root), before)
  // Both hosts declare the server, and it is asked once, without a sign-in.
  assert.deepEqual(server.requests(), ['server/discover '])

  const ran = terminal(p, ['--auto'], [[question, 'what\r'], [question, 'Yes\r']])
  assert.equal(ran.status, 0, ran.output)
  assert.match(ran.output, /Read your files\. Asking 127\.0\.0\.1 what it supports\. No server is started\./)
  assert.doesNotMatch(ran.output, /No server was started or contacted|SECRET|secret-path/)
  assert.deepEqual([p.bundles(), p.bundles('claude')], [['events'], ['events']])
  assert.equal(server.requests().length, 2)
  assert.equal(existsSync(join(p.dir, 'started')), false)
  // Only a run of --probe leaves a server out.
  assert.equal(existsSync(join(p.dir, 'lib/events/bundle.json')) && 'skipServers' in p.json('lib/events/bundle.json'), false)

  // The same servers are not asked about again, and another address is.
  const again = terminal(p, ['--auto'], [], { locked: true })
  assert.equal(again.status, 0, again.output)
  assert.doesNotMatch(again.output, /once to see/)
  write(join(p.dir, '.mcp.json'), mcp({ ...p.json('.mcp.json').mcpServers, more: { type: 'http', url: 'https://more.example/mcp' } }))
  const more = terminal(p, ['--auto'], [['Contact 127.0.0.1 and more.example once to see what they support? (y/N)', 'n\r']], { locked: true })
  assert.equal(more.status, 0, more.output)
  untouched()
  assert.equal(server.requests().length, 2)
  assert.deepEqual(p.bundles(), ['events'])
})

test('a yes takes no copy out, and an answer that settles nothing is explained', { skip: !canDriveTerminal, timeout: 60000 }, async t => {
  const server = await publisher(t)
  const p = repository({ [codex]: manifest, '.mcp.json': mcp({ jobs: node('./jobs.mjs') }),
    'jobs.mjs': "server.registerCapabilities({ extensions: { 'io.modelcontextprotocol/tasks': {} } })" })
  ok(p.run('--auto'))
  write(join(p.dir, '.mcp.json'), mcp({ acme: { url: server.url } }))
  const ran = terminal(p, ['--auto'], [[question, 'y\r']])
  assert.equal(ran.status, 0, ran.output)
  assert.match(ran.output, /kept tasks, which was not found in your servers' code or answers/)
  assert.deepEqual(p.bundles(), ['events', 'tasks'])

  const closed = await publisher(t, 401)
  const q = repository({ [codex]: manifest, '.mcp.json': mcp({ acme: { url: closed.url } }) })
  const refused = terminal(q, ['--auto'], [[question, 'y\r']])
  assert.equal(refused.status, 1, refused.output)
  assert.match(refused.output, /What your servers did not say:\n {2}acme: 127\.0\.0\.1 asks for a sign-in, and this command has none to give\./)
  assert.match(refused.output, /If you know what it uses, name it/)
  assert.doesNotMatch(refused.output, /--probe/)
})

test('a server that is down or silent ends in a reason and a next step, and the code still counts', { skip: !canDriveTerminal, timeout: 60000 }, async t => {
  const silent = await publisher(t, 0)
  for (const [url, reason] of [['http://127.0.0.1:9/mcp', 'could not be reached'], [silent.url, 'gave no answer within 10 seconds']]) {
    const p = repository({ [codex]: manifest, '.mcp.json': mcp({ acme: { url } }) })
    const before = snapshot(p.root)
    const from = Date.now()
    const ran = terminal(p, ['--auto'], [[question, 'y\r']])
    assert.ok(Date.now() - from < 15000)
    assert.equal(ran.status, 1, ran.output)
    assert.match(ran.output, new RegExp(`acme: 127\\.0\\.0\\.1 ${reason}\\.`))
    assert.match(ran.output, /To ask again, run the line below\. It contacts 127\.0\.0\.1:\n\n {4}node .*--auto --probe/)
    assert.match(ran.output, /If you know what it uses, name it/)
    assert.doesNotMatch(ran.output, /\n\s+at |Error:/)
    assert.deepEqual(snapshot(p.root), before)
  }
  const p = repository({ [codex]: manifest, '.mcp.json': mcp({ acme: { url: 'http://127.0.0.1:9/mcp' }, clock: node('./clock.mjs') }),
    'clock.mjs': `server.registerCapabilities({ extensions: ${events} })` })
  const ran = terminal(p, ['--auto'], [[question, 'y\r']])
  assert.equal(ran.status, 0, ran.output)
  assert.match(ran.output, /clock uses events \(clock\.mjs\)/)
  assert.match(ran.output, /acme: 127\.0\.0\.1 could not be reached/)
  assert.deepEqual(p.bundles(), ['events'])
})

test('a run that nobody watches is never asked', { skip: !canDriveTerminal }, () => {
  const p = repository({ [codex]: manifest, '.mcp.json': mcp({ acme: { url: 'https://mcp.example.org/mcp' } }) })
  for (const [args, env] of [[['--auto', '--no-input']], [['--auto'], { CI: '1' }], [['--auto'], { CLAUDECODE: '1' }], [['--source-only']]]) {
    const ran = terminal(p, args, [], { locked: true, env })
    assert.equal(ran.status, 1, ran.output)
    assert.match(ran.output, /Read your files only/)
    assert.doesNotMatch(ran.output, /once to see/)
  }
  assert.doesNotMatch(terminal(p, ['--auto', 'events', '--check'], [], { locked: true }).output, /once to see/)
  // An answer that is piped in is not a person at a terminal.
  const piped = spawnSync(process.execPath, ['--require', deny, SCRIPT, '--from', REPO, '--auto'], { cwd: p.dir, encoding: 'utf8', input: 'y\n',
    env: { ...process.env, AI_AGENT: '', CLAUDECODE: '', CODEX_SANDBOX: '', CURSOR_AGENT: '', GEMINI_CLI: '', CI: '' } })
  assert.equal(piped.status, 1, piped.stderr)
  assert.match(piped.stdout, /Read your files only/)
  assert.match(piped.stderr, /--auto --probe/)
  assert.doesNotMatch(piped.stdout, /once to see/)
  untouched()
})

const worker = {
  'worker/src/names.ts': "export const EVENTS = 'io.modelcontextprotocol/events'\nexport const MODERN = ['2026-07-28']\n",
  'worker/src/index.ts': `
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { EVENTS, MODERN } from './names.js'
import pkg from '../package.json'
export class Acme extends McpAgent {
  server = new McpServer({ name: 'acme', version: pkg.version }, { capabilities: { tools: {}, extensions: { [EVENTS]: {} } } })
  async init() {
    const half = this.width / this.height
    this.server.registerTool('now', { description: 'Now' }, async () => ({ content: [] }))
  }
}
export default { fetch: (request: Request, env: Env) => Acme.serve('/mcp').fetch(request, env) }
`,
}
const remote = { [codex]: manifest, '.mcp.json': mcp({ acme: { url: 'https://mcp.acme.example/mcp' } }) }

test('an address is matched to the code a deployment file in the repository runs there', () => {
  for (const [name, config, url] of [
    ['wrangler.jsonc', '{\n  // the worker\n  "name": "acme", "main": "src/index.ts",\n  "routes": [{ "pattern": "mcp.acme.example", "custom_domain": true },],\n}'],
    ['wrangler.toml', 'name = "acme"\nmain = "src/index.ts" # entry\n\n[env.production]\nroutes = [\n  "https://mcp.acme.example/*",\n]\n'],
    ['wrangler.toml', 'name = "acme"\nmain = "src/index.ts"\n[[routes]]\npattern = "*.acme.example/mcp*"\nzone_name = "acme.example"\n'],
    ['wrangler.json', { name: 'acme', main: 'src/index.ts' }, 'https://acme.team.workers.dev/mcp'],
    ['fly.toml', "app = 'acme'\n", 'https://acme.fly.dev/mcp'],
    ['server.json', { name: 'io.github.acme/acme', remotes: [{ type: 'streamable-http', url: 'https://mcp.acme.example/mcp' }] }],
  ]) {
    const files = url ? { ...remote, '.mcp.json': mcp({ acme: { url, headers: { Authorization: 'Bearer ${ACME}' } } }) } : remote
    const p = repository(files, 'plugins/acme', { ...worker, ['worker/' + name]: config })
    const ran = p.run('--auto')
    assert.match(ok(ran), /acme uses events \(\.\.\/\.\.\/worker\/src\/index\.ts, which \.\.\/\.\.\/worker\/[\w.]+ runs at /, name)
    assert.deepEqual(p.bundles(), ['events'], name)
  }
  untouched()
})

test('code that nothing ties to the address is named, never assumed', () => {
  for (const [name, beside] of Object.entries({
    'no deployment file': worker,
    'another address': { ...worker, 'worker/wrangler.toml': 'name = "acme"\nmain = "src/index.ts"\nroute = "mcp.other.example/*"\n' },
    'a longer host': { ...worker, 'worker/wrangler.toml': 'name = "acme"\nmain = "src/index.ts"\nroute = "acme.example/*"\n' },
    'two workers': { ...worker, 'worker/wrangler.toml': 'main = "src/index.ts"\nroute = "mcp.acme.example/*"\n',
      'second/wrangler.toml': 'main = "index.ts"\nroute = "mcp.acme.example/*"\n', 'second/index.ts': 'export default {}' },
  })) {
    const p = repository(remote, 'plugin', beside)
    const ran = p.run('--auto')
    assert.equal(ran.status, 1, name)
    assert.deepEqual(p.bundles(), [], name)
    assert.match(ran.text, /acme: /, name)
    assert.match(ran.text, /\.\.\/worker\/src\/index\.ts uses events/, name)
    assert.match(ran.text, /node add-polyfill\.cjs events --from \S+\n/, name)
  }
  // Another repository inside this one, installed packages, tests and bundled copies are not the author's server.
  const p = repository(remote, 'plugin', Object.fromEntries(['nested', 'node_modules/x', 'test'].flatMap(dir =>
    Object.entries(worker).map(([file, text]) => [dir + '/' + file, text])).concat([['nested/.git', 'gitdir: x']])))
  assert.doesNotMatch(p.run('--auto').text, /uses events/)
  untouched()
})

test('servers created in functions count, and those created in some cases are only mentioned', () => {
  const p = repository({ [codex]: manifest, '.mcp.json': mcp({
    http: node('--import', 'tsx', './http.ts'), flagged: node('./flagged.mjs'), low: node('./low.mjs'), built: node('./dist/server.js'),
  }), 'http.ts': `
import { setup } from './setup.js'
app.post('/mcp', async (req, res) => {
  const extensions = ${events}
  const server = new McpServer({ name: 'http', version: '1' }, { capabilities: { extensions } })
  setup(server)
})`, 'setup.ts': "export { setup } from './views.js'",
    'views.ts': "export function setup(target: McpServer) {\n  target.registerTool('chart', { _meta: { ui: { resourceUri: 'ui://http/chart' } } }, draw)\n}",
    'flagged.mjs': "const server = new McpServer({ name: 'f' })\nif (process.env.JOBS) server.registerCapabilities({ extensions: { 'io.modelcontextprotocol/tasks': {} } })",
    'low.mjs': `
const TOOLS = [{ name: 'view', _meta: { ui: { resourceUri: 'ui://low/view' } } }]
export const build = () => {
  const server = new Server({ name: 'low' }, { capabilities: { tools: {}, extensions: { 'io.modelcontextprotocol/files': {} } } })
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }))
  server.setRequestHandler(CallToolRequestSchema, async request => run(request))
  return server
}`, 'src/server.ts': "server.registerCapabilities({ resources: {}, extensions: { 'io.modelcontextprotocol/skills': {} } })" })
  const ran = p.run('--auto')
  assert.match(ok(ran), /http uses apps and events \(http\.ts\)/)
  assert.match(ran.text, /low uses apps and files \(low\.mjs\)/)
  assert.match(ran.text, /built uses skills \(src\/server\.ts\)/)
  assert.match(ran.text, /flagged: .*tasks only in some cases/)
  assert.deepEqual(p.bundles(), ['events', 'files', 'skills'])
  untouched()
})

test('a handler written by hand counts for what it always answers', () => {
  const app = "[{ name: 'view', _meta: { ui: { resourceUri: 'ui://acme/view' } } }]"
  const p = repository({ [claude]: manifest, '.mcp.json': mcp({
    fields: node('./fields.mjs'), era: node('./era.mjs'), some: node('./some.mjs'), off: { ...node('./off.mjs'), disabled: true },
  }),
  // A conditional spread can change only the fields it names.
  'fields.mjs': `const capabilities = { tools: {}, extensions: ${events} }
const extra = { ttlMs: 0 }
function handle(method, modern) {
  switch (method) {
    case 'server/discover': return { result: { ...(modern && extra), supportedVersions: ['2026-07-28'], capabilities } }
    case 'tools/list': return { result: { ...(modern && extra), tools: [] } }
  }
}
process.stdin.on('data', line => reply(handle(JSON.parse(line).method, true)))`,
  // A branch on the method that answers nothing is not a handler.
  'era.mjs': `let era
if (msg.method === 'initialize') era = 'legacy'
if (msg.method === 'tools/list') { if (msg.cursor) throw Error('One page'); reply({ id }); }
server.registerCapabilities({ extensions: { 'io.modelcontextprotocol/tasks': {} } })`,
  // An answer given only in one mode is not what the server uses.
  'some.mjs': `if (method === 'tools/list') {
  if (mode === 'app') reply.result = { tools: ${app} }
  else reply.result = { tools: [] }
}`,
  'off.mjs': `server.registerCapabilities({ extensions: { 'io.modelcontextprotocol/skills': {} } })` })
  const ran = p.run('--auto', '--check')
  assert.match(ran.text, /fields uses events \(fields\.mjs\)/)
  assert.doesNotMatch(ran.text, /fields: /)
  assert.match(ran.text, /era uses tasks \(era\.mjs\)/)
  assert.match(ran.text, /some: some\.mjs uses apps only in some cases/)
  assert.match(ran.text, /off: the plugin turns it off/)
  assert.doesNotMatch(ran.text, /off uses|some uses|apps bundled|skills bundled/)
  untouched()
})

test('Python servers are read, from a script, a module, uv and FastMCP', () => {
  const python = {
    'events_server.py': 'from fastmcp import FastMCP\nfrom fastmcp_events import EventsExtension\n\n# TasksExtension()\nmcp = FastMCP("e")\nmcp.add_extension(EventsExtension())\n\nif __name__ == "__main__":\n    mcp.run()\n',
    'src/acme/__init__.py': '',
    'src/acme/names.py': 'PREFIX = "io.modelcontextprotocol/"\n',
    'src/acme/server.py': '"""Docs: "io.modelcontextprotocol/events": {}"""\nfrom .names import PREFIX\nfrom mcp.server import Server\n\ndef build():\n    return Server("a", capabilities=ServerCapabilities(\n        extensions={PREFIX + "tasks": {}, **{}},\n    ))\n',
    'skills.py': 'from pathlib import Path\nfrom mcp.server import MCPServer\nfrom mcp.extensions.skills.server import Skills\n\nmcp = MCPServer("s", extensions=[Skills(Path(__file__).parent / "skills")])\n',
    'views.py': 'from fastmcp import FastMCP\nfrom fastmcp.apps import AppConfig\nmcp = FastMCP("v")\n\n@mcp.tool(app=AppConfig(resource_uri="ui://v/main.html"))\ndef show() -> str:\n    return "x"\n\n@mcp.tool(app=AppConfig(resource_uri="ui://v/main.html", visibility=["app"]))\ndef hidden() -> str:\n    return "y"\n',
    'plain.py': 'from fastmcp import FastMCP\nmcp = FastMCP("p")\n\n@mcp.tool\ndef add(a: int, b: int) -> int:\n    return a + b\n',
    'maybe.py': 'import os\nfrom fastmcp import FastMCP\nfrom fastmcp_tasks import TasksExtension\nmcp = FastMCP("m")\nif os.environ.get("JOBS"):\n    mcp.add_extension(TasksExtension())\n',
  }
  const p = repository({ [codex]: manifest, ...python, '.mcp.json': mcp({
    feed: { command: 'python3', args: ['-u', 'events_server.py'], cwd: '.' },
    jobs: { command: 'python', args: ['-m', 'acme.server'], cwd: './src' },
    guides: { command: 'uv', args: ['run', '--with', 'mcp', 'skills.py'], cwd: '.' },
    views: { command: 'uv', args: ['run', 'fastmcp', 'run', 'views.py:mcp'], cwd: '.' },
    plain: { command: 'python3', args: ['plain.py'], cwd: '.' },
    maybe: { command: 'python3', args: ['maybe.py'], cwd: '.' },
  }) })
  const ran = p.run('--auto')
  assert.match(ok(ran), /feed uses events \(events_server\.py\)/)
  assert.match(ran.text, /jobs uses tasks \(src\/acme\/server\.py\)/)
  assert.match(ran.text, /guides uses skills \(skills\.py\)/)
  assert.match(ran.text, /views uses apps \(views\.py\)/)
  assert.match(ran.text, /plain uses none/)
  assert.match(ran.text, /maybe: .*tasks only in some cases/)
  assert.deepEqual(p.bundles(), ['events', 'skills', 'tasks'])
  untouched()
})

test('a package the plugin runs is read when it is in the repository, and named when it is not', () => {
  const p = repository({ [codex]: manifest, '.mcp.json': mcp({
    here: { command: 'npx', args: ['-y', '@acme/feed@latest', '--stdio'] }, py: { command: 'uvx', args: ['acme-jobs'] },
    there: { command: 'npx', args: ['-y', '@else/server'] }, binary: { command: './bin/server', args: ['private-argument'] },
  }) }, 'plugin', {
    'packages/feed/package.json': { name: '@acme/feed', bin: { feed: 'dist/cli.js' } },
    'packages/feed/src/cli.ts': `server.registerCapabilities({ extensions: ${events} })`,
    'python/pyproject.toml': '[project]\nname = "acme_jobs"\n\n[project.scripts]\nacme-jobs = "acme_jobs.main:run"\n',
    'python/src/acme_jobs/main.py': 'from fastmcp_tasks import TasksExtension\nmcp.add_extension(TasksExtension())\n',
  })
  const ran = p.run('--auto')
  assert.match(ok(ran), /here uses events \(\.\.\/packages\/feed\/src\/cli\.ts\)/)
  assert.match(ran.text, /py uses tasks \(\.\.\/python\/src\/acme_jobs\/main\.py\)/)
  assert.match(ran.text, /there: .*@else\/server.*not in this repository/)
  assert.match(ran.text, /binary: .*JavaScript, TypeScript and Python/)
  assert.doesNotMatch(ran.text, /private-argument/)
  untouched()
})

test('a run that finds less keeps every copy and its settings', () => {
  const p = repository({ [codex]: manifest, '.mcp.json': mcp({ feed: node('./feed.mjs'), clock: node('./clock.mjs') }),
    'feed.mjs': `server.registerCapabilities({ resources: {}, extensions: { 'io.modelcontextprotocol/events': {}, 'io.modelcontextprotocol/skills': {} } })`,
    'clock.mjs': "const server = new McpServer({ name: 'clock' }, { capabilities: { tools: {} } })" })
  ok(p.run('--auto'))
  assert.deepEqual(p.bundles(), ['events', 'skills'])
  const settings = join(p.dir, 'lib/events/bundle.json')
  write(settings, { ask: true, skipServers: ['clock'] })
  // The code moves behind an address, so nothing says what the server uses any more.
  write(join(p.dir, '.mcp.json'), { mcpServers: { ...p.json('.mcp.json').mcpServers, feed: { url: 'https://mcp.example.org/mcp' } } })
  const ran = p.run('--auto')
  assert.match(ok(ran), /feed: .*only its address/)
  assert.match(ran.text, /kept events and skills, because your files do not say everything/)
  assert.deepEqual(p.bundles(), ['events', 'skills'])
  assert.deepEqual(JSON.parse(readFileSync(settings, 'utf8')), { ask: true, skipServers: ['clock'] })
  // The author's own list stays, also when the code of a server on it uses the polyfill.
  write(join(p.dir, 'clock.mjs'), `server.registerCapabilities({ extensions: ${events} })`)
  assert.match(ok(p.run('--auto')), /skipServers in lib\/events\/bundle\.json leaves out clock, whose code uses events/)
  assert.deepEqual(JSON.parse(readFileSync(settings, 'utf8')), { ask: true, skipServers: ['clock'] })
  // Code that no longer uses one says how to take it out, and takes nothing out itself.
  write(join(p.dir, '.mcp.json'), { mcpServers: { ...p.json('.mcp.json').mcpServers, feed: undefined } })
  const less = p.run('--auto')
  assert.match(ok(less), /skills.*was not found.*\n\n    node add-polyfill\.cjs --remove skills@codex/)
  assert.deepEqual(p.bundles(), ['events', 'skills'])
  const prune = p.run('--auto', '--prune')
  assert.equal(prune.status, 1)
  assert.match(prune.text, /--auto --probe --prune/)
  assert.deepEqual(p.bundles(), ['events', 'skills'])
  untouched()
})

test('a Codex server whose code shows Skills and no tools gets the relay, and keeps it while its code cannot be read', () => {
  const docs = node('./docs.mjs')
  const p = repository({ [codex]: manifest, '.mcp.json': mcp({ docs }) })
  const code = tools => write(join(p.dir, 'docs.mjs'), `server.registerCapabilities({ resources: {}, ${tools}extensions: { 'io.modelcontextprotocol/skills': {} } })`)
  const launch = () => p.json('.mcp.json').mcpServers.docs
  code('')
  assert.match(ok(p.run('--auto')), /docs uses skills \(docs\.mjs\)/)
  assert.deepEqual(launch().args, ['./lib/skills/stdio.mjs', 'node', './docs.mjs'])
  assert.match(ok(p.run('--auto')), /Nothing changed/)
  write(join(p.dir, 'docs.mjs'), 'server.registerCapabilities(await features())')
  ok(p.run('--auto'))
  assert.deepEqual(launch().args, ['./lib/skills/stdio.mjs', 'node', './docs.mjs'])
  assert.deepEqual(p.bundles(), ['skills'])
  // Only tools make the launcher needless. Code that shows neither them nor Skills does not take it away.
  write(join(p.dir, 'docs.mjs'), 'server.registerCapabilities({ resources: {} })')
  ok(p.run('--auto'))
  assert.deepEqual(launch().args, ['./lib/skills/stdio.mjs', 'node', './docs.mjs'])
  code('tools: {}, ')
  ok(p.run('--auto'))
  assert.deepEqual(launch(), docs)
  assert.deepEqual(p.bundles(), ['skills'])
  untouched()
})

/** One plugin with a server for each case. Returns what the run says about each of them. */
function servers(cases) {
  const files = { [codex]: manifest, '.mcp.json': mcp(Object.fromEntries(Object.entries(cases).map(([name, value]) => {
    const file = typeof value === 'string' ? name + '/server.mjs' : Object.keys(value)[0]
    return [name, file.endsWith('.py') ? { command: 'python3', args: ['./' + file], cwd: '.' } : node('./' + file)]
  }))) }
  for (const [name, value] of Object.entries(cases)) Object.assign(files, typeof value === 'string' ? { [name + '/server.mjs']: value } : value)
  const ran = repository(files).run('--auto', '--check')
  untouched()
  return Object.fromEntries(Object.keys(cases).map(name => [name, {
    uses: new RegExp(`^  ${name} uses (.*) \\(`, 'm').exec(ran.text)?.[1], open: new RegExp(`^  ${name}: (.*)`, 'm').exec(ran.text)?.[1],
  }]))
}
const sdk = "import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'\n"
const made = sdk + "const server = new McpServer({ name: 'acme', version: '1' })\n"
const view = "{ _meta: { ui: { resourceUri: 'ui://acme/chart' } } }"
const declares = `registerCapabilities({ extensions: ${events} })`

test('code that no rule covers is a question, never "uses none"', () => {
  const py = 'from fastmcp import FastMCP\n'
  const seen = servers({
    helper: made + "import { registerServerEvents } from '@acme/kit'\nregisterServerEvents(server)",
    handlers: made + "import { registerEventHandlers } from '@acme/kit'\nregisterEventHandlers(server)",
    bag: made + "import { addEvents } from '@acme/kit'\naddEvents({ server, store })",
    wrapped: sdk + "import { withEvents } from '@acme/kit'\nconst server = withEvents(new McpServer({ name: 'acme' }))\nserver.registerTool('now', {}, now)",
    factory: "import { createMcp } from '@acme/kit'\nconst server = createMcp({ events: true })\nserver.registerTool('now', {}, now)",
    pushed: `import { Server } from '@modelcontextprotocol/sdk/server/index.js'\nconst TOOLS = []\nTOOLS.push({ name: 'chart', ...${view} })\nconst server = new Server({ name: 'acme' }, { capabilities: { tools: {} } })\nserver.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }))`,
    later: sdk + "const ext = {}\next['io.modelcontextprotocol/events'] = {}\nconst server = new McpServer({ name: 'acme' }, { capabilities: { extensions: ext } })",
    bound: made + `const add = server.registerTool.bind(server)\nadd('chart', ${view}, draw)`,
    alias: made + "import '@/events'\nserver.registerTool('now', {}, now)",
    markup: { 'markup/server.ts': made + "import './views.js'", 'markup/views.tsx': 'export const View = () => <b>Hi</b>' },
    mount: { 'mount/server.py': py + 'from acme_github import github\nmcp = FastMCP("acme")\nmcp.mount(github)' },
    given: { 'given/server.py': 'from mcp.server import MCPServer\nfrom acme_ext import extension\nmcp = MCPServer("acme", extensions=[extension])' },
    built: { 'built/server.py': 'from mcp.server import MCPServer\nmcp = MCPServer("acme", extensions=build())' },
    provider: { 'provider/server.py': py + 'from fastmcp.server.providers import FileSystemProvider\nmcp = FastMCP("acme", providers=[FileSystemProvider("parts")])' },
    lists: { 'lists/server.py': 'from mcp.server.lowlevel import Server\nfrom acme.tools import list_tools\nserver = Server("acme", on_list_tools=list_tools)' },
    install: { 'install/server.py': py + 'import acme_events\nmcp = FastMCP("acme")\nacme_events.install(mcp)' },
  })
  for (const [name, { uses, open }] of Object.entries(seen)) {
    assert.equal(uses, undefined, name)
    assert.ok(open, name)
  }
  assert.match(seen.pushed.open, /names apps in a way/)
  assert.match(seen.later.open, /names events in a way/)
  assert.match(seen.alias.open, /loads @\/events, which --auto could not read/)
  assert.match(seen.markup.open, /loads markup\/views\.tsx, which --auto could not read/)
})

test('the usual ways to write a server are read in full', () => {
  const seen = servers({
    parameter: { 'parameter/server.mjs': made + "import { charts } from './charts.mjs'\ncharts(server)", 'parameter/charts.mjs': `export function charts(s) { s.registerTool('chart', ${view}, draw) }` },
    each: { 'each/server.mjs': made + "import { views } from './views.mjs'\nviews.forEach(add => add(server))", 'each/views.mjs': `export const views = [on => on.registerTool('chart', ${view}, draw)]` },
    fields: { 'fields/server.ts': made + "import { charts } from './charts.js'\ncharts({ app: server, db })", 'fields/charts.ts': `export function charts({ app, db }: Deps): void { app.registerTool<Args>('chart', ${view}, draw) }` },
    data: { 'data/server.mjs': made + `import pkg from './package.json' with { type: 'json' }\nserver.server.${declares}`, 'data/package.json': { name: 'data' } },
    optional: made + `server?.registerTool('chart', ${view}, draw)`,
    official: made + `import { registerAppTool, registerAppResource } from '@modelcontextprotocol/ext-apps/server'\nconst resourceUri = 'ui://acme/chart'\nregisterAppTool(server, 'chart', { _meta: { ui: { resourceUri } } }, draw)\nregisterAppResource(server, resourceUri, resourceUri, {}, read)\nawait server.connect(new StdioServerTransport())`,
    typed: { 'typed/server.ts': `import { Server } from '@modelcontextprotocol/sdk/server/index.js'\nconst server = new Server<Request, Note, Result>({ name: 'acme' }, { capabilities: { extensions: ${events} } })` },
    handler: `import { createMcpHandler } from 'mcp-handler'\nexport const GET = createMcpHandler(server => { server.registerTool('now', {}, now) }, { capabilities: { extensions: ${events} } })`,
    extended: sdk + `class Acme extends McpServer { constructor() { super({ name: 'acme' }, { capabilities: { extensions: ${events} } }) } }\nconst server = new Acme()\nserver.registerTool('now', {}, now)`,
    halves: made + `let n = 0\nconst half = n++ / 2 // don't round\nif (name) /['"]/.test(name)\nserver.server.${declares}`,
    sessions: sdk + `const sessions = new Map()\nfunction create() { const server = new McpServer({ name: 'acme' }); server.server.${declares}; return server }\napp.post('/mcp', async (req, res) => {\n  if (!req.body) return res.end()\n  const server = create()\n  sessions.set(req.id, { server })\n  await server.connect(transport)\n})`,
    kept: { 'kept/server.py': 'from fastmcp import FastMCP\nfrom fastmcp_events import EventsExtension\nmcp = FastMCP("acme")\nevents = EventsExtension()\nmcp.add_extension(events)\n@mcp.tool\ndef now(): pass' },
    parts: { 'parts/server.py': 'from fastmcp import FastMCP\nfrom shared import add_events\nmcp = FastMCP("acme")\nadd_events(mcp)\nmcp.run()', 'parts/shared.py': 'from fastmcp_events import EventsExtension\nfrom fastmcp_tasks import TasksExtension\ndef add_events(server):\n    server.add_extension(EventsExtension())\ndef add_tasks(server):\n    server.add_extension(TasksExtension())' },
  })
  for (const [name, { uses, open }] of Object.entries(seen)) {
    assert.equal(uses, ['parameter', 'each', 'fields', 'optional', 'official'].includes(name) ? 'apps' : 'events', name)
    // A function that is only a parameter here could do more with the server.
    assert.equal(open, name === 'each' ? 'it may use more, because each/server.mjs decides part of what the server supports when it runs.' : undefined, name)
  }
})

test('code counts by whether the server runs it', () => {
  const tasks = "registerCapabilities({ extensions: { 'io.modelcontextprotocol/tasks': {} } })"
  const python = 'import os\nfrom fastmcp import FastMCP\nfrom fastmcp_events import EventsExtension\nmcp = FastMCP("acme")\n'
  const seen = servers({
    unused: { 'unused/server.mjs': made + "import { addEvents } from './kit.mjs'\naddEvents(server)", 'unused/kit.mjs': `export function addEvents(server) { server.server.${declares} }\nexport function addTasks(server) { server.server.${tasks} }` },
    space: { 'space/server.mjs': made + "import * as kit from './kit.mjs'\nkit.addEvents(server)", 'space/kit.mjs': `export * from './all.mjs'`, 'space/all.mjs': `export const addEvents = server => { server.server.${declares} }\nexport const addTasks = server => { server.server.${tasks} }` },
    common: { 'common/server.cjs': "const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js')\nconst { addEvents } = require('./kit.cjs')\nconst server = new McpServer({ name: 'acme' })\naddEvents(server)", 'common/kit.cjs': `function addEvents(server) { server.server.${declares} }\nfunction addTasks(server) { server.server.${tasks} }\nmodule.exports = { addEvents, addTasks }` },
    called: made + `function enable(server) { server.server.${declares} }\nif (process.env.EVENTS) enable(server)`,
    loaded: { 'loaded/server.mjs': made + "if (process.env.EVENTS) await import('./events.mjs')", 'loaded/events.mjs': `import { server } from './shared.mjs'\nserver.server.${declares}`, 'loaded/shared.mjs': 'export let server' },
    early: made + `function setup() {\n  if (!process.env.EVENTS) return\n  server.server.${declares}\n}\nsetup()\nawait server.connect(transport)`,
    guarded: sdk + `async function main() {\n  if (!process.env.TOKEN) return\n  const server = new McpServer({ name: 'acme' })\n  server.server.${declares}\n  await server.connect(transport)\n}\nmain()`,
    pyCalled: { 'pycalled/server.py': python + 'def install(mcp):\n    mcp.add_extension(EventsExtension())\nif os.environ.get("EVENTS"):\n    install(mcp)' },
    pyEarly: { 'pyearly/server.py': python + 'def install():\n    if not os.environ.get("EVENTS"):\n        return\n    mcp.add_extension(EventsExtension())\ninstall()\nmcp.run()' },
  })
  for (const [name, { uses, open }] of Object.entries(seen)) {
    const some = ['called', 'loaded', 'early', 'pyCalled', 'pyEarly'].includes(name)
    assert.equal(uses, some ? undefined : 'events', name)
    if (some) assert.match(open ?? '', /uses events only in some cases/, name)
    else assert.equal(open, undefined, name)
  }
})

test('commands are followed to their file, and no argument is printed as a name', () => {
  const code = `server.${declares}`
  const p = repository({ [claude]: manifest, 'js/package.json': { name: '@acme/js', bin: 'index.js', scripts: { start: 'node index.js' } }, 'js/index.js': code,
    'py/pyproject.toml': '[project]\nname = "acme-mcp"\n[project.scripts]\nacme-mcp = "acme_mcp:main"\n',
    'py/acme_mcp.py': 'from fastmcp import FastMCP\nfrom fastmcp_events import EventsExtension\nmcp = FastMCP("acme")\nmcp.add_extension(EventsExtension())\ndef main(): mcp.run()',
    '.mcp.json': mcp({
      uvx: { command: 'uvx', args: ['--from', '${CLAUDE_PLUGIN_ROOT}/py', 'acme-mcp'] }, npx: { command: 'npx', args: ['-y', './js'], cwd: '.' },
      memory: node('--max-old-space-size', '4096', './js/index.js'), title: node('--title', 'SECRET-title', './js/index.js'),
      other: { command: 'uv', args: ['run', 'other-server'], cwd: 'py' }, script: { command: 'bun', args: ['run', 'start'], cwd: 'js' },
      token: { command: 'npx', args: ['-y', '--//npm.example/:_authToken', 'SECRET-token', '@acme/server'] }, outside: { ...node('index.js'), cwd: '../other' },
    }) })
  const { text } = p.run('--auto', '--check')
  for (const name of ['uvx', 'npx', 'memory', 'title']) assert.match(text, new RegExp(`^  ${name} uses events \\((?:js/index\\.js|py/acme_mcp\\.py)\\)`, 'm'), name)
  assert.match(text, /other: it runs the package other-server, whose code is not in this repository/)
  assert.match(text, /script: --auto reads JavaScript, TypeScript and Python, and its command starts something else/)
  assert.match(text, /token: its command has an option that --auto does not know/)
  assert.match(text, /outside: its working folder is outside the plugin's folder/)
  assert.doesNotMatch(text, /SECRET/)
  untouched()
})

test('the commands it prints work for the hosts of the plugin', () => {
  const some = made + `if (process.env.CHARTS) server.registerTool('chart', ${view}, draw)\nif (process.env.JOBS) server.server.registerCapabilities({ extensions: { 'io.modelcontextprotocol/tasks': {} } })`
  const on = host => repository({ [host]: manifest, '.mcp.json': mcp({ some: node('./some.mjs') }), 'some.mjs': some }).run('--auto', '--check').text
  assert.match(on(claude), /name it:\n\n.* apps(?: |\n)/)
  assert.match(on(codex), /name it:\n\n.* tasks(?: |\n)/)
  untouched()
})

test('servers that use nothing are a finished answer', () => {
  const p = repository({ [codex]: manifest, '.mcp.json': mcp({ plain: node('./plain.mjs') }),
    'plain.mjs': "const server = new McpServer({ name: 'plain' })\nserver.registerTool('add', { description: 'Add' }, add)" })
  const before = snapshot(p.root)
  assert.match(ok(p.run('--auto')), /plain uses none[\s\S]*Nothing was changed/)
  assert.deepEqual(snapshot(p.root), before)
  untouched()
})
