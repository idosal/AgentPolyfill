// What plain --auto reads, and that it reads only files.
//   node --test examples/plugin-with-polyfill/test/auto-local.test.mjs
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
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
  const { spawn } = await import('node:child_process')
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
  const p = repository({ [codex]: manifest, '.mcp.json': mcp({ huggingface: { url: 'https://huggingface.co/mcp' } }) })
  const before = snapshot(p.root)
  const ran = p.run('--auto')
  assert.equal(ran.status, 1)
  assert.match(ran.text, /huggingface: .*only its address.*huggingface\.co/)
  assert.match(ran.text, /\n    node add-polyfill\.cjs --auto --probe --from \S+\n/)
  assert.match(ran.text, /\n    node add-polyfill\.cjs events --from \S+\n/)
  assert.match(ran.text, /Nothing was changed/)
  assert.deepEqual(snapshot(p.root), before)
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
}`,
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
  code('tools: {}, ')
  ok(p.run('--auto'))
  assert.deepEqual(launch(), docs)
  assert.deepEqual(p.bundles(), ['skills'])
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
