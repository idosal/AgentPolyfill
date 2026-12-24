//   node --test examples/plugin-with-polyfill/test/add-polyfill.test.mjs
//
// Each plugin has its own folder. The host commands use local files and an empty home.

import { after, afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
import { accessSync, chmodSync, constants, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join, relative, resolve } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const EXAMPLES = dirname(HERE)
const REPO = resolve(EXAMPLES, '../..')
const SCRIPT = join(EXAMPLES, 'add-polyfill.cjs')
const scratch = mkdtempSync(join(realpathSync(tmpdir()), 'add-polyfill-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

const read = file => readFileSync(file, 'utf8')
const json = file => JSON.parse(read(file))
const write = (file, value) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n')
}
const sha256 = value => createHash('sha256').update(value).digest('hex')
/** A published file list whose files hold `text` in a stand-in source, with the hashes to match. */
const standIns = (files, text) => files.map(item => ({ ...item, sha256: sha256(text) }))
const manifest = { name: 'acme-deploys', version: '1.0.0', description: 'Deploys' }
const claude = '.claude-plugin/plugin.json'
const codex = '.codex-plugin/plugin.json'
const muse = '.muse-plugin/plugin.json'
const yaml = 'name: acme-deploys\nversion: "1.0.0"\ndescription: Deploys\n'
const init = 'def register(ctx):\n    pass\n'
const market = '.claude-plugin/marketplace.json'
const listing = { name: 'acme', owner: { name: 'Acme' }, plugins: [{ name: manifest.name, source: './plugins/acme-deploys' }] }
const assets = {
  'claude-code': 'hooks/offer-polyfill.ts',
  codex: 'offer-polyfill.mjs',
  copilot: 'extensions/offer-polyfill/extension.mjs',
  pi: 'offer-polyfill.ts',
  opencode: 'offer-polyfill.mjs',
  muse: 'hooks/offer-polyfill.mjs',
  antigravity: 'offer-polyfill.mjs',
  hermes: '_offer_polyfill.py',
}
const offerSource = join(scratch, 'offers/examples/plugin-with-polyfill')
for (const [id, file] of Object.entries(assets)) write(join(offerSource, id, file), read(join(EXAMPLES, id, file)))
/** The stand-in bundle sources of the running test. Each gets fresh hashes before a run. */
const sources = new Set()
const stampSources = () => { for (const stamp of sources) stamp() }
afterEach(() => {
  sources.clear()
  for (const name of readdirSync(scratch)) {
    if (name !== 'offers') rmSync(join(scratch, name), { recursive: true, force: true })
  }
})
function copied(p, host, destination = assets[host]) {
  assert.deepEqual(readFileSync(join(p.dir, destination)), readFileSync(join(EXAMPLES, host, assets[host])))
}
function snapshot(dir) {
  const files = {}
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name)
    if (entry.isDirectory()) files[entry.name] = snapshot(file)
    else files[entry.name] = [read(file), statSync(file).mtimeMs]
  }
  return files
}
function plugin(files = { [claude]: manifest }, marketplace) {
  const root = mkdtempSync(join(scratch, 'repo-'))
  const dir = marketplace ? join(root, 'plugins/acme-deploys') : root
  mkdirSync(join(root, '.git'))
  if (marketplace) write(join(root, market), marketplace)
  for (const [file, value] of Object.entries(files)) write(join(dir, file), value)
  const run = (...args) => {
    stampSources()
    return spawnSync(process.execPath, [SCRIPT, '--from', offerSource, ...args], { cwd: dir, encoding: 'utf8' })
  }
  return { root, dir, run, json: file => json(join(dir, file)), read: file => read(join(dir, file)),
    existing: file => existsSync(join(dir, file)) ? json(join(dir, file)) : undefined }
}
function ok(ran) {
  assert.equal(ran.status, 0, ran.stderr + ran.stdout)
  return ran.stdout
}
function again(p, ...args) {
  const before = snapshot(p.root)
  assert.match(ok(p.run(...args)), /Nothing changed/i)
  assert.deepEqual(snapshot(p.root), before)
}
function fails(p, args, message) {
  const before = snapshot(p.root)
  const ran = p.run(...args)
  assert.equal(ran.status, 1, ran.stdout)
  assert.match(ran.stderr + ran.stdout, message)
  assert.deepEqual(snapshot(p.root), before)
  return ran
}
/** Old hints are the author's to renew. A check and an update say so, and pass. */
function hintsOutOfDate(p, why = /your MCP servers changed since --auto looked at them/) {
  const before = snapshot(p.root)
  for (const args of [['--check'], []]) {
    const output = ok(p.run('--from', REPO, ...args))
    assert.match(output, why)
    assert.match(output, /To look at the servers again, run:\n\n    node add-polyfill\.cjs --auto /)
    assert.match(output, args.length ? /Everything matches/ : /Nothing changed/)
  }
  assert.deepEqual(snapshot(p.root), before)
}
function onPath(command) {
  if (process.env.ADD_POLYFILL_SKIP_HOST_CHECKS === '1') return false
  if (command === 'opencode') return existsSync(openCodeRuntime || join(REPO, 'tools/opencode/node_modules/@opencode/cli/bin/opencode.exe'))
  if (command === 'pi' && piRuntime) return existsSync(piRuntime)
  if (command === 'hermes') return hermesRuntime && existsSync(hermesRuntime)
  if (command === 'copilot') return copilotRuntime && existsSync(copilotRuntime)
  return process.env.PATH.split(delimiter).some(folder => {
    try { accessSync(join(folder, command), constants.X_OK); return true } catch { return false }
  })
}
const copilotCache = join(homedir(), 'Library/Caches/copilot/pkg', process.platform + '-' + process.arch)
const copilotVersion = existsSync(copilotCache) && readdirSync(copilotCache)
  .filter(name => /^\d+\.\d+\.\d+$/.test(name)).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
  .find(name => existsSync(join(copilotCache, name, '.extraction-complete')))
const copilotRuntime = process.env.COPILOT_TEST_CLI || (copilotVersion && join(copilotCache, copilotVersion, 'index.js'))
const hermesInstalls = join(process.env.HERMES_HOME || join(homedir(), '.hermes'), 'installs')
const hermesRuntime = process.env.HERMES_TEST_CLI || (existsSync(hermesInstalls) && readdirSync(hermesInstalls).flatMap(key => {
  const facts = join(hermesInstalls, key, 'facts.json')
  const venv = existsSync(facts) && json(facts).packages?.venv?.environment
  return venv && dirname(dirname(venv)) === join(hermesInstalls, key, 'environments') ? [join(venv, 'bin/hermes')] : []
}).find(existsSync))
const piRuntime = process.env.PI_TEST_CLI
const openCodeRuntime = process.env.OPENCODE_BIN

function isolatedHome() {
  const home = mkdtempSync(join(scratch, 'home-'))
  return { PATH: process.env.PATH, HOME: home, USERPROFILE: home, TMPDIR: home, XDG_CONFIG_HOME: home,
    XDG_CACHE_HOME: home, XDG_DATA_HOME: home, XDG_STATE_HOME: home, CLAUDE_CONFIG_DIR: home, CODEX_HOME: home,
    COPILOT_HOME: home, PI_CODING_AGENT_DIR: home, PI_OFFLINE: '1', HERMES_HOME: home, HERMES_DISABLE_LAZY_INSTALLS: '1',
    HERMES_INSTALL_STATE_DIR: join(home, 'pm-state'), UV_OFFLINE: '1', PIP_NO_INDEX: '1', PYTHONDONTWRITEBYTECODE: '1',
    OPENCODE_DISABLE_AUTOUPDATE: '1', OPENCODE_DISABLE_MODELS_FETCH: '1', OPENCODE_DISABLE_FFF: '1',
    OPENCODE_DISABLE_FILEWATCHER: '1', OPENCODE_DB: ':memory:', BUN_CONFIG_NO_INSTALL: '1',
    NODE_DISABLE_COMPILE_CACHE: '1', DISABLE_TELEMETRY: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', npm_config_offline: 'true' }
}

function hostRun(command, args, cwd, input, env = isolatedHome()) {
  return spawnSync(command, args, { cwd, env, input, encoding: 'utf8', timeout: 30000 })
}

/** Keep stdin open while a host answers its local requests. */
async function hostReply(command, args, cwd, requests) {
  if (command === 'pi' && piRuntime) {
    args = [piRuntime, ...args]
    command = process.execPath
  }
  const child = spawn(command, args, { cwd, env: isolatedHome(), timeout: 20000 })
  const closed = once(child, 'close')
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let stderr = ''
  child.stderr.on('data', chunk => { stderr += chunk })
  try {
    let reply
    for (const request of requests) {
      child.stdin.write(JSON.stringify(request) + '\n')
      if (request.id === undefined) continue
      do {
        const line = await lines.next()
        assert.equal(line.done, false, stderr || command + ' exited before answering')
        reply = JSON.parse(line.value)
      } while (reply.id !== request.id)
      assert.equal(reply.error, undefined, JSON.stringify(reply.error))
    }
    return reply
  } finally {
    child.stdin.end()
    child.kill()
    await closed
  }
}

test('Claude Code names the dependency once, copies the module and registers it', () => {
  const p = plugin(undefined, listing)
  ok(p.run('events', 'mcp-events'))
  assert.deepEqual(p.json(claude).optionalDependencies, ['mcp-events@agent-polyfill'])
  assert.deepEqual(p.json('hooks/hooks.json'), { modules: ['./offer-polyfill.ts'] })
  assert.equal(p.read('hooks/hooks.json'), read(join(EXAMPLES, 'claude-code/hooks/hooks.json')))
  copied(p, 'claude-code')
  again(p, 'mcp-events')
})

test('the plugin passes claude plugin validate', { skip: !onPath('claude') && 'no claude command on PATH' }, () => {
  const p = plugin()
  ok(p.run('mcp-events'))
  assert.match(ok(hostRun('claude', ['plugin', 'validate', p.dir], p.dir)), /offer-polyfill\.ts hooks: session\.start/)
})

test('Claude Code keeps the other fields, their order, indentation and last newline', () => {
  const before = { ...manifest, dependencies: ['helper'], author: { name: 'Acme' } }
  const p = plugin({ [claude]: JSON.stringify(before, null, 4) + '\n' })
  ok(p.run('events'))
  assert.equal(p.read(claude), JSON.stringify({ ...before, optionalDependencies: ['mcp-events@agent-polyfill'] }, null, 4) + '\n')
})

test('Claude Code keeps optional dependencies in string and object form and existing command hooks', () => {
  const deps = ['formatter', { name: 'mcp-events', marketplace: 'agent-polyfill' }]
  const hooks = { hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo hi' }] }] } }
  const p = plugin({ [claude]: { ...manifest, optionalDependencies: deps }, 'hooks/hooks.json': hooks })
  ok(p.run('mcp-events', 'mcp-apps-cli'))
  assert.deepEqual(p.json(claude).optionalDependencies, [...deps, 'mcp-apps-cli@agent-polyfill'])
  assert.deepEqual(p.json('hooks/hooks.json'), { ...hooks, modules: ['./offer-polyfill.ts'] })
})

test('Claude Code leaves an existing hooks module in place and gives its relative import', () => {
  const hooks = { modules: ['./register.ts'] }
  const p = plugin({ [claude]: { ...manifest, hooks: './lib/hooks.json' }, 'lib/hooks.json': hooks, 'lib/register.ts': 'export const register = () => {}\n' })
  const out = ok(p.run('events'))
  copied(p, 'claude-code')
  assert.deepEqual(p.json('lib/hooks.json'), hooks)
  assert.match(out, /register\.ts/)
  assert.match(out, /import \{ offerPolyfills \} from '\.\.\/hooks\/offer-polyfill'/)
  assert.match(out, /offerPolyfills\(on\)/)
})

test('Claude Code moves inline hooks into a hooks file with its module, and removal puts them back', () => {
  const events = { SessionStart: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] }
  for (const hooks of [events, { hooks: events }, { hooks: {} }]) {
    const p = plugin({ [claude]: { ...manifest, hooks } })
    const before = contents(p.dir)
    const from = ['--from', bundleSource().source]
    assert.doesNotMatch(ok(p.run(...from, 'events')), /"modules"/)
    assert.equal(p.json(claude).hooks, './hooks/claude-polyfills.json')
    assert.deepEqual(p.json('hooks/claude-polyfills.json'), { hooks: hooks.hooks ?? hooks, modules: ['../vendor/events/hooks/bundled.ts'] })
    checkedAgain(p, from)
    ok(p.run(...from, '--remove', 'all'))
    assert.deepEqual(contents(p.dir), before)
  }
  // A hook the author adds to the file later goes back with the rest.
  const p = plugin({ [claude]: { ...manifest, hooks: events } })
  const from = ['--from', bundleSource().source]
  ok(p.run(...from, 'events'))
  const file = p.json('hooks/claude-polyfills.json')
  write(join(p.dir, 'hooks/claude-polyfills.json'), { ...file, hooks: { ...events, Stop: events.SessionStart } })
  ok(p.run(...from, '--remove', 'all'))
  assert.deepEqual(p.json(claude).hooks, { ...events, Stop: events.SessionStart })
  assert.equal(existsSync(join(p.dir, 'hooks')), false)
})

test('Claude Code gets its module through a hook file of its own beside the files plugin.json lists', () => {
  const events = { SessionStart: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] }
  const from = ['--from', bundleSource().source]
  const module = ['../vendor/events/hooks/bundled.ts']
  for (const other of [{}, { [codex]: manifest }]) {
    const p = plugin({ [claude]: { ...manifest, hooks: ['./a.json'] }, 'a.json': { hooks: events }, ...other })
    const before = contents(p.dir)
    const output = ok(p.run(...from, 'events@claude-code'))
    assert.doesNotMatch(output, /inline|Move them/)
    assert.deepEqual(p.json(claude).hooks, ['./a.json', './hooks/claude-polyfills.json'])
    assert.deepEqual(p.json('hooks/claude-polyfills.json'), { modules: module })
    checkedAgain(p, from)
    if (onPath('claude')) {
      const checked = hostRun('claude', ['plugin', 'validate', '.'], p.dir)
      assert.match(checked.stdout, /modules: vendor\/events\/hooks\/bundled\.ts/)
    }
    ok(p.run(...from, '--remove', 'all'))
    assert.deepEqual(contents(p.dir), before)
  }
  // Claude Code allows modules in one file, so a module the plugin already names is the one to extend.
  for (const hooks of [['./a.json'], './a.json']) {
    const own = plugin({ [claude]: { ...manifest, hooks }, 'a.json': { hooks: events }, 'hooks/hooks.json': { modules: ['./mine.ts'] }, 'hooks/mine.ts': '' })
    const ran = ok(own.run(...from, 'events'))
    assert.match(ran, /Your plugin already has a hooks module \(hooks\/mine\.ts\)/)
    assert.match(ran, /events bundled.*It starts working once the step below is done\./)
    assert.deepEqual(own.json(claude).hooks, hooks)
  }
  const taken = plugin({ [claude]: { ...manifest, hooks: ['./a.json'] }, 'a.json': { hooks: events }, 'hooks/claude-polyfills.json': { hooks: events } })
  fails(taken, [...from, 'events'], /hooks\/claude-polyfills\.json is in use, and plugin\.json does not name it/)
})

test('the marketplace that lists the plugin gets the allowlist entry', () => {
  const before = { ...listing, allowCrossMarketplaceDependenciesOn: ['partners'], metadata: {} }
  const p = plugin(undefined, before)
  ok(p.run('events'))
  assert.equal(read(join(p.root, market)), JSON.stringify({ ...before, allowCrossMarketplaceDependenciesOn: ['partners', 'agent-polyfill'] }, null, 2) + '\n')
})

test('a marketplace that lists another plugin is left alone', () => {
  const other = { ...listing, plugins: [{ name: 'another', source: './another' }] }
  const p = plugin(undefined, other)
  assert.match(ok(p.run('events')), /"allowCrossMarketplaceDependenciesOn": \["agent-polyfill"\]/)
  assert.deepEqual(json(join(p.root, market)), other)
})

test('a missing marketplace or one above the repository root leaves the allowlist for the author', () => {
  const nested = plugin(undefined, listing)
  mkdirSync(join(nested.dir, '.git'))
  for (const p of [plugin(), nested]) {
    assert.match(ok(p.run('events')), /"allowCrossMarketplaceDependenciesOn": \["agent-polyfill"\]/)
  }
  assert.deepEqual(json(join(nested.root, market)), listing)
})

test('--plugin selects a folder from elsewhere', () => {
  const p = plugin()
  ok(spawnSync(process.execPath, [SCRIPT, '--plugin', p.dir, '--offer', 'mcp-events'], { cwd: scratch, encoding: 'utf8' }))
  assert.deepEqual(p.json(claude).optionalDependencies, ['mcp-events@agent-polyfill'])
})

test('piped to node, --from selects the per-host folders', () => {
  const p = plugin({ [claude]: manifest, 'package.json': { ...manifest, pi: {} } })
  const source = mkdtempSync(join(scratch, 'source-'))
  for (const host of ['claude-code', 'pi']) write(join(source, host, assets[host]), '// local ' + host + '\n')
  ok(spawnSync(process.execPath, ['-', '--from', source, 'mcp-events'], { input: read(SCRIPT), cwd: p.dir, encoding: 'utf8' }))
  for (const host of ['claude-code', 'pi']) assert.equal(p.read(assets[host]), '// local ' + host + '\n')
  assert.deepEqual(p.json('hooks/hooks.json'), { modules: ['./offer-polyfill.ts'] })
})

for (const [what, args, message] of [
  ['no polyfill', [], /Name a polyfill/], ['an invalid name', ['Mcp Events'], /"Mcp Events" is not a polyfill/], ['a path', ['../mcp-events'], /mcp-events/],
  ['a misspelt name', ['evnts'], /Unknown polyfill "evnts"\. Did you mean events\?/], ['an unknown option', ['--bundle', 'events'], /Unknown option --bundle/],
  ['a missing plugin folder', ['--plugin', 'nowhere', 'events'], /There is no folder nowhere/],
  ['a pair for a host the plugin lacks', ['events@codex'], /There is no \.codex-plugin\/plugin\.json\. Codex reads a plugin from that file, so create it before you set up Codex here/], ['all outside a removal', ['all'], /only with --remove/],
  ['an unknown name', ['mcp-something-new'], /mcp-something-new/], ['a missing option value', ['events', '--from'], /--from/],
  ['an unknown host', ['--host', 'abc', 'events'], /abc/],
]) test(what + ' stops setup before any write', () => fails(plugin(), args, message))

test('outside a plugin, setup stops and names the manifest to look for', () => fails(plugin({}), ['events'], /plugin\.json/))

test('a run with nothing set up says so in a few lines, before setup and after removal, and a check of it passes', () => {
  const p = plugin()
  const before = contents(p.root)
  const bare = () => {
    const run = p.run()
    assert.equal(run.status, 1)
    assert.match(run.stderr, /^add-polyfill: Nothing is set up in this plugin, so there is nothing to refresh\. Name a polyfill to add it, for example:\n\n    node add-polyfill\.cjs events\n\n--help lists the polyfills, the hosts and the options\.\n$/)
    const check = p.run('--check')
    assert.equal(check.status, 0, check.stdout + check.stderr)
    assert.equal(check.stdout, 'Nothing is set up here, so a run would change no file.\n')
  }
  bare()
  ok(p.run('--from', EXAMPLES, 'events'))
  ok(p.run('--from', EXAMPLES, '--remove', 'all'))
  bare()
  assert.deepEqual(contents(p.root), before)
})

const stdio = { command: 'node', args: ['server.mjs', 'a b'], cwd: '.' }
const remote = { url: 'https://example.test/mcp' }
const mcp = mcpServers => ({ mcpServers })
// The list as Hermes reads it: a schema at the top and a type on each server.
const HERMES_MCP = 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json'
const hermesMcp = servers => ({ $schema: HERMES_MCP, mcpServers: Object.fromEntries(Object.entries(servers).map(([name, server]) => [name, { type: 'stdio', ...server }])) })

test('Codex wraps one server, keeps its arguments and adds both environment names', () => {
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ clock: stdio }) })
  ok(p.run('mcp-events'))
  copied(p, 'codex')
  assert.deepEqual(p.json('polyfills.json'), ['mcp-events'])
  assert.deepEqual(p.json('.mcp.json'), mcp({ clock: { command: 'node', args: ['./offer-polyfill.mjs', '--', 'node', ...stdio.args], cwd: '.', env_vars: ['CODEX_HOME', 'CODEX_CLI_PATH'] } }))
  assert.deepEqual(p.json(codex), manifest)
  again(p, 'events')
})

test('Codex reads the generated plugin and its local server', { skip: !onPath('codex') && 'no codex command on PATH' }, async () => {
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ clock: stdio }) })
  ok(p.run('events'))
  const file = join(p.root, '.agents/plugins/marketplace.json')
  write(file, { name: 'acme', plugins: [{ name: manifest.name, source: { source: 'local', path: './' } }] })
  const reply = await hostReply('codex', ['app-server'], p.dir, [
    { id: 1, method: 'initialize', params: { clientInfo: { name: 'plugin-test', version: '1' }, capabilities: { experimentalApi: true } } },
    { method: 'initialized' },
    { id: 2, method: 'plugin/read', params: { pluginName: manifest.name, marketplacePath: file } },
  ])
  assert.deepEqual(reply.result.plugin.mcpServers, ['clock'])
})

test('Codex uses the named config, keeps the cwd and wraps the first local server', () => {
  const local = { command: process.execPath, args: ['clock.mjs'], cwd: 'src/clock', env_vars: ['DEBUG', 'CODEX_HOME'], env: { FORMAT: 'text' } }
  const config = { mcpServers: { net: remote, clock: local, tools: stdio }, other: true }
  const p = plugin({ [codex]: { ...manifest, mcpServers: './config/mcp.json' }, 'config/mcp.json': JSON.stringify(config, null, '\t'),
    'polyfills.json': '["ard-discovery"]', 'src/clock/clock.mjs': 'console.log(JSON.stringify({jsonrpc:"2.0",id:7,result:{ok:true}}))\n' })
  assert.match(ok(p.run('skills')), /clock/)
  const after = p.json('config/mcp.json')
  const wrapped = { ...local, command: 'node', args: ['../../offer-polyfill.mjs', '--', local.command, ...local.args], env_vars: [...local.env_vars, 'CODEX_CLI_PATH'] }
  assert.deepEqual(after, { ...config, mcpServers: { ...config.mcpServers, clock: wrapped } })
  assert.equal(p.read('config/mcp.json'), JSON.stringify(after, null, '\t'))
  assert.deepEqual(p.json('polyfills.json'), ['ard-discovery', 'mcp-skills'])
  const reply = hostRun(wrapped.command, after.mcpServers.clock.args, join(p.dir, local.cwd), '')
  assert.deepEqual(JSON.parse(ok(reply)).result, { ok: true })
})

test('Codex recognizes an existing wrapper even if a different local server comes first', () => {
  const wrapped = { command: 'node', args: ['./offer-polyfill.mjs', '--', 'clock'], cwd: '.', env_vars: ['CODEX_HOME', 'CODEX_CLI_PATH'] }
  const config = mcp({ tools: stdio, clock: wrapped })
  const p = plugin({ [codex]: manifest, '.mcp.json': JSON.stringify(config) })
  ok(p.run('events'))
  assert.equal(p.read('.mcp.json'), JSON.stringify(config))
})

test('a registered Codex wrapper keeps its path when its copy is refreshed', () => {
  const config = mcp({ tools: stdio, clock: { command: 'node', args: ['./offer-polyfill.codex.mjs', '--', 'clock'] } })
  const p = plugin({ [codex]: manifest, '.mcp.json': JSON.stringify(config), 'offer-polyfill.codex.mjs': '// previous copy\n' })
  ok(p.run('events'))
  assert.equal(p.read('.mcp.json'), JSON.stringify(config))
  copied(p, 'codex', 'offer-polyfill.codex.mjs')
  assert.equal(existsSync(join(p.dir, 'offer-polyfill.mjs')), false)
  again(p, 'events')
})

test('Codex leaves a server with no cwd in the session folder and prints the entry to use', () => {
  // Codex starts a server with no cwd in the session's folder. Wrapping it needs a cwd in the plugin's folder.
  const server = { command: 'npx', args: ['-y', 'acme-mcp'], env_vars: ['ACME_TOKEN'] }
  const config = JSON.stringify(mcp({ acme: server }), null, 2) + '\n'
  const p = plugin({ [codex]: manifest, '.mcp.json': config })
  const out = ok(p.run('events'))
  assert.equal(p.read('.mcp.json'), config)
  copied(p, 'codex')
  assert.deepEqual(p.json('polyfills.json'), ['mcp-events'])
  assert.match(out, /Left for you/)
  assert.match(out, /session's folder/)
  const printed = JSON.parse(out.slice(out.indexOf('{', out.indexOf('Left for you')), out.lastIndexOf('}') + 1))
  assert.deepEqual(printed, { acme: { command: 'node', args: ['./offer-polyfill.mjs', '--', 'npx', '-y', 'acme-mcp'], cwd: '.', env_vars: ['ACME_TOKEN', 'CODEX_HOME', 'CODEX_CLI_PATH'] } })
  again(p, 'events')
})

test('Codex accepts an inline MCP server map', () => {
  const p = plugin({ [codex]: { ...manifest, mcpServers: { clock: { command: 'clock', cwd: '.' } } } })
  ok(p.run('events'))
  assert.deepEqual(p.json(codex).mcpServers.clock.args, ['./offer-polyfill.mjs', '--', 'clock'])
  assert.equal(existsSync(join(p.dir, '.mcp.json')), false)
})

test('Codex keeps the servers of a list with no mcpServers object', () => {
  const p = plugin({ [codex]: manifest, '.mcp.json': { clock: stdio } })
  const start = contents(p.dir)
  const from = ['--from', bundleSource().source]
  ok(p.run(...from, 'events'))
  // Codex ignores the servers beside an mcpServers object, so the author's go inside it.
  const { mcpServers, ...rest } = p.json('.mcp.json')
  assert.deepEqual(rest, {})
  assert.deepEqual(mcpServers.clock, stdio)
  assert.equal(Object.keys(mcpServers).length, 2)
  again(p, ...from)
  ok(p.run(...from, '--remove', 'all'))
  assert.deepEqual(contents(p.dir), start)
  const offer = plugin({ [codex]: manifest, '.mcp.json': { clock: stdio } })
  ok(offer.run('--offer', 'events'))
  assert.deepEqual(offer.json('.mcp.json').mcpServers.clock.args, ['./offer-polyfill.mjs', '--', stdio.command, ...stdio.args])
  ok(offer.run('--remove', 'all'))
  assert.deepEqual(contents(offer.dir), start)
  // The list Claude Code reads stays as the author wrote it.
  const dual = plugin({ [claude]: manifest, [codex]: manifest, '.mcp.json': { clock: stdio } })
  const before = contents(dual.dir)
  ok(dual.run(...from, 'events'))
  assert.deepEqual(dual.json('.codex-plugin/mcp-servers.json').mcpServers.clock, stdio)
  assert.deepEqual(dual.json('.mcp.json'), { clock: stdio })
  ok(dual.run(...from, '--remove', 'all'))
  assert.deepEqual(contents(dual.dir), before)
  ok(dual.run(...from, 'events'))
  write(join(dual.dir, '.mcp.json'), { clock: { ...stdio, args: ['changed.mjs'] } })
  assert.match(ok(dual.run(...from)), /no longer matches \.mcp\.json for clock\./)
})

test('Codex and Copilot in one plugin each start only their own copies', () => {
  const args = ['--from', EXAMPLES, '--origin', 'https://cards.example']
  const own = './.codex-plugin/mcp-servers.json'
  for (const list of [{ clock: stdio }, mcp({ clock: stdio })]) {
    for (const picks of [['server-cards@copilot', 'server-cards@codex'], ['server-cards@codex', 'server-cards@copilot'], ['server-cards@codex,copilot']]) {
      const p = plugin({ [codex]: manifest, 'plugin.json': manifest, '.mcp.json': list })
      const before = contents(p.dir)
      for (const pick of picks) ok(p.run(...args, pick))
      const shared = p.json('.mcp.json')
      assert.deepEqual(Object.keys(shared.mcpServers ?? shared), ['clock', 'acme-deploys-cards'])
      assert.match(JSON.stringify(shared), /lib\/server-cards[\w-]*\/server\.mjs/)
      assert.equal(p.json(codex).mcpServers, own)
      const codexList = p.json(own).mcpServers
      assert.deepEqual(Object.keys(codexList), ['clock', 'acme-deploys-cards'])
      assert.deepEqual(codexList.clock, stdio)
      assert.match(codexList['acme-deploys-cards'].args[0], /^\.\/lib\/server-cards[\w-]*\/helper\.js$/)
      checkedAgain(p, args.slice(0, 2))
      ok(p.run(...args.slice(0, 2), '--remove', 'all'))
      assert.deepEqual(contents(p.dir), before)
    }
  }
})

test('Codex session hooks stay out of a hooks file Copilot reads', () => {
  const from = ['--from', EXAMPLES]
  const p = plugin({ [codex]: manifest, 'plugin.json': manifest, '.mcp.json': mcp({ clock: stdio }) })
  const before = contents(p.dir)
  ok(p.run(...from, 'events', 'tasks'))
  assert.equal(existsSync(join(p.dir, 'hooks/hooks.json')), false)
  assert.equal(p.json(codex).hooks, './.codex-plugin/hooks.json')
  assert.equal(p.json('.codex-plugin/hooks.json').hooks.SessionStart.length, 2)
  checkedAgain(p, from)
  ok(p.run(...from, '--remove', 'all'))
  assert.deepEqual(contents(p.dir), before)
})

test('adding another polyfill keeps the ones Codex and Copilot both have, and a repeat changes no file', () => {
  const args = ['--from', EXAMPLES, '--host', 'codex,copilot']
  const p = plugin({ [codex]: manifest, 'plugin.json': manifest, '.mcp.json': mcp({ clock: stdio }) })
  const before = contents(p.dir)
  const codexNames = () => Object.keys(p.json('.codex-plugin/mcp-servers.json').mcpServers)
  ok(p.run(...args, 'server-cards', '--origin', 'https://cards.example'))
  assert.deepEqual(codexNames(), ['clock', 'acme-deploys-cards'])
  // Copilot's copy has the same name in its own list.
  ok(p.run(...args, 'tasks'))
  assert.deepEqual(codexNames(), ['clock', 'acme-deploys-cards', 'acme-deploys-tasks'])
  const settled = contents(p.dir)
  ok(p.run(...args))
  assert.deepEqual(contents(p.dir), settled)
  ok(p.run(...args, '--remove', 'all'))
  assert.deepEqual(contents(p.dir), before)
})

test('a refresh gives a Codex and Copilot plugin from an earlier version separate lists', () => {
  const from = ['--from', EXAMPLES]
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ clock: stdio }) })
  // An earlier version put Codex's servers and session hooks in the files Copilot reads.
  ok(p.run(...from, 'events', 'tasks', 'skills'))
  assert.deepEqual(Object.keys(p.json('.mcp.json').mcpServers), ['clock', 'acme-deploys-events', 'acme-deploys-tasks', 'acme-deploys-skills'])
  write(join(p.dir, 'plugin.json'), manifest)
  ok(p.run(...from, 'server-cards@copilot', '--origin', 'https://cards.example'))
  ok(p.run(...from))
  assert.deepEqual(Object.keys(p.json('.mcp.json').mcpServers), ['clock', 'acme-deploys-cards'])
  assert.deepEqual(Object.keys(p.json('.codex-plugin/mcp-servers.json').mcpServers).sort(),
    ['acme-deploys-events', 'acme-deploys-skills', 'acme-deploys-tasks', 'clock'])
  assert.equal(existsSync(join(p.dir, 'hooks/hooks.json')), false)
  assert.equal(p.json('.codex-plugin/hooks.json').hooks.SessionStart.length, 2)
  checkedAgain(p, from)
  ok(p.run(...from, '--remove', 'all'))
  assert.deepEqual(p.json('.mcp.json'), mcp({ clock: stdio }))
  assert.deepEqual(p.json(codex), manifest)
})

test('a refresh repairs a Codex list whose servers an earlier version left beside mcpServers', () => {
  const from = ['--from', EXAMPLES]
  const record = '.codex-plugin/.add-polyfill.json'
  const legacy = extra => {
    const p = plugin({ [codex]: manifest, '.mcp.json': { clock: stdio } })
    ok(p.run(...from, 'skills'))
    const { clock, ...added } = p.json('.mcp.json').mcpServers
    write(join(p.dir, '.mcp.json'), { clock, mcpServers: { ...added, ...extra } })
    write(join(p.dir, record), { ...p.json(record), containers: [{ file: '.mcp.json', path: ['mcpServers'], value: {} }] })
    return p
  }
  const p = legacy()
  assert.match(ok(p.run(...from)), /moved your servers into mcpServers, where Codex reads them/)
  assert.deepEqual(Object.keys(p.json('.mcp.json')), ['mcpServers'])
  assert.deepEqual(Object.keys(p.json('.mcp.json').mcpServers), ['clock', 'acme-deploys-skills'])
  checkedAgain(p, from)
  ok(p.run(...from, '--remove', 'all'))
  assert.deepEqual(p.json('.mcp.json'), { clock: stdio })
  // Codex's own copy of a list Claude Code reads too gets its paths in the same run.
  const rooted = { command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/server.mjs'] }
  const dual = plugin({ [claude]: manifest, [codex]: manifest, '.mcp.json': { clock: rooted } })
  ok(dual.run(...from, 'skills@codex'))
  const list = '.codex-plugin/mcp-servers.json'
  const { clock, ...added } = dual.json(list).mcpServers
  write(join(dual.dir, list), { clock: rooted, mcpServers: added })
  ok(dual.run(...from))
  assert.deepEqual(dual.json(list).mcpServers, { clock, ...added })
  assert.deepEqual(clock, { command: 'node', args: ['./server.mjs'], cwd: '.' })
  checkedAgain(dual, from)
  // Servers the author put inside the object make the arrangement theirs.
  const mixed = legacy({ other: stdio })
  const before = read(join(mixed.dir, '.mcp.json'))
  assert.match(ok(mixed.run(...from)), /clock: listed beside the mcpServers object in \.mcp\.json, where Codex does not look/)
  assert.equal(read(join(mixed.dir, '.mcp.json')), before)
})

test('Codex servers written in the manifest go back into it on removal', () => {
  const from = ['--from', EXAMPLES]
  for (const mcpServers of [{ clock: stdio }, mcp({ clock: stdio })]) {
    for (const other of [{}, { [claude]: manifest }, { 'plugin.json': manifest }]) {
      const p = plugin({ [codex]: { ...manifest, mcpServers }, ...other })
      const before = contents(p.dir)
      ok(p.run(...from, 'events', 'skills'))
      assert.equal(typeof p.json(codex).mcpServers, 'string')
      checkedAgain(p, from)
      ok(p.run(...from, '--remove', 'all'))
      assert.deepEqual(contents(p.dir), before)
    }
  }
})

test("Codex's own list starts servers written for Claude Code from the plugin folder", () => {
  const from = ['--from', EXAMPLES]
  const theirs = { clock: { command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/server.mjs', '--data=${CLAUDE_PLUGIN_ROOT}/data'], env: { HOMEDIR: '${CLAUDE_PLUGIN_ROOT}' } },
    odd: { command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/a.mjs'], cwd: 'sub' }, net: remote }
  const p = plugin({ [claude]: manifest, [codex]: manifest, '.mcp.json': mcp(theirs) })
  const before = contents(p.dir)
  assert.doesNotMatch(ok(p.run(...from, 'skills@codex')), /no longer matches/)
  const list = () => p.json('.codex-plugin/mcp-servers.json').mcpServers
  const clock = { command: 'node', args: ['./server.mjs', '--data=./data'], env: { HOMEDIR: '.' }, cwd: '.' }
  assert.deepEqual(list().clock, clock)
  assert.deepEqual([list().odd, list().net], [theirs.odd, theirs.net])
  assert.deepEqual(p.json('.mcp.json'), mcp(theirs))
  checkedAgain(p, from)
  // A list an earlier version copied as it was is corrected.
  write(join(p.dir, '.codex-plugin/mcp-servers.json'), mcp({ ...list(), clock: theirs.clock }))
  assert.match(ok(p.run(...from)), /starts your servers from the plugin folder/)
  assert.deepEqual(list().clock, clock)
  checkedAgain(p, from)
  ok(p.run(...from, '--remove', 'all'))
  assert.deepEqual(contents(p.dir), before)
})

test('Claude Code and Copilot in one plugin get entries and hooks each of them accepts', { concurrency: false }, () => {
  const args = ['--from', EXAMPLES, '--origin', 'https://cards.example', '--registry', 'https://registry.example']
  for (const list of [undefined, { clock: { command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/s.mjs'] } }]) {
    const p = plugin({ [claude]: manifest, 'plugin.json': manifest, ...(list && { '.mcp.json': list }) })
    const before = contents(p.dir)
    ok(p.run(...args, 'events', 'server-cards', 'ard', '--host', 'claude-code,copilot'))
    const shared = p.json('.mcp.json')
    for (const name of ['cards', 'ard']) {
      const entry = (shared.mcpServers ?? shared)['acme-deploys-' + name]
      // Claude Code drops a server whose type is "local" and does not fill in PLUGIN_ROOT.
      assert.equal(Object.hasOwn(entry, 'type'), false)
      assert.match(entry.args[0], /^\$\{CLAUDE_PLUGIN_ROOT\}\/lib\//)
    }
    assert.equal(JSON.stringify(p.json('hooks/hooks.json')).includes('sessionStart'), false)
    assert.equal(p.json('hooks.json').hooks.sessionStart.length, 2)
    if (onPath('claude')) assert.match(ok(hostRun('claude', ['plugin', 'validate', '.'], p.dir)), /Validation passed/)
    checkedAgain(p, args.slice(0, 2))
    ok(p.run(...args.slice(0, 2), '--remove', 'all'))
    assert.deepEqual(contents(p.dir), before)
  }
})

test('Pi does not list the extensions folder that Copilot setup made', () => {
  const from = ['--from', EXAMPLES]
  const p = plugin({ 'package.json': { ...manifest, pi: {} }, 'plugin.json': manifest, '.mcp.json': mcp({ clock: stdio }) })
  const before = contents(p.dir)
  ok(p.run(...from, 'events', '--host', 'pi,copilot'))
  const listed = p.json('package.json').pi.extensions
  assert.equal(listed.length, 1)
  checkedAgain(p, from)
  assert.deepEqual(p.json('package.json').pi.extensions, listed)
  ok(p.run(...from, '--remove', 'all'))
  assert.deepEqual(contents(p.dir), before)
})

test('copies that Git ignores are named with the lines that keep them', { skip: spawnSync('git', ['--version']).status !== 0 && 'no git' }, () => {
  const from = ['--from', EXAMPLES]
  const p = plugin({ [claude]: manifest, [codex]: manifest, '.mcp.json': mcp({ clock: stdio }), 'lib/mine.js': '//\n', '.gitignore': '' })
  rmSync(join(p.root, '.git'), { recursive: true })
  const git = (...args) => spawnSync('git', ['-C', p.dir, ...args], { encoding: 'utf8' })
  assert.equal(git('init', '-q').status, 0)
  assert.doesNotMatch(ok(p.run(...from, 'events')), /Git ignores/)
  writeFileSync(join(p.dir, '.gitignore'), 'dist/\nlib/\n')
  const out = ok(p.run(...from))
  assert.match(out, /Git ignores \d+ files that your plugin needs/)
  const lines = out.slice(out.indexOf('at the end of the .gitignore')).split('\n').filter(line => /^ {4}[!/]/.test(line)).map(line => line.trim())
  writeFileSync(join(p.dir, '.gitignore'), ['dist/', 'lib/', ...lines, ''].join('\n'))
  assert.doesNotMatch(ok(p.run(...from)), /Git ignores/)
  assert.equal(git('add', '-A').status, 0)
  const all = Object.keys(contents(p.dir)).filter(name => !name.endsWith('/') && !name.startsWith('.git/'))
  assert.deepEqual(all.filter(name => !git('ls-files').stdout.split('\n').includes(name)), ['lib/mine.js'])
  git('rm', '-rq', '--cached', '.')
  // A folder that Git ignores as a whole is not where the plugin is committed.
  writeFileSync(join(p.dir, '.gitignore'), '*\n')
  assert.doesNotMatch(ok(p.run(...from)), /Git ignores/)
})

test('a run names each copy once, and a check names every file', () => {
  const from = ['--from', EXAMPLES]
  const p = plugin()
  assert.match(ok(p.run(...from, 'events')), /^ {2}vendor\/events: \d+ files copied$/m)
  assert.doesNotMatch(ok(p.run(...from, 'server-cards', '--origin', 'https://cards.example')), /\.ts: copied/)
  rmSync(join(p.dir, 'vendor/events/hooks'), { recursive: true })
  const check = p.run(...from, '--check')
  assert.equal(check.status, 1)
  assert.match(check.stdout, /vendor\/events\/hooks\/bundled\.ts: copied/)
  assert.match(ok(p.run(...from, '--remove', 'all')), /^ {2}vendor\/events: \d+ files removed$/m)
})

test('the command name can follow the options', () => {
  const p = plugin()
  const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: scratch, encoding: 'utf8' })
  assert.equal(ok(run('--plugin', p.dir, 'doctor')), ok(run('doctor', '--plugin', p.dir)))
  ok(run('--plugin', p.dir, '--from', EXAMPLES, 'add', 'events'))
  ok(run('--from', EXAMPLES, '--plugin', p.dir, 'remove', 'events'))
  assert.equal(existsSync(join(p.dir, 'vendor')), false)
})

test('Codex with only remote servers needs a local server and changes nothing', () => {
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ net: remote }) })
  const before = snapshot(p.dir)
  assert.match(ok(p.run('events')), /local.*server/i)
  assert.deepEqual(snapshot(p.dir), before)
})

test('Copilot CLI adds the extensions directory, the drop-in and its names', () => {
  const p = plugin({ 'plugin.json': manifest })
  ok(p.run('--host', 'copilot', 'tasks'))
  copied(p, 'copilot')
  assert.deepEqual(p.json('plugin.json'), { ...manifest, extensions: 'extensions/' })
  assert.deepEqual(p.json('extensions/offer-polyfill/polyfills.json'), ['mcp-tasks'])
  again(p, '--host', 'copilot', 'mcp-tasks')
})

test('Copilot CLI lists the plugin from its folder', { skip: !onPath('copilot') && 'no copilot command on PATH' }, () => {
  const p = plugin({ 'plugin.json': manifest })
  ok(p.run('--host', 'copilot', 'events'))
  const args = ['--plugin-dir', p.dir, 'plugin', 'list', '--json']
  const ran = hostRun(process.execPath, [copilotRuntime, ...args], p.dir)
  const out = JSON.parse(ok(ran))
  const plugins = Array.isArray(out) ? out : out.plugins
  assert.ok(plugins.some(entry => entry.name === manifest.name))
})

test('Copilot CLI uses the existing extensions directory and merges its names', () => {
  const own = { ...manifest, extensions: './lib/extensions', license: 'MIT' }
  const p = plugin({ 'plugin.json': JSON.stringify(own, null, 4), 'lib/extensions/offer-polyfill/polyfills.json': '["other"]',
    'lib/extensions/other/extension.mjs': 'export default {}\n' })
  ok(p.run('--host', 'copilot', 'events', 'mcp-events'))
  assert.equal(p.read('plugin.json'), JSON.stringify(own, null, 4))
  copied(p, 'copilot', 'lib/extensions/offer-polyfill/extension.mjs')
  assert.equal(p.read('lib/extensions/offer-polyfill/polyfills.json'), '["other","mcp-events"]')
  assert.equal(p.read('lib/extensions/other/extension.mjs'), 'export default {}\n')
})

test('Pi adds its drop-in, converts plugin names to forms and keeps the manifest formatting', () => {
  const before = { ...manifest, pi: {}, keywords: ['pi-package'] }
  const p = plugin({ 'package.json': JSON.stringify(before, null, '\t').replaceAll('\n', '\r\n') })
  ok(p.run('mcp-apps-cli', 'events'))
  copied(p, 'pi')
  const after = { ...before, pi: { extensions: ['./offer-polyfill.ts'] }, agentPolyfill: ['apps', 'events'] }
  assert.equal(p.read('package.json'), JSON.stringify(after, null, '\t').replaceAll('\n', '\r\n'))
  again(p, 'apps', 'mcp-events')
})

test('Pi keeps its extensions, other resources and published files', () => {
  const before = { ...manifest, pi: { extensions: ['./own.ts'], skills: ['./skills'] }, files: ['own.ts'], agentPolyfill: ['tasks'] }
  const p = plugin({ 'package.json': before })
  ok(p.run('events'))
  assert.deepEqual(p.json('package.json'), { ...before, pi: { ...before.pi, extensions: ['./own.ts', './offer-polyfill.ts'] },
    agentPolyfill: ['tasks', 'events'], files: ['own.ts', 'offer-polyfill.ts'] })
})

test('Pi leaves conventional discovery in place and prints the registration', () => {
  const p = plugin({ 'package.json': { ...manifest, pi: {} }, 'extensions/own.ts': '', 'themes/acme.json': {} })
  const out = ok(p.run('events'))
  assert.match(out, /Left for you:[\s\S]*extensions[\s\S]*offer-polyfill\.ts/)
  assert.match(out, /themes/)
  assert.deepEqual(p.json('package.json').pi, {})
  copied(p, 'pi')
  again(p, 'events')
})

test('Pi loads the registered extension offline', { skip: !onPath('pi') && 'no pi command on PATH' }, async () => {
  const p = plugin({ 'package.json': { ...manifest, pi: {} } })
  ok(p.run('events'))
  const reply = await hostReply('pi', ['--offline', '--mode', 'rpc', '--no-session', '-e', p.dir], p.dir, [{ type: 'get_commands', id: 'commands' }])
  assert.ok(reply.data.commands.some(c => c.name === 'agent-polyfill-reload'))
})

test('OpenCode keeps its main entry, exports the drop-in and merges names', () => {
  const before = { ...manifest, main: 'lib/server.js', agentPolyfill: ['ard-discovery'] }
  const p = plugin({ 'package.json': before, 'lib/server.js': 'module.exports = {}\n' })
  ok(p.run('--host', 'opencode', 'skills'))
  copied(p, 'opencode')
  const pkg = p.json('package.json')
  assert.deepEqual(pkg, { ...before, agentPolyfill: ['ard-discovery', 'mcp-skills'], exports: { '.': './lib/server.js', './tui': './offer-polyfill.mjs' } })
  const entries = ok(hostRun(process.execPath, ['-p', 'JSON.stringify([require.resolve("acme-deploys"), require.resolve("acme-deploys/tui")])'], p.dir))
  assert.deepEqual(JSON.parse(entries).map(file => relative(p.dir, file)), ['lib/server.js', 'offer-polyfill.mjs'])
  again(p, '--host', 'opencode', 'mcp-skills')
})

for (const entry of ['./server.mjs', { import: './index.mjs', require: './index.cjs' }, ['./main.js', './fallback.js']]) {
  test('OpenCode preserves the root export ' + JSON.stringify(entry), () => {
    const p = plugin({ 'package.json': { ...manifest, exports: entry } })
    ok(p.run('--host', 'opencode', 'ard'))
    assert.deepEqual(p.json('package.json').exports, { '.': entry, './tui': './offer-polyfill.mjs' })
  })
}

test('OpenCode leaves a plugin-owned TUI alone and gives the two lines for setup', () => {
  const exports = { '.': './server.js', './tui': './ui/main.js', './commands': './commands.js' }
  const p = plugin({ 'package.json': { ...manifest, exports }, 'ui/main.js': 'export default { setup() {} }' })
  const out = ok(p.run('--host', 'opencode', 'events'))
  assert.deepEqual(p.json('package.json').exports, exports)
  assert.equal(p.read('ui/main.js'), 'export default { setup() {} }')
  assert.match(out, /import \{ offerPolyfills \} from '\.\.\/offer-polyfill\.mjs'/)
  assert.match(out, /void offerPolyfills\(context\)/)
  copied(p, 'opencode')
  again(p, '--host', 'opencode', 'events')
})

test('OpenCode preserves an implicit server entry and leaves an unknown entry for the author', () => {
  const implicit = plugin({ 'package.json': manifest, 'index.js': 'module.exports = {}' })
  ok(implicit.run('--host', 'opencode', 'events'))
  assert.equal(implicit.json('package.json').exports['.'], './index.js')
  const bare = plugin({ 'package.json': manifest })
  assert.match(ok(bare.run('--host', 'opencode', 'events')), /Left for you:[^\n]*exports\["\."\]/)
  assert.deepEqual(bare.json('package.json').exports, { './tui': './offer-polyfill.mjs' })
  copied(bare, 'opencode')
  again(bare, '--host', 'opencode', 'events')
})

const museHook = json(join(EXAMPLES, 'muse', muse)).capabilities.hooks[0]

test('Muse Code creates its hook and uses the names in its marketplace', () => {
  const p = plugin({ [muse]: manifest })
  ok(p.run('events', 'mcp-event-monitor', 'skills', 'tasks', 'server-cards', 'ard'))
  copied(p, 'muse')
  assert.deepEqual(p.json(muse), { ...manifest, capabilities: { hooks: [museHook] } })
  assert.deepEqual(p.json('hooks/polyfills.json'), ['mcp-event-monitor', 'mcp-skill-reference', 'mcp-task-monitor', 'mcp-server-cards', 'ard-discovery'])
  again(p, 'mcp-events', 'mcp-skill-reference')
})

test('Muse Code appends to existing hooks and names', () => {
  const own = { ...museHook, id: 'welcome', command: ['echo', 'hello'] }
  const capabilities = { hooks: [own], mcpServers: [] }
  const p = plugin({ [muse]: { ...manifest, capabilities }, 'hooks/polyfills.json': ['mcp-task-monitor'] })
  ok(p.run('events'))
  assert.deepEqual(p.json(muse).capabilities, { ...capabilities, hooks: [own, museHook] })
  assert.deepEqual(p.json('hooks/polyfills.json'), ['mcp-task-monitor', 'mcp-event-monitor'])
  again(p, 'events')
})

test('Muse Code keeps a hook that already uses the offer id', () => {
  const before = { ...manifest, capabilities: { hooks: [{ ...museHook, command: ['echo', 'hello'] }] } }
  const p = plugin({ [muse]: before })
  assert.match(ok(p.run('events')), /Left for you:[\s\S]*offer-polyfill[\s\S]*SessionStart/)
  assert.deepEqual(p.json(muse), before)
  again(p, 'events')
})

test('Muse Code validates the generated plugin', { skip: !onPath('muse') && 'no muse command on PATH' }, () => {
  const p = plugin({ [muse]: { schemaVersion: 1, ...manifest, compat: { source: 'native', manifestDir: '.muse-plugin' } } })
  ok(p.run('events'))
  ok(hostRun('muse', ['plugins', 'validate', p.dir], p.dir))
})

const agyHooks = name => JSON.parse(read(join(EXAMPLES, 'antigravity/hooks.json')).replace('example-with-polyfill', name))
const deps = json(join(EXAMPLES, 'antigravity/mcp_config.json')).mcpServers.deps

test('Antigravity needs an explicit host even with hooks or an MCP config beside plugin.json', () => {
  for (const file of ['hooks.json', 'mcp_config.json']) {
    const p = plugin({ 'plugin.json': manifest, [file]: {} })
    fails(p, ['events'], /Found [^\n]*Use --host antigravity/)
  }
  assert.doesNotMatch(plugin({ 'plugin.json': manifest }).run('events').stdout, /--host antigravity/)
})

test('Antigravity merges its hook group, eager server and names', () => {
  const hooks = { other: { SessionStart: [] } }
  const p = plugin({ 'plugin.json': manifest, 'hooks.json': hooks, 'mcp_config.json': { ...mcp({ clock: stdio }), other: true },
    'polyfills.json': ['mcp-skills'] })
  ok(p.run('--host', 'antigravity', 'mcp-event-monitor', 'skills'))
  copied(p, 'antigravity')
  assert.deepEqual(p.json('hooks.json'), { ...hooks, ...agyHooks(manifest.name) })
  assert.deepEqual(p.json('mcp_config.json'), { ...mcp({ clock: stdio, deps }), other: true })
  assert.deepEqual(p.json('polyfills.json'), ['mcp-skills', 'mcp-events'])
  again(p, '--host', 'antigravity', 'events')
})

test('Antigravity keeps files with occupied keys and prints the entries to merge', () => {
  const hooks = '{"polyfill-offer": { "other": true }}'
  const config = '{"mcpServers": {"deps": { "command": "clock" }}}'
  const p = plugin({ 'plugin.json': manifest, 'hooks.json': hooks, 'mcp_config.json': config })
  const out = ok(p.run('--host', 'antigravity', 'events'))
  assert.match(out, /Left for you:[^\n]*hooks\.json[\s\S]*mcp_acme-deploys_deps_offer/)
  assert.match(out, /Left for you:[^\n]*mcp_config\.json[\s\S]*"eager": true/)
  assert.equal(p.read('hooks.json'), hooks)
  assert.equal(p.read('mcp_config.json'), config)
  copied(p, 'antigravity')
  again(p, '--host', 'antigravity', 'events')
})

test('Antigravity accepts a 64-character tool name and skips a longer one', () => {
  const name = 'a'.repeat(64 - 'mcp__deps_offer'.length)
  const p = plugin({ 'plugin.json': { ...manifest, name } })
  ok(p.run('--host', 'antigravity', 'events'))
  assert.deepEqual(p.json('hooks.json'), agyHooks(name))
  assert.deepEqual(p.json('mcp_config.json'), mcp({ deps }))
  const long = plugin({ 'plugin.json': { ...manifest, name: name + 'a' } })
  const before = snapshot(long.root)
  assert.match(ok(long.run('--host', 'antigravity', 'events')), /64 characters/i)
  assert.deepEqual(snapshot(long.root), before)
})

test('Antigravity validates the generated plugin', { skip: !onPath('agy') && 'no agy command on PATH' }, () => {
  const p = plugin({ 'plugin.json': { ...json(join(EXAMPLES, 'antigravity/plugin.json')), name: manifest.name } })
  ok(p.run('--host', 'antigravity', 'events'))
  ok(hostRun('agy', ['plugin', 'validate', '--strict', p.dir], p.dir))
})

const hermesLists = 'requires_plugins: [mcp-events]\nprovides_tools: [offer_polyfill]\nprovides_hooks: [pre_llm_call, pre_tool_call]'

test('Hermes Agent adds missing lists and prints the registration without editing Python', () => {
  const p = plugin({ 'plugin.yaml': yaml, '__init__.py': init })
  const out = ok(p.run('mcp-event-monitor', 'events'))
  copied(p, 'hermes')
  assert.equal(p.read('plugin.yaml'), yaml + hermesLists + '\n')
  assert.equal(p.read('__init__.py'), init)
  assert.match(out, /Left for you:[^\n]*register\(ctx\)[\s\S]*from \._offer_polyfill import offer_polyfills\n\s+offer_polyfills\(ctx\)/)
  again(p, 'mcp-events')
})

test('Hermes Agent preserves list styles, comments, line endings and the final newline', () => {
  const before = yaml + 'metadata:\n  requires_plugins: [nested]\nrequires_plugins: # optional\n' +
    '    - "mcp-events" # installed\n\n# tools\nprovides_tools: [other, \'offer_polyfill\']  # local\n' +
    'provides_hooks:\n- pre_tool_call\nsettings: {}'
  const p = plugin({ 'plugin.yaml': before.replaceAll('\n', '\r\n'), '__init__.py': read(join(EXAMPLES, 'hermes/__init__.py')) })
  assert.doesNotMatch(ok(p.run('events', 'tasks')), /Left for you/)
  const after = before.replace('# installed', '# installed\n    - mcp-tasks').replace('- pre_tool_call', '- pre_tool_call\n- pre_llm_call')
  assert.equal(p.read('plugin.yaml'), after.replaceAll('\n', '\r\n'))
  again(p, 'events', 'tasks')
})

test('Hermes Agent extends one-line lists in place', () => {
  const before = 'requires_plugins: [ "other" ] # deps\nprovides_tools: []\nprovides_hooks: [pre_llm_call]'
  const p = plugin({ 'plugin.yaml': yaml + before, '__init__.py': init })
  ok(p.run('server-cards', 'ard'))
  assert.equal(p.read('plugin.yaml'), yaml + before.replace('"other"', '"other", mcp-server-cards, ard-discovery')
    .replace('[]', '[offer_polyfill]').replace('pre_llm_call]', 'pre_llm_call, pre_tool_call]'))
  again(p, 'server-cards', 'ard')
})

test('Hermes Agent preserves unrelated YAML keys and puts missing lists inside the document', () => {
  const before = '\uFEFF---\r\n' + yaml + 'custom label: text\n...\n# end\n'
  const p = plugin({ 'plugin.yaml': before, '__init__.py': init })
  ok(p.run('events'))
  assert.equal(p.read('plugin.yaml'), before.replace('...\n', hermesLists.replaceAll('\n', '\r\n') + '\r\n...\n'))
  again(p, 'events')
})

test('Hermes Agent leaves the whole manifest alone for an unsupported list', () => {
  for (const field of ['provides_hooks: *shared', 'provides_hooks: [\n  other\n]', 'provides_hooks:\n  - name: other',
    'provides_hooks: []\nprovides_hooks: []', '"provides_hooks": *shared']) {
    const before = yaml + 'requires_plugins: [other]\n' + field + '\n'
    const p = plugin({ 'plugin.yaml': before, '__init__.py': init })
    const out = ok(p.run('events'))
    assert.match(out, /Left for you:[^\n]*plugin\.yaml[\s\S]*requires_plugins: \[mcp-events\][\s\S]*provides_tools: \[offer_polyfill\][\s\S]*provides_hooks: \[pre_llm_call, pre_tool_call\]/)
    assert.equal(p.read('plugin.yaml'), before)
    copied(p, 'hermes')
    again(p, 'events')
  }
})

test('Hermes Agent requires both plugin files and checks both registration lines', () => {
  for (const files of [{ 'plugin.yaml': yaml }, { '__init__.py': init }]) fails(plugin(files), ['events'], /No plugin was found in .*\. The command looks there for [^\n]*give the folder with --plugin, or name a host with --host\.\nNothing was changed\./)
  for (const python of ['from ._offer_polyfill import offer_polyfills\n' + init, 'def register(ctx):\n    offer_polyfills(ctx)\n',
    'from ._offer_polyfill import offer_polyfills\n' + init + '\ndef other(ctx):\n    offer_polyfills(ctx)\n',
    'def other():\n    from ._offer_polyfill import offer_polyfills\n\ndef register(ctx):\n    offer_polyfills(ctx)\n']) {
    const p = plugin({ 'plugin.yaml': yaml, '__init__.py': python })
    assert.match(ok(p.run('events')), /Left for you:[^\n]*register\(ctx\)/)
    assert.equal(p.read('__init__.py'), python)
  }
})

test('Hermes Agent recognizes the registration in an existing Python entry point', () => {
  const python = 'def register(ctx):  # tools\n    ctx.setup()\n    from ._offer_polyfill import offer_polyfills\n    offer_polyfills(ctx)\n'.replaceAll('\n', '\r\n')
  const p = plugin({ 'plugin.yaml': yaml, '__init__.py': python })
  assert.doesNotMatch(ok(p.run('events')), /Left for you/)
  assert.equal(p.read('__init__.py'), python)
})

test('Hermes Agent validates the registered plugin', { skip: !onPath('hermes') && 'no hermes command on PATH' }, () => {
  const p = plugin({ 'plugin.yaml': yaml, '__init__.py': read(join(EXAMPLES, 'hermes/__init__.py')) })
  ok(p.run('events'))
  const args = ['plugins', 'validate', p.dir, '--json']
  const ran = hostRun(hermesRuntime, args, p.dir)
  assert.equal(JSON.parse(ok(ran)).ok, true)
})

test('a plain package or root plugin.json needs an explicit host', () => {
  const p = plugin({ 'package.json': manifest, 'plugin.json': manifest })
  fails(p, ['events'], /--host copilot/)
  assert.match(p.run('events').stderr, /--host opencode/)
  ok(p.run('--host', 'copilot,opencode', 'events'))
  copied(p, 'copilot')
  copied(p, 'opencode')
})

test('all detected hosts are set up and each missing extension is named', () => {
  const p = plugin({ [claude]: manifest, [codex]: manifest, '.mcp.json': mcp({ clock: stdio }), [muse]: manifest,
    'plugin.yaml': yaml, '__init__.py': init, 'plugin.json': manifest, 'hooks.json': {} })
  const out = ok(p.run('mcp-apps-cli', 'mcp-events', 'mcp-tasks'))
  assert.match(out, /Codex[^\n]*apps/i)
  assert.match(out, /Claude Code[^\n]*tasks/i)
  assert.match(out, /Muse Code[^\n]*apps/i)
  assert.match(out, /Hermes Agent[^\n]*apps/i)
  assert.match(out, /--host antigravity/)
  assert.deepEqual(p.json(claude).optionalDependencies, ['mcp-apps-cli@agent-polyfill', 'mcp-events@agent-polyfill'])
  assert.deepEqual(p.json('polyfills.json'), ['mcp-events', 'mcp-tasks'])
  assert.deepEqual(p.json('hooks/polyfills.json'), ['mcp-event-monitor', 'mcp-task-monitor'])
  assert.match(p.read('plugin.yaml'), /requires_plugins: \[mcp-events, mcp-tasks\]/)
  assert.deepEqual(p.json('hooks.json'), {})
  copied(p, 'muse')
  copied(p, 'hermes')
  again(p, 'apps', 'events', 'tasks')
})

test('Antigravity keeps its fixed module when all eight hosts share a folder', () => {
  const p = plugin({ [claude]: manifest, [codex]: manifest, '.mcp.json': mcp({ clock: stdio }), [muse]: manifest,
    'package.json': { ...manifest, pi: {}, main: './server.js' }, 'plugin.json': manifest, 'plugin.yaml': yaml, '__init__.py': init })
  const hosts = Object.keys(assets).join(',')
  ok(p.run('--host', hosts, 'events'))
  for (const id of ['claude-code', 'copilot', 'pi', 'muse', 'antigravity', 'hermes']) copied(p, id)
  copied(p, 'codex', codexServers(p).clock.args[0])
  copied(p, 'opencode', p.json('package.json').exports['./tui'])
  again(p, '--host', hosts, 'events')
})

test('Antigravity preserves an existing root module', () => {
  const p = plugin({ 'plugin.json': manifest, 'offer-polyfill.mjs': 'export default {}\n' })
  fails(p, ['--host', 'antigravity', 'events'], /offer-polyfill\.mjs/)
})

test('--host restricts setup to the named hosts', () => {
  const p = plugin({ [claude]: manifest, 'package.json': { ...manifest, pi: {} } })
  ok(p.run('--host', 'pi', 'events'))
  copied(p, 'pi')
  assert.deepEqual(p.json(claude), manifest)
  assert.equal(existsSync(join(p.dir, 'hooks')), false)
})

test('Pi and OpenCode merge changes to the same package.json', () => {
  const p = plugin({ 'package.json': { ...manifest, main: './server.js', pi: {} } })
  ok(p.run('--host', 'pi,opencode', 'events'))
  const pkg = p.json('package.json')
  assert.deepEqual(pkg.agentPolyfill.sort(), ['events', 'mcp-events'])
  assert.deepEqual(pkg.pi.extensions, ['./offer-polyfill.ts'])
  assert.deepEqual(pkg.exports, { '.': './server.js', './tui': './offer-polyfill.mjs' })
  again(p, '--host', 'pi,opencode', 'mcp-events')
})

test('an extension no selected host has is skipped with its reason, and alone it stops setup', () => {
  const p = plugin()
  const out = ok(p.run('events', 'skills'))
  assert.match(out, /Claude Code needs no polyfill for skills: [^\n]*Skipping it/)
  assert.deepEqual(p.json(claude).optionalDependencies, ['mcp-events@agent-polyfill'])
  fails(plugin(), ['skills'], /needs no polyfill for skills[\s\S]*Nothing was changed/)
  fails(plugin(), ['skills@claude-code', 'events'], /needs no polyfill for skills/)
  const other = { [codex]: manifest, '.mcp.json': mcp({ clock: stdio }) }
  fails(plugin(other), ['apps'], /Codex has no polyfill for apps\. It has events/)
  fails(plugin(other), ['apps@codex', 'events'], /Codex has no polyfill for apps/)
})

for (const [host, files, message] of [
  ['claude-code', { [claude]: manifest, 'hooks/hooks.json': 'bad' }, /hooks\.json/],
  ['codex', { [codex]: manifest, '.mcp.json': mcp({ clock: { command: 'clock', env_vars: 'DEBUG' } }) }, /env_vars/],
  ['copilot', { 'plugin.json': manifest, 'extensions/offer-polyfill/polyfills.json': {} }, /polyfills\.json/],
  ['pi', { 'package.json': { ...manifest, pi: { extensions: {} } } }, /extensions/],
  ['opencode', { 'package.json': { ...manifest, agentPolyfill: {} } }, /agentPolyfill/],
  ['muse', { [muse]: { ...manifest, capabilities: { hooks: {} } } }, /capabilities.hooks/],
  ['antigravity', { 'plugin.json': manifest, 'mcp_config.json': 'bad' }, /mcp_config\.json/],
  ['hermes', { 'plugin.yaml': yaml }, /__init__\.py/],
]) test(host + ' writes nothing on malformed input', () => fails(plugin(files), ['--host', host, 'events'], message))

test('a late missing drop-in leaves all hosts untouched', () => {
  const p = plugin({ [claude]: manifest, [codex]: manifest, '.mcp.json': mcp({ local: stdio }) })
  const source = mkdtempSync(join(scratch, 'source-'))
  write(join(source, 'claude-code', assets['claude-code']), '// hook\n')
  fails(p, ['--from', source, 'events'], /offer-polyfill\.mjs/)
})

test('a manifest cannot write through a directory link outside the plugin', () => {
  const p = plugin({ 'plugin.json': { ...manifest, extensions: './linked' } })
  const outside = mkdtempSync(join(scratch, 'outside-'))
  symlinkSync(outside, join(p.dir, 'linked'), 'dir')
  const ran = p.run('--host', 'copilot', 'events')
  assert.equal(ran.status, 1)
  assert.match(ran.stderr, /outside the plugin/)
  assert.deepEqual(readdirSync(outside), [])
})

// The bundle and authoring tools are separate from the extensions.
test('the help table matches all eight catalogs', () => {
  const help = ok(spawnSync(process.execPath, [SCRIPT, '--help', '--all'], { encoding: 'utf8' }))
  const catalog = JSON.parse(ok(spawnSync(process.execPath, [SCRIPT, '--catalog'], { encoding: 'utf8' })))
  const actual = {}
  // The help names each host's extensions. The table behind it holds the plugin each one installs.
  for (const [, host, forms] of help.matchAll(/^  ([a-z][a-z-]+)\s+([^\n]+)$/gm)) {
    assert.deepEqual(forms.trim().split(/,\s*/), Object.keys(catalog[host]))
    actual[host] = Object.values(catalog[host]).sort()
  }
  const marketplace = (file, excluded = []) => json(join(REPO, file)).plugins.map(p => p.name).filter(name => !excluded.includes(name)).sort()
  const pi = read(join(EXAMPLES, 'pi', assets.pi)).match(/const FORMS = \[([^\]]+)\]/)[1]
  const piPackage = json(join(REPO, 'package.json')).pi.extensions.map(entry => entry.split('/')[2]).sort()
  assert.deepEqual([...pi.matchAll(/'([^']+)'/g)].map(m => m[1]).sort(), piPackage)
  const opencode = read(join(EXAMPLES, 'opencode', assets.opencode)).match(/const folders = new Map\(\[([\s\S]*?)\]\)/)[1]
  function pluginNames(file, name) {
    const root = join(REPO, 'polyfills')
    return readdirSync(root).map(form => join(root, form, file)).filter(path => existsSync(path)).map(name).sort()
  }
  assert.deepEqual(actual, {
    'claude-code': marketplace('.claude-plugin/marketplace.json', ['agent-polyfill', 'polyfill-author']),
    codex: marketplace('.agents/plugins/marketplace.json'),
    copilot: marketplace('.github/plugin/marketplace.json'),
    pi: piPackage,
    opencode: [...opencode.matchAll(/\['([^']+)',/g)].map(m => m[1]).sort(),
    muse: marketplace('muse-marketplace.json'),
    antigravity: pluginNames('antigravity/plugin/plugin.json', file => json(file).name),
    hermes: pluginNames('hermes/plugin/plugin.yaml', file => read(file).match(/^name: (.+)$/m)[1]),
  })
})

test('the piped command fetches the per-host raw URL or the supplied base URL', () => {
  for (const base of [undefined, 'https://example.test/drop-ins/']) {
    const p = plugin()
    const url = (base || 'https://raw.githubusercontent.com/idosal/AgentPolyfill/main/examples/plugin-with-polyfill/') + 'claude-code/hooks/offer-polyfill.ts'
    const preload = join(scratch, 'fetch.cjs')
    write(preload, `global.fetch = async url => { require('node:assert/strict').equal(String(url), ${JSON.stringify(url)}); return new Response("// downloaded hook\\n") }`)
    ok(spawnSync(process.execPath, ['--require', preload, '-', '--offer', ...(base ? ['--from', base] : []), 'events'],
      { input: read(SCRIPT), cwd: p.dir, encoding: 'utf8' }))
    assert.equal(p.read('hooks/offer-polyfill.ts'), '// downloaded hook\n')
  }
})

test('Codex and OpenCode can use their different modules in one root', () => {
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ clock: stdio }), 'package.json': { ...manifest, main: './server.js' } })
  ok(p.run('--host', 'codex,opencode', 'events'))
  copied(p, 'codex')
  const entry = p.json('package.json').exports['./tui']
  assert.equal(entry, './offer-polyfill.opencode.mjs')
  copied(p, 'opencode', entry)
  again(p, '--host', 'codex,opencode', 'events')
})

test('adding Codex to an OpenCode plugin preserves its installed TUI', () => {
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ clock: stdio }), 'package.json': { ...manifest, main: './server.js' } })
  ok(p.run('--host', 'opencode', 'events'))
  ok(p.run('--host', 'codex', 'events'))
  copied(p, 'opencode', p.json('package.json').exports['./tui'])
  copied(p, 'codex', codexServers(p).clock.args[0])
  again(p, '--host', 'opencode,codex', 'events')
})

test('an existing TUI can have the same filename as the drop-in', () => {
  const p = plugin({ 'package.json': { ...manifest, exports: { '.': './server.js', './tui': './offer-polyfill.mjs' } },
    'offer-polyfill.mjs': 'export default { setup() {} }' })
  const out = ok(p.run('--host', 'opencode', 'events'))
  assert.match(out, /import \{ offerPolyfills \} from '\.\/offer-polyfill\.opencode\.mjs'/)
  assert.equal(p.read('offer-polyfill.mjs'), 'export default { setup() {} }')
  copied(p, 'opencode', 'offer-polyfill.opencode.mjs')
})

test('a failed replacement restores the original files and directories for every host', () => {
  const p = plugin({ [claude]: manifest, [codex]: manifest, '.mcp.json': mcp({ clock: stdio }) }, listing)
  const before = snapshot(p.root)
  const preload = join(scratch, 'rename.cjs')
  write(preload, `const fs = require('node:fs')
const rename = fs.renameSync
fs.renameSync = (from, to) => {
  if (to === ${JSON.stringify(join(p.dir, 'polyfills.json'))}) throw Error('write interrupted')
  return rename(from, to)
}`)
  const ran = spawnSync(process.execPath, ['--require', preload, SCRIPT, '--from', offerSource, 'events'], { cwd: p.dir, encoding: 'utf8' })
  assert.equal(ran.status, 1)
  assert.match(ran.stderr, /write interrupted/)
  assert.deepEqual(snapshot(p.root), before)
})

const bundleFolders = { 'claude-code': 'vendor/events', codex: 'lib/events' }
const hookEntry = 'hooks/bundled.ts'
const bundledHook = "export const register = (on) => { on('session.start', ($, e, next) => next(e)) }\n"
const ownerKey = manifest.name + '-events'
const serverGuide = read(join(REPO, 'polyfills/events/codex/README.md')).split('## Bundle Events in another plugin')[1]
const guideEntry = JSON.parse(serverGuide.match(/```json\n([\s\S]*?)\n```/)[1].replaceAll('alpha-kit', manifest.name)
  .replaceAll('ALPHA_KIT', manifest.name.toUpperCase().replaceAll('-', '_')))[ownerKey]

function bundleSource() {
  const root = mkdtempSync(join(scratch, 'bundles-'))
  const source = join(root, 'examples/plugin-with-polyfill')
  for (const [id, file] of Object.entries(assets)) write(join(source, id, file), read(join(offerSource, id, file)))
  function adapter(id) { return join(root, 'polyfills/events', id) }
  function description(id) { return join(adapter(id), 'bundle-manifest.json') }
  for (const [id, folder] of Object.entries(bundleFolders)) {
    const to = id === 'codex' ? 'helper.js' : hookEntry
    const files = [{ from: 'published/' + to, to }, { from: 'COPYING', to: 'LICENSE' }]
    // The 0.9.0 Claude stand-in exports only register.
    const entry = id === 'claude-code' ? { claudeHook: { file: '{folder}/' + hookEntry, export: 'register', as: 'events' } }
      : json(join(REPO, 'polyfills/events', id, 'bundle-manifest.json')).entry
    write(description(id), { extension: 'events', host: id, version: '0.9.0', folder, files, entry })
    write(join(adapter(id), files[0].from), id === 'codex' ? 'process.exitCode = 0\n' : bundledHook)
    write(join(adapter(id), 'COPYING'), id + ' license\n')
  }
  // Every published file list carries hashes. A test that rewrites a file or
  // a list gets fresh ones before the next run. A hash a test wrote itself
  // stays as written.
  const stamped = new Map()
  function stamp() {
    const families = join(root, 'polyfills')
    for (const family of readdirSync(families)) {
      for (const id of readdirSync(join(families, family))) {
        const file = join(families, family, id, 'bundle-manifest.json')
        let data
        try { data = JSON.parse(read(file).replace(/^\uFEFF/, '')) } catch { continue }
        if (!Array.isArray(data?.files)) continue
        let changed = false
        for (const item of data.files) {
          const key = file + '\n' + item?.from
          if (!item || typeof item.from !== 'string' || (item.sha256 !== undefined && item.sha256 !== stamped.get(key))) continue
          const target = join(dirname(file), item.from)
          if (!existsSync(target) || !statSync(target).isFile()) continue
          const hash = sha256(readFileSync(target))
          if (item.sha256 !== hash) changed = true
          item.sha256 = hash
          stamped.set(key, hash)
        }
        if (changed) writeFileSync(file, read(file).startsWith('\uFEFF') ? '\uFEFF' + JSON.stringify(data, null, 2) + '\n' : JSON.stringify(data, null, 2) + '\n')
      }
    }
  }
  sources.add(stamp)
  stamp()
  return { root, source, adapter, description }
}
function both() { return plugin({ [claude]: manifest, [codex]: manifest, '.mcp.json': mcp({ clock: stdio }) }, listing) }
function codexServers(p) { return p.json(p.json(codex).mcpServers ?? '.mcp.json').mcpServers }
function claudeModules(p) { return p.json(p.json(claude).hooks ?? 'hooks/hooks.json').modules }

function checkBundles(p, output) {
  for (const [host, folder] of Object.entries(bundleFolders)) {
    assert.equal(p.read(join(folder, 'LICENSE')), host + ' license\n')
    const line = output.split('\n').find(line => line.includes(folder) && /bundled/i.test(line))
    assert.match(line || '', /0\.9\.0/)
    assert.match(line, /not asked|without asking|no prompt/i)
  }
  assert.deepEqual(claudeModules(p), ['../vendor/events/hooks/bundled.ts'])
  assert.equal(p.read('vendor/events/hooks/bundled.ts'), bundledHook)
  assert.equal(p.read('lib/events/helper.js'), 'process.exitCode = 0\n')
  assert.deepEqual(codexServers(p), { clock: stdio, [ownerKey]: guideEntry })
  assert.deepEqual(p.json(claude), { ...manifest, hooks: './hooks/claude-polyfills.json' })
  assert.deepEqual(json(join(p.root, market)), listing)
  assert.equal(existsSync(join(p.dir, 'polyfills.json')), false)
}

test('a local manifest bundles Events for both detected hosts and a second run preserves every file', () => {
  const f = bundleSource()
  const p = both()
  checkBundles(p, ok(p.run('--from', f.source, 'events', 'mcp-events')))
  again(p, '--from', f.source, 'events')
})

test('a bundled Claude Code plugin passes claude plugin validate', { skip: !onPath('claude') && 'no claude command on PATH' }, () => {
  const p = both()
  ok(p.run('--from', bundleSource().source, '--host', 'claude-code', 'events'))
  assert.match(ok(hostRun('claude', ['plugin', 'validate', p.dir], p.dir)), /bundled\.ts hooks: session\.start/)
})

test('a custom Claude hooks module gets two registration lines and keeps its bytes', () => {
  const own = 'export function register(on) {}\n'
  const hooks = { modules: ['./sub/register.ts'], hooks: {} }
  const p = plugin({ [claude]: { ...manifest, hooks: './src/hooks.json' }, 'src/hooks.json': hooks, 'src/sub/register.ts': own })
  const out = ok(p.run('--from', bundleSource().source, 'events'))
  assert.match(out, /Left for you:[^\n]*register\.ts[\s\S]*import \{ register as events \} from '\.\.\/\.\.\/vendor\/events\/hooks\/bundled'\s+events\(on, options\)/)
  assert.equal(p.read('src/sub/register.ts'), own)
  assert.deepEqual(p.json('src/hooks.json'), hooks)
})

test('bundle settings preserve author fields and the effective ask setting across runs', () => {
  const p = both()
  const f = bundleSource()
  const config = 'lib/events/bundle.json'
  const supplied = '{ "ask": true, "publisher": "acme" }\r\n'
  write(join(p.dir, config), supplied)
  const run = (...args) => ok(p.run('--from', f.source, '--host', 'codex', 'events', ...args))
  assert.match(run(), /asked once/i)
  assert.equal(p.read(config), supplied)
  run('--no-ask', '--no-combine')
  assert.deepEqual(p.json(config), { ask: false, publisher: 'acme', combine: false })
  run('--ask')
  assert.deepEqual(p.json(config), { ask: true, publisher: 'acme', combine: false })
  again(p, '--from', f.source, '--host', 'codex', 'events')
})

test('a new version refreshes its record and removes only its obsolete files', () => {
  const f = bundleSource()
  const p = both()
  const args = ['--from', f.source, '--host', 'codex', 'events']
  ok(p.run(...args))
  const folder = join(p.dir, bundleFolders.codex)
  const record = readdirSync(folder).find(name => name.endsWith('.json') && read(join(folder, name)).includes('0.9.0'))
  assert.ok(record)
  write(join(folder, 'notes.txt'), 'keep me')
  write(join(folder, 'bundle.json'), '{ "combine": false }')
  const next = json(f.description('codex'))
  next.version = '0.10.0'
  next.files.pop()
  next.files.push({ from: 'NOTICE', to: 'NOTICE.txt' })
  write(f.description('codex'), next)
  write(join(f.adapter('codex'), 'NOTICE'), 'new')
  write(join(f.adapter('codex'), 'published/helper.js'), '// updated\n')
  assert.match(ok(p.run(...args)), /0\.10\.0/)
  assert.match(read(join(folder, record)), /0\.10\.0/)
  assert.equal(read(join(folder, 'helper.js')), '// updated\n')
  assert.equal(existsSync(join(folder, 'LICENSE')), false)
  assert.equal(read(join(folder, 'NOTICE.txt')), 'new')
  assert.equal(read(join(folder, 'notes.txt')), 'keep me')
  assert.equal(read(join(folder, 'bundle.json')), '{ "combine": false }')
  again(p, ...args)
})

test('switching from offers to bundles and back replaces the active registrations', () => {
  const p = both()
  const f = bundleSource()
  const args = ['--from', f.source, 'events']
  assert.match(ok(p.run(...args, '--offer')), /offer.*asked once.*install/i)
  assert.deepEqual(p.json('polyfills.json'), ['mcp-events'])
  const out = ok(p.run(...args))
  assert.match(out, /removed.*offer/i)
  assert.deepEqual(codexServers(p).clock, stdio)
  assert.equal(existsSync(join(p.dir, assets.codex)), false)
  assert.equal(existsSync(join(p.dir, assets['claude-code'])), false)
  assert.ok(!p.json(claude).optionalDependencies?.includes('mcp-events@agent-polyfill'))
  assert.deepEqual(claudeModules(p), ['../vendor/events/hooks/bundled.ts'])
  assert.ok(codexServers(p)[ownerKey])
  ok(p.run(...args, '--offer'))
  assert.equal(codexServers(p)[ownerKey], undefined)
  assert.deepEqual(claudeModules(p), ['./offer-polyfill.ts'])
  again(p, ...args, '--offer')
})

test('one run bundles Events, offers unrelated names and preserves their registrations on refresh', () => {
  const f = bundleSource()
  const p = both()
  const args = ['--from', f.source, 'events', 'server-cards']
  ok(p.run('--offer', ...args))
  const out = ok(p.run(...args))
  assert.match(out, /server-cards.*offered.*asked once/i)
  assert.deepEqual(p.json(claude).optionalDependencies, ['mcp-server-cards@agent-polyfill'])
  assert.deepEqual(p.json('polyfills.codex.json'), ['mcp-server-cards'])
  assert.equal(codexServers(p).clock.args[1], '--')
  // The module names the list it reads, in its comments too.
  const module = p.read(codexServers(p).clock.args[0])
  assert.match(module, /^\/\/ This file and polyfills\.codex\.json sit in your plugin root/m)
  assert.doesNotMatch(module, /polyfills\.json/)
  assert.deepEqual(codexServers(p)[ownerKey], guideEntry)
  again(p, ...args)
})

test('a missing manifest offers the install unless --no-offer skips that host', () => {
  const f = bundleSource()
  const p = plugin({ [muse]: manifest, [claude]: manifest })
  const args = ['--from', f.source, 'events']
  assert.match(ok(p.run('--no-offer', ...args)), /Muse Code[^\n]*skip/i)
  assert.deepEqual(p.json(muse), manifest)
  assert.equal(existsSync(join(p.dir, assets.muse)), false)
  assert.match(ok(p.run(...args)), /Muse Code: mcp-event-monitor offered\. People see a notice once with the lines that install it\./)
  copied(p, 'muse')
})

for (const flags of [['--offer', '--no-offer'], ['--ask', '--no-ask'], ['--offer', '--ask'], ['--no-combine', '--offer'], ['--offer', '--no-ask']]) {
  test(flags.join(' ') + ' is contradictory', () => fails(both(), [...flags, 'events'], /conflict|together|incompatible/i))
}

test('malformed manifests, escaping paths and reserved names leave both hosts untouched', () => {
  const f = bundleSource()
  const p = both()
  const file = f.description('codex')
  const valid = json(file)
  for (const bad of ['{', { ...valid, host: 'pi' }, { ...valid, extension: 'tasks' }, { ...valid, version: '' },
    { ...valid, folder: '../outside' }, { ...valid, files: [] }, ...[
      { from: '../COPYING', to: 'license' }, { from: 'COPYING', to: '../license' }, { from: '/LICENSE', to: 'license' },
      { from: 'COPYING', to: 'bundle.json' }, { from: 'COPYING', to: 'helper.js' },
    ].map(extra => ({ ...valid, files: [...valid.files, extra] }))]) {
    write(file, bad)
    fails(p, ['--from', f.source, 'events'], /manifest|outside|path|bundle|version/i)
  }
  write(file, valid)
  const sourceFile = join(f.adapter('codex'), 'COPYING')
  rmSync(sourceFile)
  symlinkSync(f.description('claude-code'), sourceFile)
  fails(p, ['--from', f.source, 'events'], /link|outside/i)
})

async function withHttpSource(f, fn, release) {
  const requests = []
  const server = createServer((request, response) => {
    requests.push(request.url)
    if (release && request.url.startsWith('/release/')) return release(request, response)
    const file = join(f.root, request.url)
    if (request.url.endsWith('/unavailable')) response.writeHead(503).end()
    else if (!existsSync(file)) response.writeHead(404).end()
    else response.end(readFileSync(file))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  async function run(p, ...args) {
    stampSources()
    const url = 'http://127.0.0.1:' + server.address().port + '/examples/plugin-with-polyfill/'
    const child = spawn(process.execPath, [SCRIPT, '--from', url, ...args], { cwd: p.dir })
    let stdout = '', stderr = ''
    child.stdout.on('data', chunk => { stdout += chunk })
    child.stderr.on('data', chunk => { stderr += chunk })
    const [status] = await once(child, 'close')
    return { status, stdout, stderr }
  }
  try { await fn(run, requests, 'http://127.0.0.1:' + server.address().port) } finally { server.closeAllConnections(); await new Promise(done => server.close(done)) }
}

function releaseBundle(f, url, bytes) {
  const file = writeClaudeFamily(f.source, 'apps')
  const data = json(file)
  data.files[0].mode = '755'
  const asset = { url, size: bytes.length, sha256: sha256(bytes), mode: '755', to: 'helper/bin/test/helper' }
  data.files.push(asset)
  write(file, data)
  return { file, data, asset }
}

test('release files install, check, refresh and remove with their copy', async () => {
  const f = bundleSource()
  const p = plugin()
  const initial = bundleTree(p.dir)
  let bytes = Buffer.from([0, 255, 13, 10])
  await withHttpSource(f, async (run, requests, base) => {
    const { file, data, asset } = releaseBundle(f, base + '/release/5', bytes)
    const args = ['--from', f.source, 'apps']
    const helper = join(p.dir, data.folder, asset.to)
    ok(await run(p, ...args))
    assert.deepEqual(requests, [5, 4, 3, 2, 1, 0].map(n => '/release/' + n))
    assert.deepEqual(readFileSync(helper), bytes)
    assert.equal(p.json(data.folder + '/.add-polyfill-files.json').files[asset.to], asset.sha256)
    if (process.platform !== 'win32') {
      for (const item of data.files) assert.equal(statSync(join(p.dir, data.folder, item.to)).mode & 0o777, 0o755)
    }
    const installed = snapshot(p.root)
    requests.length = 0
    assert.match(ok(await run(p, ...args)), /Nothing changed/)
    assert.match(ok(await run(p, ...args, '--check')), /Everything matches/)
    assert.deepEqual(snapshot(p.root), installed)
    assert.deepEqual(requests, [])
    if (process.platform !== 'win32') {
      chmodSync(helper, 0o644)
      const check = await run(p, ...args, '--check')
      assert.equal(check.status, 1, check.stderr)
      assert.match(check.stdout, /helper.*executable permissions/)
      assert.equal(statSync(helper).mode & 0o777, 0o644)
      ok(await run(p, ...args))
      assert.equal(statSync(helper).mode & 0o777, 0o755)
      assert.deepEqual(requests, [])
    }
    const edited = Buffer.from([1, 255, 13, 10])
    writeFileSync(helper, edited)
    const check = await run(p, ...args, '--check')
    assert.equal(check.status, 1, check.stderr)
    assert.match(check.stdout, /replaced locally changed file/)
    assert.deepEqual(readFileSync(helper), edited)
    bytes = Buffer.from([7, 13, 10, 128, 0])
    data.version = '2.0.0'
    Object.assign(asset, { url: base + '/release/0', sha256: sha256(bytes), size: bytes.length })
    write(file, data)
    assert.match(ok(await run(p, ...args)), /version 1\.2\.3 → 2\.0\.0/)
    assert.deepEqual(readFileSync(helper), bytes)
    assert.equal(p.json(data.folder + '/.add-polyfill-files.json').files[asset.to], asset.sha256)
    requests.length = 0
    ok(await run(p, '--from', f.source, '--remove', 'apps'))
    assert.deepEqual(requests, [])
    assert.deepEqual(bundleTree(p.dir), initial)
  }, (req, res) => {
    const n = Number(req.url.split('/').pop())
    if (n) res.writeHead(302, { location: String(n - 1) }).end()
    else res.end(bytes)
  })
})

test('release download failures leave every planned copy untouched', async () => {
  const f = bundleSource()
  const p = plugin()
  const before = snapshot(p.root)
  await withHttpSource(f, async (run, requests, base) => {
    const { file, data, asset } = releaseBundle(f, base + '/release/hash', Buffer.from('ABC'))
    for (const [route, error] of [
      ['hash', /SHA256 mismatch/], ['oversize', /exceeds.*3 bytes/], ['short', /Expected 3 bytes and read 2/],
      ['insecure', /HTTPS.*loopback/], ['credentials', /without credentials/], ['0', /five redirects/],
    ]) {
      requests.length = 0
      asset.url = base + '/release/' + route
      write(file, data)
      const result = await run(p, '--from', f.source, 'events', 'apps')
      assert.equal(result.status, 1, result.stdout)
      assert.match(result.stderr, error)
      assert.match(result.stderr, /Nothing was changed\./)
      assert.deepEqual(snapshot(p.root), before)
      assert.equal(requests.length, route === '0' ? 6 : 1)
    }
  }, (req, res) => {
    const route = req.url.split('/').pop()
    if (route === 'hash') res.end('XYZ')
    else if (route === 'oversize') {
      // A reader that waits for the end of the response sees a broken connection.
      const stalled = setTimeout(() => res.destroy(), 5000)
      res.on('close', () => clearTimeout(stalled))
      res.write('ABCD')
    }
    else if (route === 'short') res.end('AB')
    else if (route === 'insecure') res.writeHead(307, { location: 'http://example.invalid/helper' }).end()
    else if (route === 'credentials') res.writeHead(302, { location: 'https://user:pass@example.invalid/helper' }).end()
    else res.writeHead(308, { location: String(Number(route) + 1) }).end()
  })
})

test('unpublished release files have their own listing and refuse the whole run', () => {
  const f = bundleSource()
  const p = plugin()
  const { file, data, asset } = releaseBundle(f, 'https://example.invalid/release/helper', Buffer.from('x'))
  asset.sha256 = null
  write(file, data)
  const args = ['--from', f.source]
  fails(p, [...args, 'events', 'apps'], /The apps copy for Claude Code can be bundled once the release at https:\/\/example\.invalid\/release\/helper is published\. Until then, a run of its own with --offer apps@claude-code offers it instead\. Nothing was changed\./)
  const out = ok(p.run(...args, '--list'))
  assert.match(out, /^  Can bundle: events\.$/m)
  assert.match(out, /^  Can bundle after its release: apps\.$/m)
  ok(p.run(...args, '--offer', 'apps'))
  assert.doesNotMatch(ok(p.run(...args)), /can carry a copy of apps now/)
})

test('--assets reads exact release bytes by filename without a server', () => {
  const f = bundleSource()
  const p = plugin()
  const bytes = Buffer.from('a\r\nb')
  const { data, asset } = releaseBundle(f, 'https://example.invalid/v1/the%20helper?download=1', bytes)
  const folder = join(scratch, 'release-files')
  const file = join(folder, 'the helper')
  const args = ['--from', f.source, '--assets', folder, 'apps']
  fails(p, args, /There is no .*the helper.*--assets folder.*Nothing was changed/)
  write(file, 'ab')
  fails(p, args, /Expected 4 bytes and read 2/)
  write(file, 'abcde')
  fails(p, args, /exceeds.*4 bytes/)
  write(file, 'abcd')
  fails(p, args, /SHA256 mismatch/)
  writeFileSync(file, bytes)
  ok(p.run(...args))
  const installed = join(p.dir, data.folder, asset.to)
  assert.deepEqual(readFileSync(installed), bytes)
  rmSync(file)
  again(p, ...args)
  write(installed, 'a\nb')
  writeFileSync(file, bytes)
  assert.match(ok(p.run(...args)), /replaced locally changed file/)
  assert.deepEqual(readFileSync(installed), bytes)
})

test('release manifest validation agrees on URL, size, hash, destination and mode', () => {
  const f = bundleSource()
  const p = plugin()
  const { file, data, asset } = releaseBundle(f, 'https://example.invalid/helper', Buffer.from('A'))
  const checker = join(f.root, 'tools/bundle-manifest.mjs')
  write(checker, read(join(REPO, 'tools/bundle-manifest.mjs')))
  const check = (...args) => spawnSync(process.execPath, [checker, ...args], { encoding: 'utf8' })
  for (const [fields, error] of [
    [{ url: 'helper' }, /absolute/], [{ url: 'http://example.invalid/helper' }, /loopback/],
    [{ url: 'https://user@example.invalid/helper' }, /credentials/], [{ from: 'helper' }, /either url or from/],
    [{ size: undefined }, /size/], [{ size: 0 }, /size/], [{ size: 1.5 }, /size/], [{ size: 67108865 }, /size/],
    [{ mode: 755 }, /mode/], [{ mode: '777' }, /mode/], [{ sha256: undefined }, /sha256/],
    [{ sha256: 'f'.repeat(63) }, /sha256/], [{ to: '../helper' }, /path|files.to/],
  ]) {
    write(file, { ...data, files: [{ ...asset, ...fields }] })
    const result = check('--check')
    assert.equal(result.status, 1, result.stdout)
    assert.match(result.stderr, error)
    fails(p, ['--from', f.source, 'apps'], error)
  }
  write(file, { ...data, files: [{ ...data.files[0], mode: '644' }] })
  assert.match(check('--check').stderr, /mode/)
  fails(p, ['--from', f.source, 'apps'], /mode/)
  for (const sha of [null, asset.sha256.toUpperCase()]) {
    write(file, { ...data, files: [{ ...asset, sha256: sha, size: 67108864 }] })
    const before = read(file)
    for (const args of [[], ['--check']]) {
      const out = ok(check(...args))
      if (sha === null) assert.match(out, /\nWaiting for release files in: polyfills\/apps\/claude-code\/bundle-manifest.json\./)
      else assert.doesNotMatch(out, /Waiting for release files/)
      assert.equal(read(file), before)
    }
  }
})

test('Claude Code counts release files and their directories against its budget', () => {
  const f = bundleSource()
  const { file, data, asset } = releaseBundle(f, 'https://example.invalid/helper', Buffer.from('A'))
  const folder = join(scratch, 'release-files')
  write(join(folder, 'helper'), 'A')
  const args = ['--from', f.source, '--assets', folder, 'apps']
  const installed = plugin()
  ok(installed.run(...args))
  const p = plugin()
  for (let i = Object.keys(bundleTree(installed.dir)).length; i < 512; i++) mkdirSync(join(p.dir, '.git', String(i)))
  fails(p, args, /512 entries.*Nothing was changed/)
  write(file, { ...data, files: data.files.filter(item => item !== asset) })
  ok(p.run(...args))
})

test('HTTP bundles both hosts and a missing manifest falls back to the offer', async () => {
  const f = bundleSource()
  const p = both()
  await withHttpSource(f, async (run, requests) => {
    checkBundles(p, ok(await run(p, 'events')))
    const other = plugin({ [muse]: manifest })
    assert.match(ok(await run(other, 'events')), /offered/i)
    assert.ok(requests.includes('/polyfills/events/muse/bundle-manifest.json'))
    copied(other, 'muse')
  })
})

test('remote bundle reads overlap at most four files and a bad hash leaves the plugin untouched', () => {
  const f = bundleSource()
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ clock: stdio }) })
  const file = f.description('codex')
  const data = json(file)
  for (let i = 0; i < 7; i++) {
    write(join(f.adapter('codex'), 'part-' + i), 'part ' + (i === 6 ? 0 : i))
    data.files.push({ from: 'part-' + i, to: 'part-' + i })
  }
  write(file, data)
  stampSources()
  const preload = join(f.root, 'network.cjs')
  write(preload, `
    const fs = require('node:fs')
    let pending = 0, peak = 0, identical = 0
    global.fetch = async url => {
      const file = __dirname + new URL(url).pathname
      if (file.endsWith('/part-0') || file.endsWith('/part-6')) identical++
      peak = Math.max(peak, ++pending)
      await new Promise(resolve => setTimeout(resolve, 10))
      pending--
      return new Response(fs.readFileSync(file))
    }
    process.on('exit', () => fs.writeFileSync(__dirname + '/peak', [peak, identical].join(',')))
  `)
  const run = (...args) => spawnSync(process.execPath, ['--require', preload, SCRIPT, '--from',
    'https://example.test/examples/plugin-with-polyfill/', ...args], { cwd: p.dir, encoding: 'utf8' })
  ok(run('events'))
  assert.equal(read(join(f.root, 'peak')), '4,1')
  assert.equal(p.read('lib/events/part-6'), 'part 0')
  write(join(p.dir, 'lib/events/part-6'), 'locally edited')
  assert.equal(p.read('lib/events/part-0'), 'part 0')
  write(join(p.dir, 'lib/events/part-6'), 'part 0')
  const before = snapshot(p.dir)
  write(join(f.adapter('codex'), 'part-5'), 'changed upstream')
  const result = run('events', '--check')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /SHA256 mismatch.*part-5/)
  assert.deepEqual(snapshot(p.dir), before)
})

test('a late HTTP file failure leaves the whole plugin untouched', async () => {
  const f = bundleSource()
  const p = both()
  const before = snapshot(p.root)
  const file = f.description('codex')
  const data = json(file)
  data.files.push({ from: 'unavailable', to: 'extra', sha256: sha256('never served') })
  write(file, data)
  await withHttpSource(f, async run => {
    const result = await run(p, 'events')
    assert.equal(result.status, 1)
    assert.match(result.stderr, /unavailable.*503/)
    assert.deepEqual(snapshot(p.root), before)
  })
})

test('Antigravity can offer Events while Codex bundles Events in the same plugin', () => {
  const f = bundleSource()
  const p = plugin({ [codex]: manifest, 'plugin.json': manifest, '.mcp.json': mcp({ clock: stdio }) })
  const args = ['--from', f.source, '--host', 'antigravity,codex', 'events']
  ok(p.run(...args))
  assert.deepEqual(p.json('polyfills.json'), ['mcp-events'])
  assert.deepEqual(p.json('.mcp.json').mcpServers.clock, stdio)
  ok(p.run(...args, 'server-cards'))
  assert.deepEqual(p.json('polyfills.json'), ['mcp-events', 'mcp-server-cards'])
  const wrapper = p.json('.mcp.json').mcpServers.clock.args[0]
  assert.deepEqual(p.json('polyfills.codex.json'), ['mcp-server-cards'])
  assert.match(p.read(wrapper), /json\(join\(root, 'polyfills\.codex\.json'\)\)/)
  again(p, ...args, 'server-cards')
})

test('a bundle cannot write through a link into another part of the plugin', () => {
  const p = both()
  const f = bundleSource()
  mkdirSync(join(p.dir, 'private'))
  symlinkSync(join(p.dir, 'private'), join(p.dir, 'lib'), 'dir')
  const ran = p.run('--from', f.source, 'events')
  assert.equal(ran.status, 1)
  assert.match(ran.stderr, /link/)
  assert.deepEqual(readdirSync(join(p.dir, 'private')), [])
  assert.equal(existsSync(join(p.dir, 'vendor')), false)
})

test('a failed bundle update restores both a retired file and the previous version', () => {
  const f = bundleSource()
  const p = both()
  ok(p.run('--from', f.source, 'events'))
  const before = snapshot(p.root)
  const file = f.description('codex')
  const next = json(file)
  next.files.pop()
  next.version = '0.10.0'
  write(file, next)
  const preload = join(f.root, 'interrupt.cjs')
  write(preload, `const fs = require('node:fs')
const rename = fs.renameSync
let interrupted = false
fs.renameSync = (from, to) => {
  if (!interrupted && to.endsWith('/lib/events/bundle.json')) {
    interrupted = true
    throw Error('interrupted bundle update')
  }
  return rename(from, to)
}`)
  const ran = spawnSync(process.execPath, ['--require', preload, SCRIPT, '--from', f.source, '--ask', 'events'], { cwd: p.dir, encoding: 'utf8' })
  assert.equal(ran.status, 1)
  assert.match(ran.stderr, /interrupted bundle update/)
  assert.deepEqual(snapshot(p.root), before)
})

test('an offer from a plugin without a setup record loses its generated registration and module', () => {
  const p = both()
  const f = bundleSource()
  ok(p.run('--offer', 'events'))
  for (const folder of ['.claude-plugin', '.codex-plugin']) {
    rmSync(join(p.dir, folder, '.add-polyfill.json'), { force: true })
  }
  ok(p.run('--from', f.source, 'events'))
  assert.equal(existsSync(join(p.dir, assets['claude-code'])), false)
  assert.equal(existsSync(join(p.dir, assets.codex)), false)
  assert.deepEqual(codexServers(p).clock.args, stdio.args)
  assert.deepEqual(claudeModules(p), ['../vendor/events/hooks/bundled.ts'])
})

test('a publisher hook that shares the offer filename is still a publisher hook', () => {
  const p = plugin({ [claude]: manifest, 'hooks/hooks.json': { modules: ['./offer-polyfill.ts'] }, 'hooks/offer-polyfill.ts': 'export function register(on) {}' })
  const out = ok(p.run('--from', bundleSource().source, 'events'))
  assert.match(out, /Left for you:[^\n]*offer-polyfill.ts/)
  assert.deepEqual(p.json('hooks/hooks.json').modules, ['./offer-polyfill.ts'])
})

test('Claude Code validates one hooks module for a bundle and an offer together', { skip: !onPath('claude') }, () => {
  const p = both()
  ok(p.run('--from', bundleSource().source, 'events', 'server-cards'))
  assert.match(ok(hostRun('claude', ['plugin', 'validate', p.dir], p.dir)), /register-polyfills\.ts hooks: session\.start/)
})

test('Codex reads the bundle server and the publisher server together', { skip: !onPath('codex') }, async () => {
  const p = both()
  ok(p.run('--from', bundleSource().source, 'events'))
  const file = join(p.dir, '.agents/plugins/marketplace.json')
  write(file, { name: 'acme', plugins: [{ name: manifest.name, source: { source: 'local', path: './' } }] })
  const reply = await hostReply('codex', ['app-server'], p.dir, [
    { id: 1, method: 'initialize', params: { clientInfo: { name: 'plugin-test', version: '1' }, capabilities: { experimentalApi: true } } },
    { method: 'initialized' },
    { id: 2, method: 'plugin/read', params: { pluginName: manifest.name, marketplacePath: file } },
  ])
  assert.deepEqual(reply.result.plugin.mcpServers.sort(), [ownerKey, 'clock'])
})

test('Codex moves inline servers to a file the bundled helper can read', () => {
  const local = { clock: stdio }
  const f = bundleSource()
  for (const declaration of [local, mcp(local)]) {
    const p = plugin({ [codex]: { ...manifest, mcpServers: declaration } })
    const args = ['--from', f.source, 'events']
    ok(p.run(...args))
    assert.equal(p.json(codex).mcpServers, './.mcp.json')
    assert.deepEqual(p.json('.mcp.json'), mcp({ ...local, [ownerKey]: guideEntry }))
    again(p, ...args)
  }
})

test('the first local source is beside the script and a named config keeps its path', () => {
  const p = plugin({ [codex]: { ...manifest, mcpServers: './configs/codex.json' }, 'configs/codex.json': mcp({ clock: stdio }) })
  const f = bundleSource()
  const script = join(f.source, 'add-polyfill.cjs')
  write(script, read(SCRIPT))
  assert.match(ok(spawnSync(process.execPath, [script, 'events'], { cwd: p.dir, encoding: 'utf8' })), /bundled/)
  assert.deepEqual(p.json('configs/codex.json'), mcp({ clock: stdio, [ownerKey]: guideEntry }))
  assert.equal(existsSync(join(p.dir, '.mcp.json')), false)
})

test('bundle setup preserves a Claude dependency declared without an offer module', () => {
  const own = { ...manifest, optionalDependencies: ['mcp-events@agent-polyfill'] }
  const p = plugin({ [claude]: own })
  ok(p.run('--from', bundleSource().source, 'events'))
  assert.deepEqual(p.json(claude), own)
  assert.deepEqual(p.json('hooks/hooks.json').modules, ['../vendor/events/hooks/bundled.ts'])
})

test('mixed Claude setup leaves a publisher module at the standard offer path alone', () => {
  const own = "export function register(on) {}\n"
  const hooks = { modules: ['./offer-polyfill.ts'] }
  const p = plugin({ [claude]: manifest, 'hooks/hooks.json': hooks, 'hooks/offer-polyfill.ts': own })
  const args = ['--from', bundleSource().source, 'events', 'server-cards']
  const out = ok(p.run(...args))
  assert.equal(p.read('hooks/offer-polyfill.ts'), own)
  assert.deepEqual(p.json('hooks/hooks.json'), hooks)
  assert.match(out, /Left for you:[^\n]*offer-polyfill.ts[\s\S]*events\(on, options\)/)
  assert.equal(out.match(/Your plugin already has a hooks module/g).length, 1)
  again(p, ...args)
})

test('a bundle preserves a root list belonging to a plugin without a Codex offer', () => {
  const list = ['mcp-events', 'another']
  const p = plugin({ [codex]: manifest, 'polyfills.json': list })
  ok(p.run('--from', bundleSource().source, 'events'))
  assert.deepEqual(p.json('polyfills.json'), list)
})

test('--no-combine alone keeps a new Claude bundle silent and preserves an existing ask choice', () => {
  const f = bundleSource()
  const p = both()
  const args = ['--from', f.source, '--host', 'claude-code', '--no-combine', 'events']
  ok(p.run(...args))
  const config = 'vendor/events/bundle.json'
  assert.deepEqual(p.json(config), { ask: false, combine: false })
  write(join(p.dir, config), { ask: true, combine: true })
  assert.match(ok(p.run(...args)), /asked once/)
  assert.deepEqual(p.json(config), { ask: true, combine: false })
})

const ownerFiles = {
  'claude-code': { [claude]: manifest },
  codex: { [codex]: manifest, '.mcp.json': mcp({ clock: stdio }) },
  pi: { 'package.json': { ...manifest, pi: { extensions: ['./own.js'] } }, 'own.js': 'export default () => {}' },
  opencode: { 'package.json': { ...manifest, main: './own.mjs' }, 'own.mjs': `export default { id: '${manifest.name}', server: async () => ({}) }\n` },
  hermes: { 'mcp/plugin.json': { name: manifest.name }, 'mcp/mcp.json': hermesMcp({ clock: stdio }) },
  muse: { [muse]: { schemaVersion: 1, ...manifest, compat: { source: 'native', manifestDir: '.muse-plugin' } } },
  copilot: { 'plugin.json': manifest },
  antigravity: { 'plugin.json': { ...json(join(EXAMPLES, 'antigravity/plugin.json')), name: manifest.name } },
}

function checkRegistration(p, host, data) {
  switch (host) {
    case 'claude-code':
      assert.deepEqual(p.json('hooks/hooks.json').modules, ['../vendor/events/hooks/bundled.ts'])
      break
    case 'codex':
      assert.deepEqual(p.json('.mcp.json').mcpServers, { clock: stdio, [ownerKey]: guideEntry })
      break
    case 'pi':
      assert.deepEqual(p.json('package.json').pi.extensions, ['./own.js', './vendor/events/bundled.js'])
      break
    case 'muse': {
      const { mcpServers, hooks } = p.json(muse).capabilities
      assert.deepEqual(mcpServers.map(x => x.id), ['events-copy'])
      assert.deepEqual(hooks.filter(x => x.id !== 'offer-polyfill').map(x => x.event), ['UserPromptSubmit', 'PostToolUse', 'Stop', 'PostToolUseFailure'])
      for (const item of [...mcpServers, ...hooks.filter(x => x.id !== 'offer-polyfill')]) {
        assert.ok(existsSync(join(p.dir, item.command.find(arg => arg.endsWith('.mjs')))))
      }
      break
    }
    case 'opencode': {
      const entries = p.json('package.json').exports
      assert.equal(entries['.'], './vendor/events/owner-server.mjs')
      assert.equal(entries['./tui'], './vendor/events/owner-terminal.mjs')
      assert.match(p.read(entries['.']), /\.\.\/\.\.\/own\.mjs/)
      assert.match(p.read(entries['.']), /withEvents\b/)
      assert.match(p.read(entries['./tui']), /withEventsTerminal/)
      assert.ok(p.read(entries['./tui']).includes(manifest.name))
      break
    }
    case 'hermes':
      assert.equal(p.json('mcp/plugin.json').extensions['org.agentpolyfill.events'].folder, 'mcp/lib/events')
      assert.match(p.read('runtime/plugin.yaml'), /name: ["']?acme-deploys/)
      assert.match(p.read('runtime/__init__.py'), /def register\(ctx\):[\s\S]*module.register_bundle\(ctx\)/)
      break
    case 'antigravity': {
      assert.deepEqual(p.json('mcp_config.json').mcpServers.ev.args, ['${PLUGIN_ROOT}/lib/events/server.mjs', '--agentpolyfill-events-bundle'])
      const group = p.json('hooks.json')[ownerKey]
      assert.deepEqual(Object.keys(group).sort(), ['PreInvocation', 'PreToolUse', 'SessionStart', 'Stop'])
      assert.match(group.SessionStart[0].command, /'node' '\.\/lib\/events\/server\.mjs'/)
      assert.equal(p.json('sidecars/events-wake/sidecar.json').args[0], '../../lib/events/server.mjs')
      break
    }
    case 'copilot':
      assert.equal(p.json('plugin.json').extensions, 'extensions/')
      assert.deepEqual(p.json('extensions/' + ownerKey + '/events.json'), { folder: 'lib/events' })
      for (const [file, lines] of Object.entries(data.entry.lines)) {
        assert.equal(p.read(file.replaceAll('{owner}', manifest.name)), lines.join('\n').replaceAll('{owner}', manifest.name) + '\n')
      }
  }
}

for (const host of Object.keys(ownerFiles)) {
  const adapter = join(REPO, 'polyfills/events', host)
  const data = json(join(adapter, 'bundle-manifest.json'))
  test(host + ' applies the published bundle entry, refreshes its files and preserves settings', () => {
    assert.ok(data.entry, 'the published manifest needs an entry')
    const p = plugin(ownerFiles[host])
    const args = ['--from', EXAMPLES, '--host', host, 'events']
    assert.match(ok(p.run(...args, '--ask')), host === 'muse' ? /events bundled.*People see a notice once and type a line to turn it on\./ : /events bundled.*asked once/)
    if (host === 'muse') assert.match(ok(p.run('--from', EXAMPLES, '--host', host, '--list')), /It shows a notice once and waits to be turned on\./)
    checkRegistration(p, host, data)
    for (const { from, to } of data.files) assert.ok(readFileSync(join(p.dir, data.folder, to)).equals(readFileSync(join(adapter, from))), to)
    again(p, ...args)
    const f = bundleSource()
    const files = standIns(data.files.filter(item => item.to !== 'LICENSE'), 'revised')
    for (const { from } of files) write(join(f.adapter(host), from), 'revised')
    write(f.description(host), { ...data, files, version: '9.0.0' })
    const settings = join(p.dir, data.folder, 'bundle.json')
    write(settings, { publisher: 7, ask: true })
    const refresh = ['--from', f.source, '--host', host, 'events']
    assert.match(ok(p.run(...refresh, '--no-ask', '--no-combine')), /9\.0\.0.*not asked/)
    assert.deepEqual(json(settings), { publisher: 7, ask: false, combine: false })
    assert.equal(existsSync(join(p.dir, data.folder, 'LICENSE')), false)
    assert.equal(p.read(join(data.folder, files[0].to)), 'revised')
    checkRegistration(p, host, data)
    again(p, ...refresh)
  })

  test(host + ' removes its earlier install offer when the copy is bundled', () => {
    const files = { ...ownerFiles[host] }
    if (host === 'hermes') Object.assign(files, { 'runtime/plugin.yaml': yaml, 'runtime/__init__.py': init })
    const p = plugin(files)
    const args = ['--from', EXAMPLES, '--host', host, 'events']
    assert.match(ok(p.run(...args, '--offer')), /offered/)
    const out = ok(p.run(...args))
    assert.match(out, /events bundled/)
    const offer = { copilot: 'extensions/offer-polyfill/polyfills.json', muse: 'hooks/polyfills.json', antigravity: 'polyfills.json', codex: 'polyfills.json' }[host]
    if (offer && existsSync(join(p.dir, offer))) assert.ok(!p.json(offer).some(x => /events|event-monitor/.test(x)))
    if (host === 'claude-code') assert.ok(!p.json(claude).optionalDependencies?.includes('mcp-events@agent-polyfill'))
    if (['pi', 'opencode'].includes(host)) assert.ok(!p.json('package.json').agentPolyfill?.some(x => /events/.test(x)))
    if (host === 'hermes') {
      assert.doesNotMatch(p.read('runtime/plugin.yaml'), /mcp-events/)
      assert.match(out, /Left for you:[\s\S]*def _register_bundled_events\(\):[\s\S]*module.register_bundle\(ctx\)/)
      assert.equal(p.read('runtime/__init__.py'), init)
    } else checkRegistration(p, host, data)
    again(p, ...args)
    assert.match(ok(p.run(...args, '--offer')), /offered/)
    again(p, ...args, '--offer')
  })
}

test('a later manifest can register another extension using a known entry kind', () => {
  const f = bundleSource()
  const p = plugin(ownerFiles.pi)
  const args = ['--from', f.source, '--host', 'pi', 'skills']
  assert.match(ok(p.run(...args)), /offered/)
  const dir = join(f.root, 'polyfills/skills/pi')
  write(join(dir, 'copy.js'), 'export default () => {}')
  write(join(dir, 'bundle-manifest.json'), { host: 'pi', extension: 'skills', folder: 'lib/skills', version: '1',
    files: [{ from: 'copy.js', to: 'copy.js' }], entry: { json: [{ file: 'package.json', path: ['pi', 'extensions'], append: './{folder}/copy.js' }] } })
  assert.match(ok(p.run(...args)), /skills bundled/)
  assert.ok(p.json('package.json').pi.extensions.includes('./lib/skills/copy.js'))
  assert.ok(!p.json('package.json').agentPolyfill?.includes('skills'))
  again(p, ...args)
})

test('unrecognized entries and unsafe entry destinations abort the plan', () => {
  const f = bundleSource()
  const p = both()
  const file = f.description('codex')
  const base = json(file)
  for (const [entry, message] of [
    [{ unknownKind: {} }, /unknown|unsupported/i],
    [{ json: { 'ok.json': { valid: true } }, mystery: {} }, /unknown|unsupported/i],
    [{ json: { '../outside.json': { bad: true } } }, /path|outside/i],
    [{ json: [{ file: 'ok.json', path: ['__proto__', 'items'], append: 'bad' }] }, /key|path/i],
    [{ json: [{ file: 'ok.json', path: ['valid'], replace: 'bad' }] }, /entry|operation|append/i],
    [{ lines: { '../outside.mjs': ['bad'] } }, /path|outside/i],
  ]) {
    write(file, { ...base, entry })
    fails(p, ['--from', f.source, 'events'], message)
  }
})

test('an entry file cannot follow a link outside the plugin', () => {
  const f = bundleSource()
  const p = both()
  const sentinel = join(f.root, 'foreign.json')
  write(sentinel, {})
  symlinkSync(sentinel, join(p.dir, 'linked.json'))
  const file = f.description('codex')
  write(file, { ...json(file), entry: { json: { 'linked.json': { added: true } } } })
  fails(p, ['--from', f.source, 'events'], /outside|link/i)
  assert.deepEqual(json(sentinel), {})
})

const checks = { opencode: 'opencode', 'claude-code': 'claude', codex: 'codex', copilot: 'copilot', muse: 'muse', antigravity: 'agy', hermes: 'hermes', pi: 'pi' }
for (const [host, command] of Object.entries(checks)) {
  test(host + ' reads the plugin built from the published manifest', { skip: !onPath(command) }, async () => {
    const p = plugin(ownerFiles[host])
    ok(p.run('--host', host, '--from', EXAMPLES, 'events'))
    switch (host) {
      case 'claude-code':
        assert.match(ok(hostRun(command, ['plugin', 'validate', p.dir], p.dir)), /bundled\.ts hooks:/)
        break
      case 'antigravity':
        ok(hostRun(command, ['plugin', 'validate', '--strict', p.dir], p.dir))
        break
      case 'muse':
        ok(hostRun(command, ['plugins', 'validate', p.dir], p.dir))
        break
      case 'hermes':
        for (const folder of ['runtime', 'mcp']) {
          const ran = hostRun(hermesRuntime, ['plugins', 'validate', join(p.dir, folder), '--json'], p.dir)
          assert.equal(JSON.parse(ok(ran)).ok, true, ran.stdout)
        }
        break
      case 'copilot': {
        const out = JSON.parse(ok(hostRun(process.execPath, [copilotRuntime, '--plugin-dir', p.dir, 'plugin', 'list', '--json'], p.dir)))
        assert.ok((out.plugins || out).some(x => x.name === manifest.name))
        break
      }
      case 'opencode': {
        const { World } = await import('../../../tools/opencode/harness.ts')
        const world = new World({ plugins: [p.dir], env: {
          OPENCODE_DB: ':memory:', OPENCODE_DISABLE_FFF: '1', OPENCODE_DISABLE_FILEWATCHER: '1',
          BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0', BUN_CONFIG_NO_INSTALL: '1', npm_config_offline: 'true',
        } })
        write(join(p.dir, 'own.mjs'), 'export default { id: ' + JSON.stringify(manifest.name) + ', setup() {} }')
        try {
          await world.start()
          const session = await world.createSession()
          const since = Date.now() - 1
          await world.prompt(session, 'hello')
          await world.idle(session, since)
          const tools = world.llmRequests().at(-1)?.tools || []
          assert.ok(tools.some(tool => tool.function?.name.endsWith('_list_event_types')), world.log())
        } finally { await world.stop() }
        break
      }
      case 'pi': {
        const report = join(p.dir, 'tools.json')
        const probe = join(p.dir, 'inspect.js')
        write(probe, `import { writeFileSync } from 'node:fs'
export default pi => pi.registerCommand('bundle-tools', { handler() {
  writeFileSync(${JSON.stringify(report)}, JSON.stringify(pi.getAllTools().map(t => t.name)))
} })`)
        await hostReply(command, ['--offline', '--mode', 'rpc', '--no-session', '-e', p.dir, '-e', probe], p.dir,
          [{ type: 'prompt', message: '/bundle-tools', id: 'tools' }])
        assert.ok(json(report).some(name => name.startsWith('events_') && name.endsWith('_list_event_types')))
        break
      }
      case 'codex': {
        const file = join(p.dir, '.agents/plugins/marketplace.json')
        write(file, { name: 'acme', plugins: [{ name: manifest.name, source: { source: 'local', path: './' } }] })
        const reply = await hostReply(command, ['app-server'], p.dir, [
          { id: 1, method: 'initialize', params: { clientInfo: { name: 'plugin-test', version: '1' }, capabilities: { experimentalApi: true } } },
          { method: 'initialized' },
          { id: 2, method: 'plugin/read', params: { pluginName: manifest.name, marketplacePath: file } },
        ])
        assert.deepEqual(reply.result.plugin.mcpServers.sort(), [ownerKey, 'clock'])
      }
    }
  })
}

test('OpenCode combines a bundled terminal with an install offer for another form', () => {
  const p = plugin(ownerFiles.opencode)
  const base = ['--from', EXAMPLES, '--host', 'opencode']
  ok(p.run(...base, 'events'))
  // Skills has a copy of its own on OpenCode, so the offer is asked for by name.
  const args = [...base, '--offer', 'skills']
  assert.doesNotMatch(ok(p.run(...args)), /Left for you/)
  const pkg = p.json('package.json')
  assert.deepEqual(pkg.agentPolyfill, ['mcp-skills'])
  assert.match(p.read(pkg.exports['./tui']), /offer-polyfill\.mjs/)
  again(p, ...args)
})

test('removing an offer the bundled OpenCode terminal wraps takes its module out from under the wrapper', () => {
  const p = plugin(ownerFiles.opencode)
  const base = ['--from', EXAMPLES, '--host', 'opencode']
  const start = contents(p.root)
  ok(p.run(...base, 'events'))
  const bundled = contents(p.root)
  ok(p.run(...base, '--offer', 'skills'))
  assert.match(ok(p.run(...base, '--remove', 'skills')), /offer-polyfill\.mjs: removed the unused offer module/)
  assert.deepEqual(contents(p.root), bundled)
  again(p, ...base)
  ok(p.run(...base, '--remove', 'all'))
  assert.deepEqual(contents(p.root), start)
})

test('a Pi bundle ships with an npm files list and retains conventional resources', () => {
  const p = plugin({ 'package.json': { ...manifest, files: ['extensions'], pi: {} }, 'extensions/own.js': 'export default () => {}' })
  const args = ['--from', EXAMPLES, '--host', 'pi', 'events']
  ok(p.run(...args))
  assert.deepEqual(p.json('package.json').pi.extensions, ['./extensions', './vendor/events/bundled.js'])
  assert.deepEqual(p.json('package.json').files, ['extensions', 'vendor/events'])
  again(p, ...args)
})

const runtimeYaml = 'runtime/plugin.yaml'
const hermesEntryLines = 'name: "acme-deploys"\nrequires_hermes: ">=0.23.6"\n'
const hermesDefaults = 'version: "1.0.0"\ndescription: "acme-deploys plugin"\n'
const hermesSetup = ['--from', EXAMPLES, '--host', 'hermes']

test('Hermes writes quoted portable metadata once and keeps it when the portable version changes', () => {
  const portable = { ...manifest, version: '1.2.3', description: 'Orchard: "deploys"\nNext line' }
  const p = plugin({ ...ownerFiles.hermes, 'mcp/plugin.json': portable })
  const args = [...hermesSetup, 'events']
  const out = ok(p.run(...args))
  assert.doesNotMatch(out, /Left for you|once the step below is done/)
  assert.equal(p.read(runtimeYaml), hermesEntryLines + 'version: "1.2.3"\ndescription: ' + JSON.stringify(portable.description) + '\n')
  again(p, ...args)
  write(join(p.dir, 'mcp/plugin.json'), { ...p.json('mcp/plugin.json'), version: '2.0.0' })
  again(p, ...args)
  const f = smallBundle('hermes')
  const next = json(f.description('hermes'))
  next.entry[runtimeYaml].createLines[1] = 'requires_hermes: ">=0.24.0"'
  write(f.description('hermes'), next)
  const original = p.read(runtimeYaml)
  ok(p.run('--from', f.source, 'events'))
  assert.equal(p.read(runtimeYaml), original.replace('>=0.23.6', '>=0.24.0'))
  ok(p.run(...hermesSetup, '--remove', 'events'))
  assert.equal(existsSync(join(p.dir, runtimeYaml)), false)
  assert.deepEqual(p.json('mcp/plugin.json'), { ...portable, version: '2.0.0' })
})

test('Hermes upgrades an untouched shared runtime manifest and records its new contents for removal', () => {
  const p = plugin(ownerFiles.hermes)
  const before = contents(p.dir)
  ok(p.run(...hermesSetup, 'events', 'skills'))
  // The two copies share the recorded hash of the manifest that has only the entry's lines.
  write(join(p.dir, runtimeYaml), hermesEntryLines)
  const stateFile = '.add-polyfill-hermes.json'
  const state = p.json(stateFile)
  for (const { edits } of Object.values(state.bundles)) edits.find(edit => edit.file === runtimeYaml).hash = sha256(hermesEntryLines)
  write(join(p.dir, stateFile), state)

  const out = ok(p.run(...hermesSetup, 'events'))
  assert.match(out, /runtime\/plugin\.yaml: wrote bundle entry/)
  assert.doesNotMatch(out, /Left for you|once the step below is done/)
  assert.equal(p.read(runtimeYaml), hermesEntryLines + hermesDefaults)
  again(p, ...hermesSetup, 'events', 'skills')
  ok(p.run(...hermesSetup, '--remove', 'events'))
  assert.equal(p.read(runtimeYaml), hermesEntryLines + hermesDefaults)
  ok(p.run(...hermesSetup, '--remove', 'skills'))
  assert.deepEqual(contents(p.dir), before)
})

test('Hermes leaves edited runtime metadata in place and names only the missing fields', () => {
  const p = plugin(ownerFiles.hermes)
  const args = [...hermesSetup, 'events']
  ok(p.run(...args))
  for (const [text, step] of [
    [hermesEntryLines, 'version and description in runtime/plugin.yaml, for example:\n\n' + hermesDefaults.trimEnd()],
    [hermesEntryLines + 'description: Orchard\n', 'version in runtime/plugin.yaml, for example:\n\nversion: "1.0.0"'],
    [hermesEntryLines + 'version: "2.0"\n', 'description in runtime/plugin.yaml, for example:\n\ndescription: "acme-deploys plugin"'],
    [hermesEntryLines + '"version": "2.0"\ndescription : Orchard\n', undefined],
  ]) {
    write(join(p.dir, runtimeYaml), text)
    const out = ok(p.run(...args))
    assert.equal(p.read(runtimeYaml), text)
    if (step) {
      assert.ok(out.includes('Left for you: Supply your plugin ' + step + '\n\nCheck it with:'), out)
      assert.match(out, /once the step below is done/)
    } else assert.doesNotMatch(out, /Left for you|once the step below is done/)
  }
  const edited = p.read(runtimeYaml).replace('Orchard', 'Orchard uses mcp/lib/events')
  write(join(p.dir, runtimeYaml), edited)
  ok(p.run(...hermesSetup, 'skills'))
  ok(p.run(...hermesSetup, '--remove', 'events'))
  assert.match(ok(p.run(...hermesSetup, '--remove', 'all')), /runtime\/plugin\.yaml stays/)
  assert.equal(p.read(runtimeYaml), edited)
})

test('all six Hermes copies share one runtime manifest when added together or separately', () => {
  const families = ['events', 'skills', 'tasks', 'files', 'server-cards', 'ard']
  for (const groups of [[families], families.map(family => [family])]) {
    const p = plugin(ownerFiles.hermes)
    const before = contents(p.dir)
    for (const group of groups) {
      const out = ok(p.run(...hermesSetup, ...group))
      assert.doesNotMatch(out, /Supply your plugin (version|description)/)
      assert.equal(p.read(runtimeYaml), hermesEntryLines + hermesDefaults)
    }
    again(p, ...hermesSetup, ...families)
    ok(p.run(...hermesSetup, '--remove', 'all'))
    assert.deepEqual(contents(p.dir), before)
  }
})

test('a single native Hermes plugin gets the remaining collection steps', () => {
  const p = plugin({ 'plugin.yaml': yaml, '__init__.py': init })
  ok(p.run('--offer', 'events'))
  const out = ok(p.run('--from', EXAMPLES, 'events'))
  assert.match(out, /Left for you: Hermes loads a plugin that carries a copy from two folders: runtime\/ for your Hermes plugin, and mcp\/ for your MCP servers and the copy\. To finish the move:\n  1\. Move your Python code into runtime\/\. Setup wrote a runtime\/__init__\.py whose register\(ctx\) holds the lines that load the copy\. Put the rest of your own __init__\.py into that file: its imports and other top-level code above def register\(ctx\), and the body of your register\(ctx\) below those lines\. Move your other Python files beside it\./)
  assert.match(out, /Hermes Agent: events bundled, version [\d.]+, mcp\/lib\/events\. People are not asked\. It starts working once the step below is done\.\n  Each person grants allow_gateway_injection to your plugin once, and the copy offers no Events tools before that\. \/<your-plugin>-events gives them the command\./)
  assert.match(out, /Its requires_hermes line is the oldest Hermes that loads a copy, so keep it unless your plugin needs a newer one\./)
  assert.match(out, /  2\. Copy the fields of your plugin\.yaml, except name, into runtime\/plugin\.yaml, below the lines that are there\./)
  assert.match(out, /  3\. List your MCP servers in mcp\/mcp\.json and keep their files inside mcp\/, where Hermes starts them\. For example:\n\n    \{\n      "\$schema": "https:\/\/agent-plugins\.org\/schemas\/1\.0\.0\/mcp\.schema\.json",\n      "mcpServers": \{\n        "deploys": \{ "type": "stdio", "command": "node", "args": \["server\.mjs"\] \}\n      \}\n    \}\nThen run the same command again\. It checks the move and records the files as you left them\./)
  // The printed example is a list Hermes reads.
  const example = JSON.parse(out.slice(out.indexOf('    {\n      "$schema"'), out.indexOf('\nThen run the same command again')))
  assert.deepEqual(example, hermesMcp({ deploys: { command: 'node', args: ['server.mjs'] } }))
  // The version and description come along with the fields the author moves.
  assert.doesNotMatch(out, /Supply your plugin version/)
  assert.doesNotMatch(p.read('runtime/plugin.yaml'), /^(version|description):/m)
  assert.match(out, /Check it with: hermes plugins validate runtime, and hermes plugins validate mcp\n\nTo try it/)
  assert.doesNotMatch(p.read('plugin.yaml'), /mcp-events/)
  assert.equal(p.read('__init__.py'), init)
})

test('Hermes removal keeps the manifest the author\'s server list relies on, and names the folder that is left to check', () => {
  const native = { 'plugin.yaml': yaml, '__init__.py': init }
  const from = ['--from', EXAMPLES, '--host', 'hermes']
  // Nothing of the author's in mcp/: the plugin is as it was.
  const p = plugin(native)
  const before = contents(p.root)
  ok(p.run(...from, 'events'))
  const gone = ok(p.run(...from, '--remove', 'all'))
  assert.match(gone, /Check it with: hermes plugins validate \.\n?$/)
  assert.deepEqual(contents(p.root), before)
  // A server list the author added since still needs the manifest beside it.
  const q = plugin(native)
  ok(q.run(...from, 'events'))
  write(join(q.dir, 'mcp/mcp.json'), hermesMcp({ clock: stdio }))
  const out = ok(q.run(...from, '--remove', 'all'))
  assert.match(out, /events removed\. The copy in mcp\/lib\/events and its registration are gone\.\n  mcp\/plugin\.json keeps its name, because Hermes reads mcp\/mcp\.json through it\./)
  assert.deepEqual(q.json('mcp/plugin.json'), { $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json', name: manifest.name })
  assert.equal(existsSync(join(q.dir, 'mcp/lib')), false)
  assert.equal(existsSync(join(q.dir, '.add-polyfill-hermes.json')), false)
})

test('a Hermes plugin whose only manifest is in mcp/ is checked there after removal', () => {
  const p = plugin(ownerFiles.hermes)
  const from = ['--from', EXAMPLES, '--host', 'hermes']
  assert.match(ok(p.run(...from, 'server-cards')), /Check it with: hermes plugins validate runtime, and hermes plugins validate mcp\n\nTo try it/)
  const gone = ok(p.run(...from, '--remove', 'all'))
  assert.equal(existsSync(join(p.dir, 'runtime/plugin.yaml')), false)
  assert.match(gone, /Check it with: hermes plugins validate mcp\n?$/)
})

test('a changed Muse server registration replaces the managed id and preserves other ids', () => {
  const data = json(join(REPO, 'polyfills/events/muse/bundle-manifest.json'))
  const p = plugin({ [muse]: { ...manifest, capabilities: { mcpServers: [{ id: 'feed' }] } } })
  const f = bundleSource()
  const args = ['--from', f.source, '--host', 'muse', 'events']
  data.files = standIns(data.files, 'module')
  for (const { from } of data.files) write(join(f.adapter('muse'), from), 'module')
  write(f.description('muse'), data)
  ok(p.run(...args))
  data.entry.json[0].append[0].command.push('--revision=2')
  write(f.description('muse'), data)
  ok(p.run(...args))
  const servers = p.json(muse).capabilities.mcpServers
  assert.deepEqual(servers.map(s => s.id), ['feed', 'events-copy'])
  assert.equal(servers[1].command.at(-1), '--revision=2')
  again(p, ...args)
})

test('OpenCode restores a string export when a bundle becomes an offer', () => {
  const p = plugin({ 'package.json': { ...manifest, exports: './own.mjs' }, 'own.mjs': 'export default {}' })
  const args = ['--from', EXAMPLES, '--host', 'opencode', 'events']
  ok(p.run(...args))
  again(p, ...args)
  ok(p.run(...args, '--offer'))
  assert.deepEqual(p.json('package.json').exports, { '.': './own.mjs', './tui': './offer-polyfill.mjs' })
})

test('a bundle can register a form outside the install offer catalog', () => {
  const f = bundleSource()
  const dir = join(f.root, 'polyfills/extra/pi')
  write(join(dir, 'copy.js'), 'export default () => {}')
  write(join(dir, 'bundle-manifest.json'), { host: 'pi', extension: 'extra', folder: 'lib/extra', version: '1',
    files: [{ from: 'copy.js', to: 'copy.js' }], entry: { json: [{ file: 'package.json', path: ['pi', 'extensions'], append: './{folder}/copy.js' }] } })
  const p = plugin(ownerFiles.pi)
  const args = ['--from', f.source, '--host', 'pi', 'extra']
  assert.match(ok(p.run(...args)), /extra bundled/)
  again(p, ...args)
})

test('two hosts sharing a bundle folder keep separate copies and registrations', () => {
  const p = plugin({ ...ownerFiles['claude-code'], ...ownerFiles.pi, ...ownerFiles.codex, ...ownerFiles.muse })
  const args = ['--from', EXAMPLES, 'events']
  ok(p.run(...args))
  const extension = p.json('package.json').pi.extensions.at(-1)
  assert.ok(p.read(extension).length)
  assert.notEqual(dirname(extension), './vendor/events')
  const server = p.json(muse).capabilities.mcpServers[0].command[1]
  assert.notEqual(dirname(server), 'lib/events')
  assert.ok(existsSync(join(p.dir, server)))
  again(p, ...args)
})

test('bundling Antigravity keeps a Codex install offer that shares its list', () => {
  const p = plugin({ ...ownerFiles.codex, ...ownerFiles.antigravity })
  ok(p.run('--offer', '--host', 'antigravity,codex', 'events', 'skills'))
  const args = ['--from', EXAMPLES, '--host', 'antigravity', 'events']
  ok(p.run(...args))
  const wrapper = p.json('.mcp.json').mcpServers.clock.args[0]
  assert.ok(p.read(wrapper).includes("json(join(root, 'polyfills.json'))"))
  assert.deepEqual(p.json('polyfills.json'), ['mcp-events', 'mcp-skills'])
  assert.deepEqual(p.json('polyfills.antigravity.json'), ['mcp-skills'])
  assert.ok(p.read(assets.antigravity).includes("json(join(root, 'polyfills.antigravity.json'))"))
  again(p, ...args)
})

test('Hermes removes the last block list offer and can offer it again', () => {
  const p = plugin({ ...ownerFiles.hermes, 'runtime/plugin.yaml': yaml + 'requires_plugins:\n  - mcp-events\n',
    'runtime/__init__.py': init, 'runtime/_offer_polyfill.py': read(join(EXAMPLES, 'hermes', assets.hermes)) })
  const args = ['--host', 'hermes', '--from', EXAMPLES, 'events']
  ok(p.run(...args))
  assert.match(p.read('runtime/plugin.yaml'), /requires_plugins: \[\]/)
  ok(p.run(...args, '--offer'))
  assert.match(p.read('runtime/plugin.yaml'), /requires_plugins: \[mcp-events\]/)
})

function smallBundle(host, entry) {
  const f = bundleSource()
  const published = json(join(REPO, 'polyfills/events', host, 'bundle-manifest.json'))
  write(f.description(host), { ...published, files: [{ from: 'payload', to: 'payload' }], entry: entry ?? published.entry })
  write(join(f.adapter(host), 'payload'), 'payload\n')
  return f
}

test('Pi keeps conventional resources after the author adds a theme', () => {
  const p = plugin({ 'package.json': { ...manifest, pi: {} } })
  for (const key of ['extensions', 'skills', 'prompts']) mkdirSync(join(p.dir, key))
  const args = ['--from', smallBundle('pi').source, 'events']
  ok(p.run(...args))
  const pkg = p.json('package.json')
  pkg.pi.themes = ['./night.json']
  write(join(p.dir, 'package.json'), pkg)
  ok(p.run(...args))
  assert.deepEqual(p.json('package.json'), pkg)
  again(p, ...args)
})

test('Hermes keeps its runtime requirements beside an install offer', () => {
  const from = ['--from', smallBundle('hermes').source]
  for (const removals of [['events', 'tasks'], ['tasks', 'events'], ['all']]) {
    const p = plugin(ownerFiles.hermes)
    const before = contents(p.dir)
    ok(p.run(...from, 'events', 'tasks'))
    assert.ok(p.read(runtimeYaml).startsWith(hermesEntryLines + hermesDefaults))
    assert.match(p.read(runtimeYaml), /^requires_plugins: \[mcp-tasks\]$/m)
    again(p, ...from, 'events', 'tasks')
    for (const form of removals) ok(p.run(...from, '--remove', form))
    assert.deepEqual(contents(p.dir), before)
  }
})

test('an unknown operation in a JSON file aborts setup', () => {
  const p = plugin(ownerFiles.copilot)
  const f = smallBundle('copilot', { 'plugin.json': { jsonRemove: [{ path: ['name'] }] } })
  fails(p, ['--from', f.source, '--host', 'copilot', 'events'], /unknown.*jsonRemove/i)
})

test('a missing source manifest keeps an installed bundle with remote servers', () => {
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ net: remote }) })
  const f = bundleSource()
  ok(p.run('--from', f.source, 'events'))
  const before = snapshot(p.dir)
  assert.match(ok(p.run('events')), /keep|kept|retain/i)
  assert.deepEqual(snapshot(p.dir), before)
})

for (const [host, file] of [['copilot', 'extensions/' + ownerKey + '/extension.mjs'], ['opencode', 'vendor/events/owner-server.mjs']]) {
  test(host + ' accepts a generated module with CRLF endings', () => {
    const p = plugin(ownerFiles[host])
    const args = ['--host', host, '--from', smallBundle(host).source, 'events']
    ok(p.run(...args))
    write(join(p.dir, file), p.read(file).replaceAll('\n', '\r\n'))
    again(p, ...args)
  })
}

test('a retired text payload with CRLF endings is removed', () => {
  const p = plugin(ownerFiles.codex)
  const f = bundleSource()
  const args = ['--from', f.source, 'events']
  ok(p.run(...args))
  write(join(p.dir, 'lib/events/LICENSE'), 'codex license\r\n')
  const next = json(f.description('codex'))
  next.files.pop()
  write(f.description('codex'), next)
  ok(p.run(...args))
  assert.equal(existsSync(join(p.dir, 'lib/events/LICENSE')), false)
})

for (const name of ['@acme/deploys', 'acme"deploys\\ops']) {
  test('Hermes accepts the YAML owner ' + JSON.stringify(name), () => {
    const p = plugin({ 'mcp/plugin.json': { name } })
    const args = ['--from', smallBundle('hermes').source, 'events', 'tasks']
    ok(p.run(...args))
    assert.equal(JSON.parse(p.read('runtime/plugin.yaml').split('\n')[0].slice(6)), name)
    again(p, ...args)
  })
}

test('a payload renamed only in case keeps its contents and ownership', () => {
  const p = plugin(ownerFiles.codex)
  const f = bundleSource()
  const spec = json(f.description('codex'))
  spec.files[1].to = 'License'
  write(f.description('codex'), spec)
  const args = ['--from', f.source, 'events']
  ok(p.run(...args))
  spec.files[1].to = 'LICENSE'
  write(f.description('codex'), spec)
  ok(p.run(...args))
  assert.equal(p.read('lib/events/LICENSE'), 'codex license\n')
  assert.ok(readdirSync(join(p.dir, 'lib/events')).includes('LICENSE'))
  assert.ok(p.json('lib/events/.add-polyfill-files.json').files.LICENSE)
  again(p, ...args)
})

test('a refresh reports the locally changed payload it replaces', () => {
  const p = plugin(ownerFiles.codex)
  const args = ['--from', bundleSource().source, 'events']
  ok(p.run(...args))
  write(join(p.dir, 'lib/events/helper.js'), 'local change\n')
  assert.match(ok(p.run(...args)), /helper\.js: .*local/i)
  assert.equal(p.read('lib/events/helper.js'), 'process.exitCode = 0\n')
})

test('a copy is marked as generated, and the mark leaves with it', () => {
  const p = plugin(ownerFiles.codex)
  const start = p.read('.mcp.json')
  const args = ['--from', bundleSource().source, 'events']
  const mark = join(p.dir, 'lib/events/.gitattributes')
  assert.match(ok(p.run(...args)), /\.gitattributes: marks the copy as generated/)
  assert.ok(!existsSync(join(p.dir, '.gitattributes')))
  spawnSync('git', ['init', '-q'], { cwd: p.dir })
  const attribute = file => spawnSync('git', ['check-attr', 'linguist-generated', file], { cwd: p.dir, encoding: 'utf8' }).stdout.trim().split(': ').at(-1)
  assert.equal(attribute('lib/events/helper.js'), 'set')
  assert.equal(attribute('lib/events/bundle.json'), 'unset')
  assert.equal(attribute('.mcp.json'), 'unspecified')
  again(p, ...args)
  // A copy from before the mark gets one on its next update.
  const receipt = p.json('lib/events/.add-polyfill-files.json')
  delete receipt.files['.gitattributes']
  write(join(p.dir, 'lib/events/.add-polyfill-files.json'), receipt)
  rmSync(mark)
  assert.match(ok(p.run(...args)), /marks the copy as generated/)
  rmSync(join(p.dir, '.git'), { recursive: true })
  mkdirSync(join(p.root, '.git'))
  ok(p.run('--from', REPO, '--remove', 'events'))
  assert.deepEqual(JSON.parse(p.read('.mcp.json')), JSON.parse(start))
  assert.ok(!existsSync(join(p.dir, 'lib')))
  assert.ok(!existsSync(join(p.dir, '.codex-plugin/.add-polyfill.json')))
})

test("an author's own .gitattributes in the copy's folder is kept", () => {
  const p = plugin({ ...ownerFiles.codex, 'lib/events/.gitattributes': '* text=auto\n' })
  const args = ['--from', bundleSource().source, 'events']
  ok(p.run(...args))
  assert.equal(p.read('lib/events/.gitattributes'), '* text=auto\n')
  ok(p.run('--from', REPO, '--remove', 'events'))
  assert.equal(p.read('lib/events/.gitattributes'), '* text=auto\n')
})

test('removing an edited copy says which files stay', () => {
  const p = plugin(ownerFiles.codex)
  ok(p.run('--from', bundleSource().source, 'events'))
  write(join(p.dir, 'lib/events/helper.js'), 'local change\n')
  const ran = p.run('--from', REPO, '--remove', 'events')
  const output = ok(ran) + ran.stderr
  assert.match(output, /Its registration is gone\. The files you changed are still in lib\/events/)
  assert.match(output, /left in place: helper\.js/)
  assert.doesNotMatch(output, /The copy in lib\/events and its registration are gone/)
  assert.equal(p.read('lib/events/helper.js'), 'local change\n')
  assert.deepEqual(readdirSync(join(p.dir, 'lib/events')), ['helper.js'])
})

test('a bundle keeps its list position when an author appends an item', () => {
  const p = plugin(ownerFiles.pi)
  const args = ['--from', smallBundle('pi').source, 'events']
  ok(p.run(...args))
  const pkg = p.json('package.json')
  pkg.pi.extensions.push('./another.js')
  write(join(p.dir, 'package.json'), pkg)
  again(p, ...args)
})

test('plain HTTP outside loopback is refused before downloading', () => {
  const p = plugin()
  const preload = join(scratch, 'fetch.cjs')
  write(preload, "global.fetch = () => { throw Error('unexpected network request') }")
  for (const address of ['example.test', '127.0.0.1.example.test']) {
    const ran = spawnSync(process.execPath, ['--require', preload, SCRIPT, '--from', 'http://' + address, 'events'], { cwd: p.dir, encoding: 'utf8' })
    assert.equal(ran.status, 1)
    assert.match(ran.stderr, /HTTPS|loopback/)
    assert.doesNotMatch(ran.stderr, /unexpected network request/)
  }
})

test('every source request has a finite deadline', () => {
  const f = bundleSource()
  const p = plugin(ownerFiles.codex)
  const preload = join(scratch, 'fetch.cjs')
  write(preload, `const fs = require('node:fs')
const original = AbortSignal.timeout.bind(AbortSignal)
const deadlines = new Set()
AbortSignal.timeout = ms => {
  require('node:assert/strict').ok(ms > 0 && ms <= 60000)
  const signal = original(ms)
  deadlines.add(signal)
  return signal
}
global.fetch = (url, opts) => {
  require('node:assert/strict').ok(deadlines.delete(opts.signal), 'missing request deadline')
  const file = require('node:path').join(${JSON.stringify(f.root)}, new URL(url).pathname)
  return fs.existsSync(file) ? new Response(fs.readFileSync(file)) : new Response(null, {status: 404})
}`)
  ok(spawnSync(process.execPath, ['--require', preload, SCRIPT, '--from', 'https://example.test/examples/plugin-with-polyfill', 'events', 'tasks'], { cwd: p.dir, encoding: 'utf8' }))
})

for (const transport of ['local', 'HTTP']) {
  test(transport + ' payloads must match their manifest sha256', async () => {
    const p = both()
    const f = bundleSource()
    const spec = json(f.description('codex'))
    spec.files[1].sha256 = sha256('codex license\n')
    write(f.description('codex'), spec)
    async function check(run) {
      ok(await run(p, 'events'))
      const before = snapshot(p.root)
      // The file changes and its published hash does not.
      sources.clear()
      write(join(f.adapter('codex'), 'COPYING'), 'different bytes\n')
      const ran = await run(p, 'events')
      assert.equal(ran.status, 1, ran.stdout)
      assert.match(ran.stderr, /SHA256 mismatch for polyfills\/events\/codex\/COPYING: its manifest lists [a-f0-9]{64}, and the file read has [a-f0-9]{64}\. Nothing was changed/)
      assert.deepEqual(snapshot(p.root), before)
    }
    if (transport === 'local') await check((p, ...args) => p.run('--from', f.source, ...args))
    else await withHttpSource(f, check)
  })
}

test('JSON input accepts and preserves its byte-order mark', () => {
  const p = plugin({ [claude]: '\uFEFF' + JSON.stringify(manifest, null, 4).replaceAll('\n', '\r\n') + '\r\n' })
  const f = bundleSource()
  write(f.description('claude-code'), '\uFEFF' + read(f.description('claude-code')))
  const args = ['--from', f.source, 'events', 'apps']
  ok(p.run(...args))
  assert.equal(p.read(claude), '\uFEFF' + JSON.stringify({ ...manifest, optionalDependencies: ['mcp-apps-cli@agent-polyfill'] }, null, 4).replaceAll('\n', '\r\n') + '\r\n')
  again(p, ...args)
})

test('a missing payload receipt gives recovery steps for an occupied file', () => {
  const p = plugin(ownerFiles.codex)
  const f = bundleSource()
  const args = ['--from', f.source, 'events']
  ok(p.run(...args))
  rmSync(join(p.dir, 'lib/events/.add-polyfill-files.json'))
  write(join(f.adapter('codex'), 'published/helper.js'), 'updated')
  fails(p, args, /(?:remove|move|restore).*?(?:helper\.js|\.add-polyfill-files\.json)/is)
})

test('a missing OpenCode setup record names the export to restore', () => {
  const p = plugin(ownerFiles.opencode)
  const args = ['--host', 'opencode', '--from', smallBundle('opencode').source, 'events']
  ok(p.run(...args))
  rmSync(join(p.dir, '.add-polyfill-opencode.json'))
  fails(p, args, /restore.*(?:exports|\.add-polyfill-opencode\.json)/is)
})

for (const flag of ['--ask', '--no-combine', '--no-ask']) {
  test(flag + ' reports that no selected host bundles', () => {
    fails(plugin(), [flag, 'events'], /bundle/i)
  })
}

test('a repeated --plugin stops setup', () => {
  const p = plugin()
  fails(p, ['--plugin', p.dir, '--plugin', p.dir, 'events'], /--plugin.*once|repeat.*--plugin/i)
})

test('a dual-host plugin keeps the Codex helper outside the shared server file', () => {
  const p = both()
  const args = ['--from', bundleSource().source, 'events']
  ok(p.run(...args))
  assert.deepEqual(p.json('.mcp.json'), mcp({ clock: stdio }))
  assert.deepEqual(p.json(p.json(codex).mcpServers), mcp({ clock: stdio, [ownerKey]: guideEntry }))
  again(p, ...args)
})

test('a Claude hook module leaves shared Codex command hooks readable', () => {
  const original = { hooks: { SessionStart: [{ hooks: [{ type: 'mcp_tool', server: 'clock', tool: 'start' }] }] } }
  const p = plugin({ [claude]: manifest, [codex]: manifest, 'hooks/hooks.json': original })
  const args = ['--host', 'claude-code', '--from', bundleSource().source, 'events']
  ok(p.run(...args))
  assert.deepEqual(p.json('hooks/hooks.json'), original)
  assert.deepEqual(p.json(p.json(claude).hooks).modules, ['../vendor/events/hooks/bundled.ts'])
  again(p, ...args)
})

test('Hermes adds the bundle requirements to a generated offer manifest and keeps its other offer', () => {
  const p = plugin(ownerFiles.hermes)
  ok(p.run(...hermesSetup, '--offer', 'events', 'tasks'))
  const lists = hermesLists.replace('[mcp-events]', '[mcp-tasks]') + '\n'
  const out = ok(p.run(...hermesSetup, 'events'))
  assert.doesNotMatch(out, /Supply your plugin (version|description)/)
  assert.equal(p.read(runtimeYaml), hermesEntryLines + hermesDefaults + lists)
  again(p, ...hermesSetup, 'events')
  const q = plugin(ownerFiles.hermes)
  ok(q.run(...hermesSetup, 'events'))
  ok(q.run(...hermesSetup, '--offer', 'events'))
  assert.equal(q.read(runtimeYaml), 'name: "acme-deploys"\n' + hermesLists + '\n')
  again(q, ...hermesSetup, '--offer', 'events')
})

test('OpenCode retains the position of the bundle in published files', () => {
  const p = plugin({ ...ownerFiles.opencode, 'package.json': { ...manifest, main: './own.mjs', files: ['own.mjs'] } })
  const args = ['--host', 'opencode', '--from', smallBundle('opencode').source, 'events']
  ok(p.run(...args))
  const pkg = p.json('package.json')
  pkg.files.push('other.mjs')
  write(join(p.dir, 'package.json'), pkg)
  again(p, ...args)
})

test('an installed bundle can recover a lost receipt from matching payloads', () => {
  const p = plugin(ownerFiles.codex)
  const f = bundleSource()
  const args = ['--from', f.source, 'events']
  ok(p.run(...args))
  const record = join(p.dir, 'lib/events/.add-polyfill-files.json')
  const previous = json(record)
  rmSync(record)
  ok(p.run(...args))
  assert.deepEqual(json(record), previous)
})

test('a converted checkout keeps generated payload and offer line endings', () => {
  const p = plugin(ownerFiles.copilot)
  const f = smallBundle('copilot')
  const args = ['--host', 'copilot', '--from', f.source, 'events', 'tasks']
  ok(p.run(...args))
  for (const file of ['lib/events/payload', assets.copilot]) {
    write(join(p.dir, file), p.read(file).replaceAll('\n', '\r\n'))
  }
  again(p, ...args)
})

test('an impossible explicit Codex offer keeps the working bundle', () => {
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ feed: remote }) })
  ok(p.run('--from', bundleSource().source, 'events'))
  const before = snapshot(p.root)
  assert.match(ok(p.run('--offer', 'events')), /kept.*bundle.*local stdio/i)
  assert.deepEqual(snapshot(p.root), before)
})

test('a generated JSON registration retains its byte-order mark on refresh', () => {
  const p = plugin(ownerFiles.copilot)
  const args = ['--host', 'copilot', '--from', smallBundle('copilot').source, 'events']
  ok(p.run(...args))
  const file = join(p.dir, 'extensions', ownerKey, 'events.json')
  write(file, '\uFEFF' + read(file))
  again(p, ...args)
})

/** Every file's text and every folder under a plugin, without modification times. */
function contents(dir, base = dir, out = {}) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name)
    if (entry.isDirectory()) contents(file, base, Object.assign(out, { [relative(base, file) + '/']: null }))
    else out[relative(base, file)] = read(file)
  }
  return out
}

for (const host of Object.keys(ownerFiles)) {
  const files = { ...ownerFiles[host] }
  if (host === 'hermes') Object.assign(files, { 'runtime/plugin.yaml': yaml, 'runtime/__init__.py': init })

  test(host + ' removes a bundled copy and leaves the plugin as it was', () => {
    const p = plugin(ownerFiles[host])
    const before = contents(p.root)
    const args = ['--from', EXAMPLES, '--host', host]
    ok(p.run(...args, 'events', '--ask'))
    assert.notDeepEqual(contents(p.root), before)
    const out = ok(p.run(...args, '--remove', 'events'))
    assert.match(out, /events removed/)
    assert.doesNotMatch(out, /Left for you/)
    assert.deepEqual(contents(p.root), before)
    assert.match(ok(p.run(...args, '--remove', 'events')), /events is not set up\. Nothing to remove/)
    assert.deepEqual(contents(p.root), before)
  })

  test(host + ' removes an install offer and leaves the plugin as it was', () => {
    const p = plugin(files)
    const before = contents(p.root)
    const args = ['--from', EXAMPLES, '--host', host]
    assert.match(ok(p.run(...args, '--offer', 'events', 'server-cards')), /offered/)
    assert.match(ok(p.run(...args, '--remove', 'server-cards')), /server-cards removed/)
    assert.match(ok(p.run(...args, '--list')), /events +offers once to install/)
    const out = ok(p.run(...args, '--remove', 'all'))
    assert.match(out, /events removed\. The plugin no longer offers/)
    assert.deepEqual(contents(p.root), before)
  })
}

/** JSON as a person lays it out: four spaces, short lists and one-field objects on one line, no last newline. */
function hand(value, depth = 0) {
  const pad = '    '.repeat(depth + 1)
  const plain = item => item === null || typeof item !== 'object'
  if (plain(value)) return JSON.stringify(value)
  if (Array.isArray(value)) {
    return value.every(plain) ? '[' + value.map(item => JSON.stringify(item)).join(', ') + ']'
      : '[\n' + value.map(item => pad + hand(item, depth + 1)).join(',\n') + '\n' + '    '.repeat(depth) + ']'
  }
  const entries = Object.entries(value)
  if (!entries.length) return '{}'
  if (entries.length === 1 && plain(entries[0][1])) return '{ ' + JSON.stringify(entries[0][0]) + ': ' + JSON.stringify(entries[0][1]) + ' }'
  return '{\n' + entries.map(([key, item]) => pad + JSON.stringify(key) + ': ' + hand(item, depth + 1)).join(',\n') + '\n' + '    '.repeat(depth) + '}'
}

for (const host of Object.keys(ownerFiles)) {
  test(host + ' keeps the layout of the lines it does not change and gives the files back byte for byte', () => {
    const files = Object.fromEntries(Object.entries(ownerFiles[host]).map(([file, value]) => [file, typeof value === 'string' ? value
      : hand(value.name ? { ...value, keywords: ['deploys', 'acme'], author: { name: 'Acme' } } : value)]))
    const p = plugin(files)
    const before = contents(p.root)
    const args = ['--from', EXAMPLES, '--host', host]
    ok(p.run(...args, 'events', '--ask'))
    const changed = Object.keys(files).filter(file => file.endsWith('.json') && p.read(file) !== files[file])
    if (['codex', 'pi', 'opencode', 'muse', 'copilot'].includes(host)) assert.notEqual(changed.length, 0)
    for (const file of changed) {
      const text = p.read(file)
      JSON.parse(text)
      if (!files[file].includes('"keywords"')) continue
      assert.ok(text.includes('"keywords": ["deploys", "acme"]'), text)
      assert.ok(text.includes('"author": { "name": "Acme" }'), text)
      assert.ok(text.includes('\n    "name": "acme-deploys"'), text)
    }
    again(p, ...args)
    ok(p.run(...args, '--remove', 'all'))
    assert.deepEqual(contents(p.root), before)
  })
}

test('a list kept on one line grows on that line, and a one-line file stays one line', () => {
  const p = plugin({ 'package.json': '{\n  "name": "acme-deploys",\n  "version": "1.0.0",\n  "files": ["own.js","README.md"],\n  "pi": { "extensions": [ "./own.js" ] }\n}\n',
    'own.js': 'export default () => {}' })
  const args = ['--from', EXAMPLES, '--host', 'pi']
  ok(p.run(...args, 'events'))
  const text = p.read('package.json')
  assert.match(text, /\n  "files": \["own\.js","README\.md","vendor\/events[^\n ]*\],\n/)
  assert.match(text, /\n  "pi": \{ "extensions": \[ "\.\/own\.js", "\.\/vendor\/events\/bundled\.js" \] \}\n/)
  const compact = plugin({ 'plugin.json': '{"name":"acme-deploys","version":"1.0.0"}', 'mcp_config.json': '{"mcpServers":{"clock":{"command":"node","args":["server.mjs"]}}}' })
  ok(compact.run('--from', EXAMPLES, '--host', 'antigravity', 'events'))
  assert.match(compact.read('mcp_config.json'), /^\{"mcpServers":\{"clock":\{"command":"node","args":\["server\.mjs"\]\},"ev":\{[^\n]*\}\}$/)
})

test('Codex\'s own server list is laid out like the list it was made from, and a new list follows the lists in the file', () => {
  const servers = '{\n    "mcpServers": {\n        "acme": { "command": "node", "args": ["server.mjs"], "cwd": "." }\n    }\n}\n'
  const text = hand({ ...manifest, keywords: ['deploys', 'acme'] }) + '\n'
  const p = plugin({ [claude]: text, [codex]: text, '.mcp.json': servers }, listing)
  ok(p.run('--from', EXAMPLES, 'events'))
  ok(p.run('--from', EXAMPLES, '--offer', 'server-cards@claude-code'))
  const own = p.read('.codex-plugin/mcp-servers.json')
  assert.ok(own.startsWith('{\n    "mcpServers": {\n        "acme": { "command": "node", "args": ["server.mjs"], "cwd": "." },\n        "acme-deploys-events": {\n            "command": "node",\n'), own)
  assert.match(p.read(claude), /\n    "optionalDependencies": \["mcp-server-cards@agent-polyfill"\]/)
  again(p, '--from', EXAMPLES)
})

test('Hermes keeps asking for the server list after the move, and removal says what stays', () => {
  const p = plugin({ 'plugin.yaml': yaml, '__init__.py': init })
  const from = ['--from', EXAMPLES]
  ok(p.run(...from, 'events', '--ask'))
  // The author follows steps 1 and 2 as printed.
  write(join(p.dir, 'runtime/__init__.py'), p.read('runtime/__init__.py') + '    ctx.own = True\n')
  write(join(p.dir, 'runtime/plugin.yaml'), p.read('runtime/plugin.yaml') + yaml.split('\n').filter(line => !line.startsWith('name:')).join('\n'))
  rmSync(join(p.dir, 'plugin.yaml'))
  rmSync(join(p.dir, '__init__.py'))
  const step = /It starts working once the step below is done\.[\s\S]*Left for you: List your MCP servers in mcp\/mcp\.json and keep their files inside mcp\/, where Hermes starts them\. The copy serves the servers listed there, and there are none yet\. For example:/
  const moved = ok(p.run(...from))
  assert.match(moved, step)
  assert.match(moved, /People are asked once before it starts, in hermes --tui and other local sessions that ask before approving actions\./)
  assert.doesNotMatch(moved, /To finish the move/)
  const check = p.run(...from, '--check')
  assert.equal(check.status, 0, check.stdout + check.stderr)
  assert.match(check.stdout, step)
  // A list in a shape Hermes skips leaves the copy with nothing to serve, and the step says what Hermes needs.
  const skipped = 'Left for you: Hermes does not read mcp/mcp.json as it is, so the copy has no server of yours to serve. '
  write(join(p.dir, 'mcp/mcp.json'), mcp({ clock: stdio }))
  assert.ok(ok(p.run(...from)).includes(skipped + 'Its top level must hold "$schema" and "mcpServers", and nothing else. For example:'))
  write(join(p.dir, 'mcp/mcp.json'), { $schema: 'https://example.com/mcp.json', ...mcp({ clock: stdio }) })
  assert.ok(ok(p.run(...from)).includes(skipped + `Its "$schema" must be "${HERMES_MCP}". For example:`))
  write(join(p.dir, 'mcp/mcp.json'), { $schema: HERMES_MCP, ...mcp({ clock: stdio, feed: { type: 'streamable-http', url: 'https://feed.example/mcp' } }) })
  assert.ok(ok(p.run(...from)).includes(skipped + 'Each server needs "type": "stdio" or "type": "streamable-http", and "clock" has neither. For example:'))
  write(join(p.dir, 'mcp/mcp.json'), '{')
  assert.ok(ok(p.run(...from)).includes(skipped + 'The file is not valid JSON. For example:'))
  write(join(p.dir, 'mcp/mcp.json'), hermesMcp({}))
  assert.match(ok(p.run(...from)), step)
  write(join(p.dir, 'mcp/mcp.json'), hermesMcp({ clock: stdio }))
  assert.doesNotMatch(ok(p.run(...from)), /Left for you/)
  // An offer added to the split plugin names the files where they are now.
  const offered = ok(p.run(...from, '--offer', 'tasks'))
  assert.match(offered, /Left for you: In runtime\/__init__\.py, add these two lines inside register\(ctx\):\n\n    from \._offer_polyfill import offer_polyfills\n    offer_polyfills\(ctx\)/)
  ok(p.run(...from, '--remove', 'tasks'))
  // The author's code still loads the copy, so the first removal asks for those lines.
  assert.match(ok(p.run(...from, '--remove', 'all')), /In runtime\/__init__\.py, remove these lines from register\(ctx\)/)
  write(join(p.dir, 'runtime/__init__.py'), 'def register(ctx):\n    ctx.own = True\n')
  const gone = ok(p.run(...from, '--remove', 'all'))
  assert.match(gone, /\n  runtime\/plugin\.yaml and runtime\/__init__\.py stay, because your plugin is in runtime\/ now\. To load it from the top folder again, move both files back up\. Hermes then reads the top folder alone, so servers you list in mcp\/mcp\.json are no longer loaded\.\n  Setup wrote the requires_hermes line in runtime\/plugin\.yaml for the copy\. Remove it if your plugin has no minimum Hermes version of its own\./)
  assert.equal(existsSync(join(p.dir, 'mcp/lib')), false)
  assert.match(p.read('runtime/plugin.yaml'), /^name: "acme-deploys"\n/)
})

test('OpenCode stops when the package names no server module, and wraps an index.js that Node would load', () => {
  const bare = plugin({ 'package.json': { ...manifest, pi: { extensions: ['./own.js'] } }, 'own.js': 'export default () => {}' })
  fails(bare, ['--from', EXAMPLES, 'events@opencode'], /OpenCode loads a plugin's server module from exports\["\."\] or main in package\.json, and this package\.json names neither, with no index\.js beside it\. The copy wraps that module, so name it there and run the same command again\. Nothing was changed\./)
  const p = plugin({ 'package.json': manifest, 'index.js': `export default { id: '${manifest.name}', server: async () => ({}) }\n` })
  const before = contents(p.root)
  const args = ['--from', EXAMPLES, '--host', 'opencode']
  const out = ok(p.run(...args, 'events', '--ask'))
  assert.match(out, /People are asked once before it starts, in a local terminal\./)
  assert.doesNotMatch(out, /Left for you/)
  assert.match(p.read(p.json('package.json').exports['.']), /import original from "\.\.\/\.\.\/index\.js"/)
  again(p, ...args)
  ok(p.run(...args, '--remove', 'all'))
  assert.deepEqual(contents(p.root), before)
})

test('a folder with no plugin names itself and --plugin, and Antigravity\'s own file settles which host a plugin.json is for', () => {
  const empty = plugin({ 'README.md': 'nothing here\n' })
  fails(empty, ['events'], new RegExp('No plugin was found in ' + realpathSync(empty.dir).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\. '))
  const agy = plugin({ 'plugin.json': manifest, 'mcp_config.json': mcp({ clock: stdio }) })
  const ran = agy.run('events')
  assert.equal(ran.status, 1)
  assert.match(ran.stderr, /\nFound plugin\.json and mcp_config\.json\. Use --host antigravity to set up Antigravity\.\nNothing was changed\./)
  assert.doesNotMatch(ran.stderr, /copilot/)
  assert.match(plugin({ 'plugin.json': manifest }).run('events').stderr, /\nFound plugin\.json\. Use --host copilot to set up Copilot CLI\.\nNothing was changed\./)
})

test('--from takes a checkout as well as the folder inside it, and says so for any other folder', () => {
  const f = bundleSource()
  const p = both()
  ok(p.run('--from', f.root, 'events'))
  const q = both()
  ok(q.run('--from', f.source, 'events'))
  assert.deepEqual(contents(p.dir), contents(q.dir))
  again(p, '--from', f.root)
  const empty = mkdtempSync(join(scratch, 'elsewhere-'))
  fails(both(), ['--from', empty, 'events'], /has none of the setup files\. Give it an AgentPolyfill checkout, or the examples\/plugin-with-polyfill folder inside one/)
})

test('Codex joining a Claude Code plugin moves the modules and leaves no empty hooks file', () => {
  const p = plugin({ [claude]: manifest })
  const from = ['--from', bundleSource().source]
  ok(p.run(...from, 'events'))
  assert.equal(p.read('hooks/hooks.json'), '{ "modules": ["../vendor/events/hooks/bundled.ts"] }\n')
  write(join(p.dir, codex), manifest)
  write(join(p.dir, '.mcp.json'), mcp({ clock: stdio }))
  const added = contents(p.dir)
  ok(p.run(...from, 'events@codex'))
  const out = ok(p.run(...from))
  assert.match(out, /hooks\/hooks\.json: moved its modules to hooks\/claude-polyfills\.json/)
  assert.equal(existsSync(join(p.dir, 'hooks/hooks.json')), false)
  assert.equal(p.read('hooks/claude-polyfills.json'), '{ "modules": ["../vendor/events/hooks/bundled.ts"] }\n')
  assert.equal(p.json(claude).hooks, './hooks/claude-polyfills.json')
  again(p, ...from)
  ok(p.run(...from, '--remove', 'all'))
  const left = contents(p.dir)
  for (const name of Object.keys(added)) if (/^(vendor|hooks)\/|\.add-polyfill/.test(name)) delete added[name]
  assert.deepEqual(left, added)
  // Hooks of the author's own stay in the shared file.
  const q = plugin({ [claude]: manifest, [codex]: manifest, '.mcp.json': mcp({ clock: stdio }),
    'hooks/hooks.json': { hooks: { Stop: [] }, modules: ['../vendor/events/hooks/bundled.ts'] } })
  ok(q.run(...from, 'events@claude-code'))
  assert.deepEqual(q.json('hooks/hooks.json'), { hooks: { Stop: [] } })
})

test('an offer loaded from the author\'s own hooks module is removed in two steps', () => {
  const own = 'export const register = on => {}\n'
  const p = plugin({ [claude]: { ...manifest, hooks: './lib/hooks.json' }, 'lib/hooks.json': { modules: ['./register.ts'] }, 'lib/register.ts': own })
  const before = contents(p.root)
  assert.match(ok(p.run('events', '--offer')), /Add these two lines/)
  const wired = "import { offerPolyfills } from '../hooks/offer-polyfill'\nexport const register = on => { offerPolyfills(on) }\n"
  write(join(p.dir, 'lib/register.ts'), wired)
  again(p, 'events', '--offer')
  const out = ok(p.run('--remove', 'all'))
  assert.match(out, /events removed\. The plugin no longer offers/)
  assert.match(out, /Left for you: In lib\/register\.ts, remove the import of \.\.\/hooks\/offer-polyfill and the offerPolyfills\(on\) call\. Then run the same command again, which removes hooks\/offer-polyfill\.ts\./)
  assert.equal(existsSync(join(p.dir, 'hooks/offer-polyfill.ts')), true)
  // Until the lines are gone, each run says the same and changes nothing.
  const waiting = snapshot(p.root)
  assert.match(ok(p.run('--remove', 'all')), /Left for you: In lib\/register\.ts/)
  assert.deepEqual(snapshot(p.root), waiting)
  write(join(p.dir, 'lib/register.ts'), own)
  assert.match(ok(p.run('--remove', 'all')), /hooks\/offer-polyfill\.ts: removed the unused hooks module/)
  assert.deepEqual(contents(p.root), before)
  assert.match(ok(p.run('--remove', 'all')), /Nothing is set up here/)
})

test('environment names the author adds to the Codex launcher stay through refreshes and go with the copy', () => {
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ clock: stdio }) })
  const before = contents(p.dir)
  const from = ['--from', bundleSource().source]
  ok(p.run(...from, 'events'))
  const servers = p.json('.mcp.json')
  servers.mcpServers[ownerKey].env_vars.push('DEPLOY_TOKEN')
  write(join(p.dir, '.mcp.json'), servers)
  // The next run notes the author's names in its record and leaves the entry as it is.
  const edited = p.read('.mcp.json')
  assert.doesNotMatch(ok(p.run(...from)), /\.mcp\.json:/)
  assert.equal(p.read('.mcp.json'), edited)
  again(p, ...from)
  ok(p.run(...from, 'events', '--ask'))
  assert.deepEqual(p.json('.mcp.json').mcpServers[ownerKey], { ...guideEntry, env_vars: [...guideEntry.env_vars, 'DEPLOY_TOKEN'] })
  again(p, ...from)
  ok(p.run(...from, '--remove', 'all'))
  assert.deepEqual(contents(p.dir), before)
  // Any other change to the launcher is the author's entry, and setup stops.
  ok(p.run(...from, 'events'))
  const changed = p.json('.mcp.json')
  changed.mcpServers[ownerKey].args = ['elsewhere.js']
  write(join(p.dir, '.mcp.json'), changed)
  fails(p, [...from], /is in use/)
})

test('Codex names a local server the copy cannot serve for want of a cwd', () => {
  const bare = { command: 'node', args: ['bare.mjs'] }
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ clock: stdio, bare, far: remote }) })
  const from = ['--from', bundleSource().source]
  const note = /\n\nLeft for you: bare: no "cwd" in \.mcp\.json, so Codex starts it in the session's folder and the copy does not serve it\. If the server can start in the plugin's folder, add "cwd": "\." to its entry\./
  assert.match(ok(p.run(...from, 'events')), note)
  assert.match(ok(p.run(...from)), note)
  const servers = p.json('.mcp.json')
  servers.mcpServers.bare.cwd = '.'
  write(join(p.dir, '.mcp.json'), servers)
  assert.doesNotMatch(ok(p.run(...from)), /no "cwd"/)
})

test('a host named once is remembered by later runs, --list, --check and --remove', () => {
  const from = ['--from', EXAMPLES]
  for (const [host, title, files] of [['copilot', 'Copilot CLI', { 'plugin.json': manifest }],
    ['opencode', 'OpenCode', ownerFiles.opencode], ['antigravity', 'Antigravity', ownerFiles.antigravity]]) {
    const p = plugin(files)
    const before = contents(p.root)
    // A plugin.json with nothing of Antigravity's beside it is taken for Copilot CLI's.
    fails(p, [...from, 'events'], host === 'antigravity' ? /name a host with --host/ : new RegExp('--host ' + host))
    ok(p.run(...from, '--host', host, 'events'))
    again(p, ...from)
    const list = ok(p.run(...from, '--list'))
    assert.match(list, new RegExp('^' + title + '\\n  events +bundled copy'))
    assert.doesNotMatch(list, /--host/)
    assert.equal(p.run(...from, '--check').status, 0)
    // Another polyfill goes to the remembered host without naming it again.
    assert.match(ok(p.run(...from, '--offer', 'server-cards')), new RegExp(title + ': mcp-server-cards offered'))
    assert.match(ok(p.run(...from, '--remove', 'all')), new RegExp(title + ': events removed'))
    assert.deepEqual(contents(p.root), before)
  }
})

test('a manifest another host could read is mentioned only when a polyfill is added without naming hosts', () => {
  const from = ['--from', bundleSource().source]
  const p = plugin({ [claude]: manifest, 'plugin.json': manifest })
  const hint = /Found plugin\.json\. If this is also a plugin for Copilot CLI, add --host copilot\./
  assert.match(ok(p.run(...from, 'events')), hint)
  for (const args of [[], ['--list'], ['--check'], ['events@claude-code'], ['--host', 'claude-code', 'events'], ['--remove', 'events']]) {
    assert.doesNotMatch(p.run(...from, ...args).stdout, /Found plugin\.json/, args.join(' '))
  }
  // Once the other host is set up, there is nothing left to mention.
  const q = plugin({ [claude]: manifest, 'plugin.json': manifest })
  ok(q.run(...from, '--host', 'claude-code,copilot', 'events'))
  const out = ok(q.run(...from, 'server-cards'))
  assert.match(out, /Copilot CLI: mcp-server-cards offered/)
  assert.doesNotMatch(out, /Found plugin\.json\. If this is also a plugin for Copilot/)
})

test('each polyfill is chosen for each host on its own, and --list shows the result', () => {
  const p = plugin({ [claude]: manifest, [codex]: manifest, '.mcp.json': mcp({ clock: stdio }) }, listing)
  const from = ['--from', bundleSource().source]
  const out = ok(p.run(...from, 'events@claude-code', 'tasks@codex', '--ask'))
  assert.match(out, /Claude Code: events bundled[^\n]*asked once/)
  assert.match(out, /Codex: mcp-tasks offered/)
  assert.doesNotMatch(out, /Codex: events|Claude Code[^\n]*tasks/)
  assert.equal(existsSync(join(p.dir, 'lib/events')), false)
  // A second run adds to the first.
  ok(p.run(...from, 'server-cards@claude-code,codex'))
  let list = ok(p.run('--list'))
  assert.match(list, /Claude Code\n  events +bundled copy, version 0\.9\.0, in vendor\/events\. It asks once before it starts\.\n  server-cards +offers once to install mcp-server-cards\.\n  Not set up: apps, ard\.\n  No polyfill needed for skills/)
  assert.match(list, /Codex\n  server-cards +offers once[^\n]*\n  tasks +offers once to install mcp-tasks\.\n  Not set up: events, skills, ard, files\./)
  const listed = snapshot(p.root)
  ok(p.run('--list'))
  assert.deepEqual(snapshot(p.root), listed)
  // One pair goes. The rest stays.
  assert.match(ok(p.run('--remove', 'server-cards@codex')), /Codex: server-cards removed/)
  list = ok(p.run('--list', '--host', 'codex'))
  assert.match(list, /^Codex\n  tasks +offers once/)
  assert.doesNotMatch(list, /Claude Code/)
  assert.deepEqual(p.json(claude).optionalDependencies, ['mcp-server-cards@agent-polyfill'])
  assert.deepEqual(p.json('polyfills.codex.json'), ['mcp-tasks'])
})

test('a run with no polyfill named refreshes what each host already has', () => {
  const p = plugin({ [claude]: manifest, [codex]: manifest, '.mcp.json': mcp({ clock: stdio }) }, listing)
  const f = bundleSource()
  ok(p.run('--from', f.source, 'events@claude-code', 'skills@codex'))
  again(p, '--from', f.source)
  const next = json(f.description('claude-code'))
  next.version = '0.9.1'
  write(f.description('claude-code'), next)
  write(join(f.adapter('claude-code'), 'published', hookEntry), bundledHook + '// later\n')
  const out = ok(p.run('--from', f.source))
  assert.match(out, /Claude Code: events bundled, version 0\.9\.0 → 0\.9\.1/)
  assert.match(out, /Codex: mcp-skills offered/)
  assert.doesNotMatch(out, /Codex: events/)
  assert.equal(p.read('vendor/events/hooks/bundled.ts'), bundledHook + '// later\n')
  assert.equal(existsSync(join(p.dir, 'lib/events')), false)
})

test('--check writes nothing and exits 1 only when a run would change a file', () => {
  const p = both()
  const f = bundleSource()
  const before = snapshot(p.root)
  const first = p.run('--from', f.source, '--check', 'events')
  assert.equal(first.status, 1)
  assert.match(first.stdout, /would change the files below\. Nothing was written[\s\S]*vendor\/events\/hooks\/bundled\.ts: copied/)
  assert.deepEqual(snapshot(p.root), before)
  ok(p.run('--from', f.source, 'events'))
  assert.match(ok(p.run('--from', f.source, '--check')), /^Everything matches\. A run would change no file\.\n[\s\S]*Nothing changed/)
  write(join(p.dir, 'vendor/events/hooks/bundled.ts'), 'edited by hand\n')
  const edited = p.run('--from', f.source, '--check')
  assert.equal(edited.status, 1)
  assert.match(edited.stdout, /replaced locally changed file/)
  assert.equal(p.read('vendor/events/hooks/bundled.ts'), 'edited by hand\n')
})

test('--ref reads one tag or commit, and the plugin keeps it until told otherwise', () => {
  const p = plugin()
  const preload = join(scratch, 'ref.cjs')
  const log = join(scratch, 'ref.log')
  write(preload, `const fs = require('node:fs')
global.fetch = async url => {
  fs.appendFileSync(${JSON.stringify(log)}, url + '\\n')
  return String(url).endsWith('/hooks/offer-polyfill.ts') ? new Response('// offer-polyfill.ts: stand-in\\n') : new Response(null, { status: 404 })
}`)
  const piped = (...args) => {
    writeFileSync(log, '')
    const ran = spawnSync(process.execPath, ['--require', preload, '-', ...args], { input: read(SCRIPT), cwd: p.dir, encoding: 'utf8' })
    return { out: ok(ran), urls: read(log).trim().split('\n') }
  }
  const base = ref => `https://raw.githubusercontent.com/idosal/AgentPolyfill/${ref}/`
  let ran = piped('--ref', 'v1.2.3', 'events')
  assert.ok(ran.urls.length && ran.urls.every(url => url.startsWith(base('v1.2.3'))), ran.urls.join('\n'))
  assert.match(ran.out, /The files come from AgentPolyfill at v1\.2\.3/)
  assert.equal(p.json('.claude-plugin/.add-polyfill.json').ref, 'v1.2.3')
  ran = piped()
  assert.ok(ran.urls.every(url => url.startsWith(base('v1.2.3'))), ran.urls.join('\n'))
  ran = piped('--ref', 'main')
  assert.ok(ran.urls.every(url => url.startsWith(base('main'))), ran.urls.join('\n'))
  assert.equal(p.json('.claude-plugin/.add-polyfill.json').ref, undefined)
  for (const bad of ['../main', 'a b', 'x?y']) {
    const failed = spawnSync(process.execPath, [SCRIPT, '--ref', bad, 'events'], { cwd: p.dir, encoding: 'utf8' })
    assert.equal(failed.status, 1)
    assert.match(failed.stderr, /Give --ref a tag, branch or commit/)
  }
  fails(p, ['--ref', 'v1', 'events'], /Use --ref or --from, not both/)
})

test('a copy of the script with some host folders beside it never reads the rest online', () => {
  const p = plugin({ [muse]: manifest })
  const copy = join(scratch, 'vendored')
  write(join(copy, 'add-polyfill.cjs'), read(SCRIPT))
  write(join(copy, 'claude-code', assets['claude-code']), read(join(EXAMPLES, 'claude-code', assets['claude-code'])))
  const preload = join(scratch, 'offline.cjs')
  write(preload, "global.fetch = async url => { throw Error('network read: ' + url) }")
  const before = snapshot(p.root)
  const ran = spawnSync(process.execPath, ['--require', preload, join(copy, 'add-polyfill.cjs'), '--offer', 'events'], { cwd: p.dir, encoding: 'utf8' })
  assert.equal(ran.status, 1, ran.stdout)
  assert.match(ran.stderr, /There is no [^\n]*offer-polyfill\.mjs\. This run reads its files from [^\n]*vendored\. Use --ref or --from/)
  assert.doesNotMatch(ran.stderr, /network read/)
  assert.deepEqual(snapshot(p.root), before)
})

test('a copy deleted by hand loses its record and registration on the next run', () => {
  const p = plugin({ [claude]: manifest }, listing)
  const from = ['--from', bundleSource().source]
  ok(p.run(...from, 'events', 'server-cards'))
  assert.deepEqual(claudeModules(p), ['./register-polyfills.ts'])
  rmSync(join(p.dir, 'vendor'), { recursive: true })
  const out = ok(p.run(...from, 'apps'))
  assert.match(out, /the events copy recorded in vendor\/events is gone, so its registration was removed/)
  assert.deepEqual(claudeModules(p), ['./offer-polyfill.ts'])
  assert.equal(existsSync(join(p.dir, 'hooks/register-polyfills.ts')), false)
  assert.equal(p.json('.claude-plugin/.add-polyfill.json').bundles, undefined)
  assert.match(ok(p.run('--list')), /apps +offers once[\s\S]*Not set up: events, ard/)
  again(p, ...from, 'apps')
})

test('the generated Claude Code hooks module is typed and gives each bundle the plugin options', () => {
  const p = plugin({ [claude]: manifest }, listing)
  ok(p.run('--from', bundleSource().source, 'events', 'server-cards'))
  assert.equal(p.read('hooks/register-polyfills.ts'), `import type { Register } from 'claude-code'
import { offerPolyfills } from './offer-polyfill'
import { register as events } from '../vendor/events/hooks/bundled'

export const register: Register = (on, options) => {
  offerPolyfills(on)
  events(on, options)
}
`)
})

test('a copy the plugin loads from its own hooks module stays until the author removes those lines', () => {
  const own = "import { register as events } from '../../vendor/events/hooks/bundled'\nexport const register = (on, options) => { events(on, options) }\n"
  const hooks = { modules: ['./sub/register.ts'], hooks: {} }
  const p = plugin({ [claude]: { ...manifest, hooks: './src/hooks.json' }, 'src/hooks.json': hooks, 'src/sub/register.ts': own })
  const before = contents(p.root)
  const from = ['--from', bundleSource().source]
  assert.doesNotMatch(ok(p.run(...from, 'events')), /Left for you/)
  const installed = snapshot(p.root)
  const out = ok(p.run(...from, '--remove', 'events'))
  assert.match(out, /events is still loaded from vendor\/events, so the copy stays until the step below is done/)
  assert.match(out, /Left for you: In src\/sub\/register\.ts, remove the import of \.\.\/\.\.\/vendor\/events\/hooks\/bundled and the events\(on, options\) call\.\nThen run the same command again/)
  assert.deepEqual(snapshot(p.root), installed)
  write(join(p.dir, 'src/sub/register.ts'), 'export const register = () => {}\n')
  assert.match(ok(p.run(...from, '--remove', 'events')), /events removed/)
  assert.deepEqual(contents(p.root), { ...before, 'src/sub/register.ts': 'export const register = () => {}\n' })
})

test('OpenCode gives the copy the id the server plugin exports', () => {
  const pkg = { ...manifest, name: '@acme/deploys', main: './own.mjs' }
  const from = ['--from', EXAMPLES, '--host', 'opencode']
  const wrapper = p => p.read(p.json('package.json').exports['.'])
  const read_ = plugin({ 'package.json': pkg, 'own.mjs': 'export default { id: "acme-deploys", server: async () => ({}) }\n' })
  assert.doesNotMatch(ok(read_.run(...from, 'events')), /Left for you/)
  assert.match(wrapper(read_), /withEvents\(original, "acme-deploys"\)/)
  again(read_, ...from, 'events')
  const unread = plugin({ 'package.json': pkg, 'own.mjs': 'export { default } from "./dist/server.js"\n' })
  assert.match(ok(unread.run(...from, 'events')), /could not read one id from \.\/own\.mjs, so it used the package name, "@acme\/deploys"[^\n]*--owner <id>/)
  assert.match(wrapper(unread), /withEvents\(original, "@acme\/deploys"\)/)
  assert.doesNotMatch(ok(unread.run(...from, '--owner', 'deploys', 'events')), /Left for you/)
  assert.match(wrapper(unread), /withEvents\(original, "deploys"\)/)
  again(unread, ...from, 'events')
})

test('Codex wraps a server that has a cwd, and says so when none can show the offer yet', () => {
  const bare = { command: 'node', args: ['bare.mjs'] }
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ bare, clock: stdio }) })
  assert.match(ok(p.run('events', '--offer')), /Codex: mcp-events offered/)
  assert.deepEqual(p.json('.mcp.json').mcpServers.bare, bare)
  assert.equal(p.json('.mcp.json').mcpServers.clock.args[0], './offer-polyfill.mjs')
  const none = plugin({ [codex]: manifest, '.mcp.json': mcp({ bare }) })
  const out = ok(none.run('events', '--offer'))
  assert.match(out, /Codex: mcp-events is not offered yet\. Codex shows the offer once the step below is done/)
  assert.match(out, /replace its entry in \.mcp\.json with/)
  assert.doesNotMatch(out, /mcp-events offered/)
})

// A second polyfill, shaped like the published Events bundle, beside Events on each host.
function twoFamilies(host) {
  const root = mkdtempSync(join(scratch, 'two-'))
  const secondFamily = join(root, 'examples/plugin-with-polyfill')
  for (const [id, file] of Object.entries(assets)) write(join(secondFamily, id, file), read(join(offerSource, id, file)))
  {
    const from = join(REPO, 'polyfills/events', host)
    const data = json(join(from, 'bundle-manifest.json'))
    const second = structuredClone(data)
    second.extension = 'server-cards'
    second.folder = data.folder.replace('events', 'server-cards')
    let entry = JSON.stringify(data.entry).replaceAll('events', 'cards').replaceAll('Events', 'Cards')
    if (host === 'antigravity') entry = entry.replaceAll('"ev"', '"sc"').replaceAll('_ev_', '_sc_')
    if (host === 'claude-code') entry = entry.replace('hooks/bundled.ts', 'hooks/cards-bundled.ts').replace('"as":"cards"', '"as":"serverCards"')
    second.entry = JSON.parse(entry)
    // A polyfill after Events declares its Antigravity files under entry.json.
    if (host === 'antigravity') {
      delete second.entry['sidecars/cards-wake/sidecar.json']
      second.entry = { json: second.entry }
    }
    for (const [family, description] of [['events', data], ['server-cards', second]]) {
      for (const item of description.files) {
        const bytes = readFileSync(join(from, item.from))
        const file = join(root, 'polyfills', family, host, item.from)
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(file, bytes)
        item.sha256 = sha256(bytes)
        if (family !== 'events') item.to = item.to === 'hooks/bundled.ts' ? 'hooks/cards-bundled.ts' : item.to.replace('events-', 'cards-')
      }
      write(join(root, 'polyfills', family, host, 'bundle-manifest.json'), description)
    }
  }
  return secondFamily
}

for (const host of Object.keys(ownerFiles)) {
  test(host + ' carries a second bundled polyfill beside Events, added in one run or two, and gives either back', () => {
    const from = ['--from', twoFamilies(host), '--host', host]
    // The record of the run lists its edits in the order they were made.
    const setup = p => Object.fromEntries(Object.entries(contents(p.dir)).filter(([name]) => !/(^|\/)\.add-polyfill(-[a-z]+)?\.json$/.test(name)))
    const alone = plugin(ownerFiles[host])
    ok(alone.run(...from, 'events'))
    const together = plugin(ownerFiles[host])
    const before = contents(together.dir)
    const out = ok(together.run(...from, 'events', 'server-cards'))
    assert.match(out, /: events bundled/)
    assert.match(out, /: server-cards bundled/)
    assert.doesNotMatch(out, /Supply your plugin (version|description)/)
    const apart = plugin(ownerFiles[host])
    ok(apart.run(...from, 'events'))
    assert.doesNotMatch(ok(apart.run(...from, 'server-cards')), /include these lines/)
    assert.deepEqual(setup(together), setup(apart))
    again(together, ...from)
    ok(together.run(...from, '--remove', 'server-cards'))
    assert.deepEqual(setup(together), setup(alone))
    ok(together.run(...from, 'server-cards'))
    again(together, ...from)
    // What both copies set stays for the one that is left.
    const other = plugin(ownerFiles[host])
    ok(other.run(...from, 'server-cards'))
    ok(together.run(...from, '--remove', 'events'))
    assert.deepEqual(setup(together), setup(other))
    again(together, ...from)
    assert.match(ok(together.run(...from, '--list')), /server-cards +bundled copy/)
    ok(together.run(...from, '--remove', 'all'))
    assert.deepEqual(contents(together.dir), before)
  })
}

test('a plugin for Claude Code and Codex is as it was once everything is removed', () => {
  const p = both()
  const before = contents(p.dir)
  const from = ['--from', bundleSource().source]
  ok(p.run(...from, 'events', 'tasks@codex'))
  assert.equal(p.json(codex).mcpServers, './.codex-plugin/mcp-servers.json')
  ok(p.run(...from, '--remove', 'tasks@codex'))
  assert.equal(p.json(codex).mcpServers, './.codex-plugin/mcp-servers.json')
  assert.match(ok(p.run(...from, '--remove', 'all')), /reads its servers from \.mcp\.json again/)
  assert.deepEqual(contents(p.dir), before)
  // A server list the author changed since stays, because Codex still reads it.
  ok(p.run(...from, 'events'))
  const own = p.json('.codex-plugin/mcp-servers.json')
  own.mcpServers.extra = { command: 'node', args: ['extra.mjs'], cwd: '.' }
  write(join(p.dir, '.codex-plugin/mcp-servers.json'), own)
  assert.match(ok(p.run(...from, '--remove', 'all')), /\n  \.codex-plugin\/mcp-servers\.json stays, because you changed it since setup made it from \.mcp\.json, and Codex still reads its servers from it\. To go back to one list, copy what you want to keep into \.mcp\.json, remove "mcpServers" from \.codex-plugin\/plugin\.json, and delete the file\./)
  assert.deepEqual(Object.keys(p.json('.codex-plugin/mcp-servers.json').mcpServers).sort(), ['clock', 'extra'])
  assert.equal(p.json(codex).mcpServers, './.codex-plugin/mcp-servers.json')
})

test('Codex names the servers that differ between its own file and the one Claude Code reads', () => {
  const p = both()
  const from = ['--from', bundleSource().source]
  assert.doesNotMatch(ok(p.run(...from, 'events')), /no longer matches/)
  assert.equal(p.json(codex).mcpServers, './.codex-plugin/mcp-servers.json')
  const shared = p.json('.mcp.json')
  shared.mcpServers.clock = { ...stdio, args: ['server.mjs', 'changed'] }
  shared.mcpServers.added = { command: 'node', args: ['added.mjs'], cwd: '.' }
  write(join(p.dir, '.mcp.json'), shared)
  assert.match(ok(p.run(...from, 'events')), /\n\nLeft for you: Codex reads its servers from \.codex-plugin\/mcp-servers\.json, which no longer matches \.mcp\.json for clock, added\. Copy your change across/)
})

test('a cwd added to Codex\'s own list alone is the fix setup asks for, and is not reported as a difference', () => {
  const bare = { command: 'node', args: ['bare.mjs'] }
  const p = plugin({ [claude]: manifest, [codex]: manifest, '.mcp.json': mcp({ bare }) }, listing)
  const from = ['--from', bundleSource().source]
  assert.match(ok(p.run(...from, 'events')), /\n\nLeft for you: bare: no "cwd" in \.codex-plugin\/mcp-servers\.json/)
  const own = p.json('.codex-plugin/mcp-servers.json')
  own.mcpServers.bare.cwd = '.'
  write(join(p.dir, '.codex-plugin/mcp-servers.json'), own)
  const out = ok(p.run(...from))
  assert.doesNotMatch(out, /no "cwd"|no longer matches/)
  assert.deepEqual(p.json('.mcp.json'), mcp({ bare }))
})

test('--combine undoes --no-combine, and each run reports the setting', () => {
  const p = plugin(ownerFiles.codex)
  const from = ['--from', bundleSource().source]
  assert.match(ok(p.run(...from, 'events', '--no-combine')), /It does not combine with other copies/)
  assert.match(ok(p.run('--list')), /does not combine with other copies/)
  const out = ok(p.run(...from, 'events', '--combine'))
  assert.doesNotMatch(out, /does not combine/)
  assert.equal(p.json('lib/events/bundle.json').combine, undefined)
  fails(p, [...from, 'events', '--combine', '--no-combine'], /Conflicting options/)
})

test('a removal names only what exists, and --list and --remove take no setup options', () => {
  const p = plugin()
  ok(p.run('events', '--offer'))
  fails(p, ['--remove'], /Name what to remove/)
  fails(p, ['--remove', 'evnts'], /Unknown polyfill "evnts"\. Did you mean events\?/)
  fails(p, ['--remove', 'events', '--ask'], /Use --remove with polyfills/)
  fails(p, ['--list', 'events'], /Use --list alone/)
  assert.match(ok(p.run('--remove', 'apps')), /apps is not set up\. Nothing to remove/)
})

// A small second copy whose settings and registration can change independently of Events.
function cardManifest(f, host, settings, form = 'server-cards') {
  const folder = 'vendor/' + host + '/' + form
  const module = form + '-bundled.ts'
  const entries = {
    'claude-code': { claudeHook: { file: '{folder}/' + module, export: 'register', as: 'serverCards' } },
    codex: { codexServers: { ['{owner}-' + form]: { command: 'node', args: ['{folder}/' + module] } } },
    pi: { json: [{ file: 'package.json', path: ['pi', 'extensions'], append: './{folder}/' + module }] },
  }
  const dir = join(f.root, 'polyfills', form, host)
  const file = join(dir, 'bundle-manifest.json')
  write(join(dir, module), bundledHook)
  write(file, { extension: form, host, version: '1', folder, files: standIns([{ from: module, to: module }], bundledHook),
    entry: entries[host], settings })
  return { file, config: folder + '/bundle.json' }
}

const cardLists = { origins: { max: 2, kind: 'origin' }, registries: { max: 2, kind: 'url' } }

for (const host of ['codex', 'pi', 'claude-code']) {
  test(host + ' reports the copy’s ask default and saves only the author’s choice', () => {
    const f = bundleSource()
    const { config } = cardManifest(f, host, { ask: true })
    const p = plugin(ownerFiles[host])
    const from = ['--from', f.source]
    const args = [...from, 'server-cards@' + host]
    assert.match(ok(p.run(...args)), /server-cards bundled[^\n]*People are asked once/)
    assert.equal(existsSync(join(p.dir, config)), false)
    assert.match(ok(p.run('--list')), /server-cards +bundled copy[^\n]*asks once/)
    assert.match(ok(p.run(...args, '--no-combine')), /People are asked once[^\n]*does not combine/)
    assert.deepEqual(p.json(config), { combine: false })
    assert.match(ok(p.run(...args, '--no-ask')), /People are not asked/)
    assert.deepEqual(p.json(config), { combine: false, ask: false })
    again(p, ...from)
    assert.match(ok(p.run(...from)), /People are not asked/)
    write(join(p.dir, config), { ask: 'invalid' })
    assert.match(ok(p.run(...from)), /People are asked once/)
  })
}

test('a fixed copy rejects --no-ask before writing and corrects an earlier choice', () => {
  const f = bundleSource()
  const { config } = cardManifest(f, 'codex', { ask: true, fixed: ['ask'] })
  const p = plugin(ownerFiles.codex)
  const args = ['--from', f.source, 'events', 'server-cards']
  for (const flag of ['--no-ask', '--no-ask=mcp-server-cards']) {
    fails(p, [...args, flag], /server-cards copy always asks[^\n]*Nothing was changed/)
  }
  const out = ok(p.run(...args, '--no-ask=events'))
  assert.match(out, /events bundled[^\n]*People are not asked/)
  assert.match(out, /server-cards bundled[^\n]*People are asked once/)
  assert.equal(existsSync(join(p.dir, config)), false)
  write(join(p.dir, config), { ask: false, author: 'Acme' })
  assert.match(ok(p.run('--list')), /server-cards +bundled copy[^\n]*asks once/)
  const corrected = ok(p.run(...args))
  assert.match(corrected, /server-cards bundled[^\n]*People are asked once/)
  assert.match(corrected, /server-cards copy always asks[^\n]*bundle\.json was changed to true/)
  assert.deepEqual(p.json(config), { ask: true, author: 'Acme' })
  again(p, ...args)
})

test('the command printed for an empty required list fills it from the same source', () => {
  const f = bundleSource()
  const { config } = cardManifest(f, 'codex', { ask: true, lists: cardLists, required: ['origins'] })
  const p = plugin({ ...ownerFiles.codex, 'add-polyfill.cjs': read(SCRIPT) })
  const before = contents(p.dir)
  const args = ['--from', f.source, 'events', 'server-cards']
  const out = ok(p.run(...args))
  assert.match(out, /server-cards bundled[^\n]*People are asked once[^\n]*copy does nothing until the origins list has an entry/)
  assert.match(out, /Left for you: Add an entry to origins/)
  const command = out.match(/^    (node add-polyfill\.cjs server-cards@codex --origin https:\/\/example\.com[^\n]*)$/m)[1]
  const filled = ok(spawnSync(command, { cwd: p.dir, shell: true, encoding: 'utf8' }))
  assert.match(filled, /server-cards bundled[^\n]*People are asked once[^\n]*origins list has 1 entry/)
  assert.doesNotMatch(filled, /Left for you: Add an entry/)
  assert.deepEqual(p.json(config), { origins: ['https://example.com'] })
  assert.equal(existsSync(join(p.dir, 'lib/events/bundle.json')), false)
  again(p, ...args)
  ok(p.run('--from', f.source, '--remove', 'all'))
  assert.deepEqual(contents(p.dir), before)
})

test('requiredAny offers one command per list and either command meets the requirement', () => {
  const f = bundleSource()
  const { config } = cardManifest(f, 'codex', { lists: cardLists, required: [], requiredAny: ['origins', 'registries'] })
  const args = ['--from', f.source, 'server-cards']
  const inactive = /server-cards bundled[^\n]*copy does nothing until[^\n]*origins or registries[^\n]*has an entry/
  for (const [key, flag] of [['origins', '--origin'], ['registries', '--registry']]) {
    const p = plugin({ ...ownerFiles.codex, 'add-polyfill.cjs': read(SCRIPT) })
    const out = ok(p.run(...args))
    assert.match(out, inactive)
    assert.match(out, /Left for you: Add an entry to origins or registries/)
    const commands = [...out.matchAll(/^    (node add-polyfill\.cjs server-cards@codex --(?:origin|registry) https:\/\/example\.com[^\n]*)$/gm)].map(m => m[1])
    assert.equal(commands.length, 2)
    const before = snapshot(p.dir)
    assert.match(ok(p.run('--from', f.source, '--list')), /origins: none\n    registries: none/)
    assert.match(ok(p.run(...args, '--check', flag, 'https://example.com')), inactive)
    assert.deepEqual(snapshot(p.dir), before)
    const filled = ok(spawnSync(commands.find(line => line.includes(flag)), { cwd: p.dir, shell: true, encoding: 'utf8' }))
    assert.match(filled, new RegExp(key + ' list has 1 entry'))
    assert.doesNotMatch(filled, /copy does nothing|Left for you:/)
    assert.deepEqual(p.json(config), { [key]: [key === 'origins' ? 'https://example.com' : 'https://example.com/'] })
    const saved = snapshot(p.dir)
    assert.match(ok(p.run('--from', f.source, '--list')), new RegExp(key + ': https://example.com'))
    assert.doesNotMatch(ok(p.run(...args, '--check', flag.replace('--', '--remove-'), 'https://example.com')), /copy does nothing|Left for you:/)
    assert.deepEqual(snapshot(p.dir), saved)
    assert.match(ok(p.run(...args, flag.replace('--', '--remove-'), 'https://example.com')), inactive)
  }
})

test('list options merge, normalize and remove entries in order on each copy that uses them', () => {
  const f = bundleSource()
  const pi = cardManifest(f, 'pi', { lists: cardLists, required: ['registries'] })
  const cod = cardManifest(f, 'codex', { lists: { origins: cardLists.origins } })
  const p = plugin({ ...ownerFiles.codex, ...ownerFiles.pi })
  const from = ['--from', f.source]
  const args = [...from, 'server-cards', 'events@codex']
  write(join(p.dir, pi.config), { publisher: 7, origins: ['https://FIRST.test:443/'], registries: ['https://REG.test:443/index?q=1#v'] })
  const flags = ['--origin', 'https://first.test', '--origin', 'http://[::1]:8010/',
    '--registry', 'https://reg.test/index?q=1#v', '--registry', 'http://127.0.0.2:80/list?q=2']
  const two = ok(p.run(...args, ...flags))
  assert.match(two, /Pi: server-cards bundled[^\n]*origins list has 2 entries[^\n]*registries list has 2 entries/)
  const origins = ['https://first.test', 'http://[::1]:8010']
  const registries = ['https://reg.test/index?q=1#v', 'http://127.0.0.2/list?q=2']
  assert.deepEqual(p.json(pi.config), { publisher: 7, origins, registries })
  assert.deepEqual(p.json(cod.config), { origins })
  again(p, ...args, ...flags)
  const listed = ok(p.run(...from, '--list'))
  assert.match(listed, /Pi\n  server-cards +bundled copy[^\n]*\n    origins: https:\/\/first.test, http:\/\/\[::1\]:8010\n    registries: https:\/\/reg.test\/index\?q=1#v, http:\/\/127.0.0.2\/list\?q=2/)
  const removed = ok(p.run(...args, '--remove-origin', 'HTTPS://FIRST.TEST/', '--remove-registry', registries[1], '--remove-registry', registries[0]))
  assert.match(removed, /Pi: server-cards bundled[^\n]*origins list has 1 entry[^\n]*copy does nothing until the registries list has an entry/)
  assert.match(removed, /node add-polyfill.cjs server-cards@pi --registry https:\/\/example.com/)
  assert.deepEqual(p.json(pi.config), { publisher: 7, origins: origins.slice(1), registries: [] })
  assert.deepEqual(p.json(cod.config), { origins: origins.slice(1) })
  assert.match(ok(p.run(...from, '--list')), /registries: none/)
  again(p, ...args, '--remove-origin', 'https://absent.test')
})

test('a refresh and a check preserve list contents and formatting chosen by hand', () => {
  const f = bundleSource()
  const { config } = cardManifest(f, 'pi', { lists: cardLists })
  const p = plugin(ownerFiles.pi)
  const args = ['--from', f.source, 'server-cards']
  ok(p.run(...args))
  const author = '{ "origins": ["https://EXAMPLE.test:443/"], "mine": 4 }\r\n'
  write(join(p.dir, config), author)
  again(p, ...args)
  const before = snapshot(p.root)
  assert.match(ok(p.run(...args, '--check', '--origin', 'https://two.test')), /Everything matches/)
  assert.deepEqual(snapshot(p.root), before)
  assert.equal(p.read(config), author)
})

test('each list uses the kind declared for it and enforces its limit before any writes', () => {
  const f = bundleSource()
  const { config } = cardManifest(f, 'codex', { lists: { origins: { kind: 'url', max: 1 }, registries: { kind: 'origin', max: 1 } } })
  const p = plugin(ownerFiles.codex)
  const args = ['--from', f.source, 'events', 'server-cards']
  for (const value of ['https://example.test/a', 'https://example.test/.', 'https://example.test/?', 'https://example.test/#x', 'https://user@example.test']) {
    fails(p, [...args, '--registry', value], /--registry needs an origin/)
  }
  for (const value of ['local', 'https:example.test', 'file:///local', 'http://example.test/']) {
    fails(p, [...args, '--remove-origin', value], /--remove-origin needs an absolute HTTPS URL/)
  }
  fails(p, [...args, '--origin', 'https://one.test/a', '--origin', 'https://two.test/b'], /server-cards allows at most 1 entr.*origins.*leave 2.*Nothing was changed/)
  for (const flag of ['--origin', '--remove-origin', '--registry', '--remove-registry']) {
    fails(p, ['--from', f.source, 'events', flag, 'https://one.test'], /No copy in this run uses the .* list.*Nothing was changed/)
  }
  ok(p.run(...args, '--origin', 'http://localhost:3000/a', '--registry', 'https://one.test'))
  fails(p, [...args, '--registry', 'https://two.test'], /registries.*leave 2/)
  ok(p.run(...args, '--registry', 'https://two.test', '--remove-registry', 'https://one.test'))
  write(join(p.dir, config), { origins: ['https://one.test/a', 'https://two.test/b'] })
  fails(p, args, /origins.*leave 2.*Nothing was changed/)
  ok(p.run(...args, '--remove-origin', 'https://two.test/b'))
})

test('an Events copy keeps one relay the publisher runs, and never the public relay', () => {
  const f = bundleSource()
  const { config } = cardManifest(f, 'codex', { lists: { relays: { max: 1, kind: 'origin' } } }, 'events')
  const p = plugin(ownerFiles.codex)
  const args = ['--from', f.source, 'events@codex']
  fails(p, [...args, '--relay', 'https://mcp-events-public-relay.idosalomon.workers.dev/'], /--relay cannot name the public relay\. Only the person who installs your plugin can turn it on\. Name a relay you run\. Nothing was changed\./)
  fails(p, [...args, '--relay', 'https://relay.acme.test/hooks'], /--relay needs an origin/)
  fails(p, [...args, '--relay', 'https://one.acme.test', '--relay', 'https://two.acme.test'], /allows at most 1 entr.*relays.*leave 2.*Nothing was changed/)
  assert.match(ok(p.run(...args, '--relay', 'HTTPS://Relay.Acme.test:443/')), /Codex: events bundled[^\n]*relays list has 1 entry/)
  assert.deepEqual(p.json(config).relays, ['https://relay.acme.test'])
  again(p, ...args, '--relay', 'https://relay.acme.test')
  assert.match(ok(p.run('--from', f.source, '--list')), /Codex\n  events +bundled copy[^\n]*\n    relays: https:\/\/relay\.acme\.test/)
  ok(p.run(...args, '--remove-relay', 'https://relay.acme.test'))
  assert.deepEqual(p.json(config).relays, [])
  assert.match(ok(p.run('--from', f.source, '--list')), /relays: none/)
})

test('ask and combine can each name one or several polyfills by name or alias', () => {
  const f = bundleSource()
  const { config } = cardManifest(f, 'codex', { ask: true })
  const p = plugin(ownerFiles.codex)
  const args = ['--from', f.source, 'events', 'mcp-server-cards']
  const events = 'lib/events/bundle.json'
  for (const flags of [['--ask=skills'], ['--no-combine=events,skills'], ['--ask='], ['--combine=events,']]) {
    fails(p, [...args, ...flags], /not part of this run|list of polyfill names/)
  }
  for (const flags of [['--ask=events', '--no-ask=mcp-events'], ['--no-combine', '--combine=mcp-events'], ['--ask', '--no-ask=server-cards']]) {
    fails(p, [...args, ...flags], /Conflicting options for .*Nothing was changed/)
  }
  const flags = ['--no-ask=mcp-events', '--ask=server-cards', '--no-combine=events,mcp-server-cards']
  const out = ok(p.run(...args, ...flags))
  assert.match(out, /events bundled[^\n]*People are not asked[^\n]*does not combine/)
  assert.match(out, /server-cards bundled[^\n]*People are asked once[^\n]*does not combine/)
  assert.deepEqual(p.json(events), { ask: false, combine: false })
  assert.deepEqual(p.json(config), { ask: true, combine: false })
  again(p, ...args, ...flags)
  ok(p.run(...args, '--ask', '--combine=server-cards', '--no-combine=events'))
  assert.deepEqual(p.json(events), { ask: true, combine: false })
  assert.deepEqual(p.json(config), { ask: true })
})

test('a malformed settings declaration names the manifest and the offending key before writing', () => {
  const p = plugin(ownerFiles.codex)
  const f = bundleSource()
  const { file } = cardManifest(f, 'codex', {})
  const doc = json(file)
  for (const [value, key] of [
    [null, 'settings'], [[], 'settings'], [{ extra: true }, 'settings.extra'],
    [{ ask: 0 }, 'settings.ask'], [{ fixed: false }, 'settings.fixed'], [{ fixed: ['combine'] }, 'settings.fixed'],
    [{ fixed: [1] }, 'settings.fixed'], [{ fixed: ['ask'] }, 'settings.ask'], [{ ask: false, fixed: ['ask'] }, 'settings.ask'],
    [{ lists: [] }, 'settings.lists'], [{ lists: { hosts: {} } }, 'settings.lists.hosts'],
    [{ lists: { origins: null } }, 'settings.lists.origins'],
    ...[0, 65, 1.5, '16', undefined].map(max => [{ lists: { origins: { max, kind: 'origin' } } }, 'settings.lists.origins.max']),
    ...[false, 'host', undefined].map(kind => [{ lists: { registries: { max: 1, kind } } }, 'settings.lists.registries.kind']),
    [{ lists: { origins: { ...cardLists.origins, default: [] } } }, 'settings.lists.origins.default'],
    [{ required: 'origins' }, 'settings.required'], [{ required: ['origins'] }, 'settings.required'],
    [{ lists: cardLists, required: ['hosts'] }, 'settings.required'], [{ lists: cardLists, required: [1] }, 'settings.required'],
    ...[null, 'origins', [], ['origins'], ['origins', 'origins'], ['origins', 'other'], ['origins', 2]]
      .map(requiredAny => [{ lists: cardLists, requiredAny }, 'settings.requiredAny']),
    [{ requiredAny: ['origins', 'registries'] }, 'settings.requiredAny'],
    [{ lists: cardLists, requiredAny: ['origins', 'registries'], required: ['origins'] }, 'settings.requiredAny'],
  ]) {
    write(file, { ...doc, settings: value })
    const message = new RegExp('polyfills/server-cards/codex/bundle-manifest\\.json: .*' + key.replaceAll('.', '\\.') + '.*Nothing was changed\\.')
    fails(p, ['--from', f.source, 'events', 'server-cards'], message)
  }
  write(file, { ...doc, settings: { lists: { origins: { max: 64, kind: 'origin' } }, required: [], fixed: [], ask: false } })
  assert.match(ok(p.run('--from', f.source, 'server-cards')), /People are not asked/)
})

test('Claude Code reserves bundled.ts for Events and each hook name for one copy', () => {
  const f = bundleSource()
  writeClaudeFamily(f.source, 'events')
  const file = writeClaudeFamily(f.source, 'server-cards', { as: 'serverCards', hooks: 'family_register' })
  const doc = json(file)
  const hook = doc.entry.claudeHook
  const p = plugin(ownerFiles['claude-code'])
  const args = ['--from', f.source, 'events', 'server-cards']
  write(file, { ...doc, entry: { claudeHook: { ...hook, file: '{folder}/hooks/bundled.ts' } } })
  fails(p, args, /server-cards hook module.*server-cards-bundled.ts.*Nothing was changed/)
  for (const name of ['server-cards', '0cards', 'two names', '', null]) {
    write(file, { ...doc, entry: { claudeHook: { ...hook, as: name } } })
    fails(p, args, /server-cards hook name in "as".*Nothing was changed/)
  }
  write(file, { ...doc, entry: { claudeHook: { ...hook, as: 'events' } } })
  fails(p, args, /events copy already uses the hook name events.*server-cards.*Nothing was changed/)
  ok(p.run('--from', f.source, 'events'))
  fails(p, ['--from', f.source, 'server-cards'], /events copy already uses the hook name events/)
  write(file, { ...doc, entry: { claudeHook: { ...hook, as: '$cards_2' } } })
  ok(p.run(...args))
  assert.match(p.read('hooks/register-polyfills.ts'), /register as \$cards_2/)
  again(p, ...args)
  // A refresh can rename both hooks. Only their final names must be distinct.
  const eventsFile = f.description('claude-code')
  const events = json(eventsFile)
  events.entry.claudeHook.as = '$cards_2'
  write(eventsFile, events)
  write(file, { ...doc, entry: { claudeHook: { ...hook, as: 'events' } } })
  ok(p.run(...args))
  assert.match(p.read('hooks/register-polyfills.ts'), /register as events.*server-cards-bundled/)
})

test('Claude Code counts the final plugin tree including other hosts, hidden entries and folders', () => {
  const f = bundleSource()
  cardManifest(f, 'claude-code', {})
  const args = ['--from', f.source, 'events@codex', 'server-cards@claude-code']
  const fixture = { ...ownerFiles.codex, ...ownerFiles['claude-code'] }
  const installed = plugin(fixture)
  ok(installed.run(...args))
  const size = Object.keys(contents(installed.dir)).length
  for (const target of [460, 461, 511, 512]) {
    const p = plugin(fixture)
    for (let i = size; i < target; i++) mkdirSync(join(p.dir, '.git', String(i)))
    if (target === 512) {
      fails(p, args, /Claude Code:.*512 entries.*copies stop finding their settings.*Nothing was changed/i)
    } else {
      const out = ok(p.run(...args))
      assert.equal(Object.keys(contents(p.dir)).length, target)
      if (target === 460) assert.doesNotMatch(out, /stop finding their settings/)
      else assert.match(out, new RegExp('Claude Code: server-cards bundled[^\\n]*\\n  This plugin has ' + target + ' of 512 entries.*stop finding their settings'))
    }
  }
})

test('--list shows the source’s bundled and offer-only forms for each host before setup', async () => {
  const f = bundleSource()
  cardManifest(f, 'pi', {})
  cardManifest(f, 'codex', {}, 'files')
  const p = plugin({ ...ownerFiles.codex, ...ownerFiles.pi })
  const before = snapshot(p.root)
  const expected = output => {
    assert.match(output, /Codex\n[^\n]*\n  Can bundle: events, files\.\n  Can only offer: skills, server-cards, tasks, ard\./)
    assert.match(output, /Pi\n[^\n]*\n  Can bundle: server-cards\.\n  Can only offer: apps, events, skills, tasks\./)
  }
  expected(ok(p.run('--from', f.source, '--list')))
  await withHttpSource(f, async run => expected(ok(await run(p, '--list'))))
  assert.match(ok(p.run('--list', '--host', 'pi')), /Can bundle: none\.\n  Can only offer: apps, events, skills, server-cards, tasks\./)
  assert.deepEqual(snapshot(p.root), before)
})

test('a run that names no polyfill keeps an offer an offer and says when a copy can be bundled', () => {
  const f = bundleSource()
  const p = plugin()
  ok(p.run('--from', f.source, '--offer', 'events'))
  const offered = contents(p.root)
  const out = ok(p.run('--from', f.source))
  assert.match(out, /Nothing changed\./)
  assert.match(out, /Claude Code can carry a copy of events now\. To bundle it in place of the offer, run: node add-polyfill\.cjs events@claude-code/)
  assert.deepEqual(contents(p.root), offered)
  // A check says nothing about what could be added.
  assert.doesNotMatch(ok(p.run('--from', f.source, '--check')), /can carry a copy/)
  // Naming the polyfill is what turns the offer into a copy.
  assert.match(ok(p.run('--from', f.source, 'events')), /Claude Code: events bundled/)
  assert.doesNotMatch(ok(p.run('--from', f.source)), /can carry a copy/)
})

test('--list still prints what is set up when the source cannot be reached', () => {
  const p = plugin({ ...ownerFiles.pi })
  ok(p.run('skills', '--host', 'pi', '--offer'))
  const before = snapshot(p.root)
  const output = ok(p.run('--from', 'http://127.0.0.1:1/', '--list'))
  assert.match(output, /Pi\n  skills +offers once to install /)
  assert.match(output, /  What can be bundled could not be read\. Could not download http:\/\/127\.0\.0\.1:1\//)
  assert.doesNotMatch(output, /Can bundle/)
  assert.deepEqual(snapshot(p.root), before)
})

test('the Claude Code budget gives back the files and empty folders a refresh removes', () => {
  const f = bundleSource()
  const { file } = cardManifest(f, 'claude-code', {})
  const current = json(file)
  write(file, { ...current, files: [...current.files, { ...current.files[0], to: 'old/sub/copy.ts' }] })
  const p = plugin(ownerFiles['claude-code'])
  const args = ['--from', f.source, 'server-cards']
  ok(p.run(...args))
  for (let i = Object.keys(contents(p.dir)).length; i < 514; i++) mkdirSync(join(p.dir, '.git', String(i)))
  write(file, current)
  assert.match(ok(p.run(...args)), /511 of 512 entries/)
  assert.equal(Object.keys(contents(p.dir)).length, 511)
})

// Include the setup records, empty directories and binary payloads in tree comparisons.
function bundleTree(dir, root = dir, result = {}) {
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, item.name)
    const key = relative(root, file)
    if (item.isDirectory()) {
      result[key + '/'] = null
      bundleTree(file, root, result)
    } else result[key] = sha256(readFileSync(file))
  }
  return result
}

function checkedAgain(p, args) {
  again(p, ...args)
  const before = bundleTree(p.dir)
  assert.match(ok(p.run(...args, '--check')), /Everything matches\./)
  assert.deepEqual(bundleTree(p.dir), before)
}

// One entry for every list a copy declares, so a copy gets the same lists alone and beside the others.
function requiredFlags(descriptions) {
  const lists = new Set(descriptions.flatMap(data => Object.keys(data.settings?.lists || {})))
  const flags = { origins: ['--origin', 'https://origin.example'], registries: ['--registry', 'https://registry.example/index'], relays: ['--relay', 'https://relay.example'] }
  return [...lists].sort().flatMap(key => flags[key])
}

test('every repository bundle composes and restores the complete owner plugin', async t => {
  const root = join(REPO, 'polyfills')
  const hosts = new Map()
  const directories = folder => readdirSync(folder, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
  for (const form of directories(root)) {
    for (const host of directories(join(root, form))) {
      const file = join(root, form, host, 'bundle-manifest.json')
      if (!existsSync(file)) continue
      let data
      try { data = json(file) } catch (error) { throw Error(relative(REPO, file) + ': ' + error.message) }
      assert.equal(data.extension, form, file)
      assert.equal(data.host, host, file)
      if (data.files.some(item => item.url && item.sha256 === null)) {
        await t.test(host + ' waits for the ' + form + ' release', () => {
          fails(plugin(ownerFiles[host]), ['--from', REPO, form + '@' + host], /can be bundled once the release at .* is published/)
        })
        continue
      }
      if (!hosts.has(host)) hosts.set(host, [])
      hosts.get(host).push(data)
    }
  }
  assert.ok(hosts.size > 0)
  for (const [host, manifests] of hosts) {
    await t.test(host + ' (' + manifests.map(m => m.extension).join(', ') + ')', () => {
      const args = ['--from', REPO, '--host', host]
      // Cursor and Grok Bot share a bundle-only host, with no install-offer fixtures.
      const create = () => plugin(host === 'cursor'
        ? { '.cursor-plugin/plugin.json': manifest, '.mcp.json': mcp({ clock: { url: 'https://clock.example/mcp' } }) }
        : ownerFiles[host])
      const install = (p, copies) => {
        const out = ok(p.run(...args, ...copies.map(m => m.extension), ...requiredFlags(copies)))
        for (const m of copies) assert.ok(out.includes(': ' + m.extension + ' bundled,'), out)
      }
      const together = create()
      const initial = bundleTree(together.dir)
      const individually = create()
      for (const data of manifests) {
        const alone = create()
        install(alone, [data])
        checkedAgain(alone, args)
        ok(alone.run(...args, '--remove', 'all'))
        assert.deepEqual(bundleTree(alone.dir), initial)
        install(individually, [data])
      }
      install(together, manifests)
      checkedAgain(together, args)
      checkedAgain(individually, args)
      assert.deepEqual(bundleTree(together.dir), bundleTree(individually.dir))
      const removed = manifests[0]
      const remaining = create()
      if (manifests.length > 1) install(remaining, manifests.slice(1))
      ok(together.run(...args, '--remove', removed.extension))
      assert.deepEqual(bundleTree(together.dir), bundleTree(remaining.dir))
      for (const p of [together, individually]) {
        ok(p.run(...args, '--remove', 'all'))
        assert.deepEqual(bundleTree(p.dir), initial)
      }
    })
  }
})

function copilotServer(form) {
  return { copilotServers: { ['{owner}-' + form]: { type: 'local', command: 'node', args: ['${PLUGIN_ROOT}/{folder}/server.mjs', '--bundled'], tools: ['*'] } },
    copilotHooks: { sessionStart: [copilotHook('{folder}')] } }
}

/** The sessionStart action a server copy's entry declares, as setup writes it for the copy in folder. */
function copilotHook(folder) {
  return { type: 'command', bash: 'node "$COPY/server.mjs" --session-context', env: { COPY: '${PLUGIN_ROOT}/' + folder }, timeoutSec: 15 }
}

function writeClaudeFamily(source, key, { as = key, hooks = 'registerHooks', plugins = 'sessionPlugins', legacy = false } = {}) {
  const host = 'claude-code'
  const dir = resolve(source, '../../polyfills', key, host)
  const module = key === 'events' ? hookEntry : 'hooks/' + key + '-bundled.ts'
  const event = key === 'beta' ? 'session.start' : 'session.end'
  const expose = legacy ? '' : 'export '
  const body = `export const received = []
${expose}function ${hooks}(on) {
  on('${event}', {}, (_, e, next) => next(e))
}
${expose}function ${plugins}(names) { received.push(names) }
export function register(on) {
  ${hooks}(on)
  on('engine.*', {}, (_, e, next) => {
    if (next.is('engine.create', e)) ${plugins}(e.plugins)
    return next(e)
  })
}
`
  const file = join(dir, 'bundle-manifest.json')
  const claudeHook = { file: '{folder}/' + module, export: 'register', as }
  if (!legacy) Object.assign(claudeHook, { hooks, plugins })
  write(join(dir, module), body)
  write(file, { extension: key, host, version: '1.2.3', folder: 'vendor/' + key,
    files: [{ from: module, to: module, sha256: sha256(body) }], entry: { claudeHook } })
  return file
}

// Build two small, executable families alongside the published Events copy for this host.
function extraFamilies(host, servers = false) {
  const source = twoFamilies(host)
  const root = resolve(source, '../../polyfills')
  const events = json(join(root, 'events', host, 'bundle-manifest.json'))
  for (const [key, short] of [['alpha', 'aa'], ['beta', 'bb']]) {
    if (host === 'claude-code') {
      writeClaudeFamily(source, key)
      continue
    }
    const title = key[0].toUpperCase() + key.slice(1)
    const folder = events.folder.replace('events', key)
    const data = { ...events, extension: key, folder, entry: JSON.parse(JSON.stringify(events.entry)
      .replaceAll('events', key).replaceAll('Events', title).replaceAll('hooks/bundled.ts', 'hooks/' + key + '-bundled.ts')) }
    const files = { 'server.mjs': 'export default {}\n' }
    if (host === 'copilot' && servers) data.entry = copilotServer(key)
    if (host === 'antigravity') {
      data.tools = ['lookup']
      data.entry = { json: {
        'mcp_config.json': { mcpServers: { [short]: { command: 'node', args: ['${PLUGIN_ROOT}/{folder}/server.mjs', '--agentpolyfill-' + key + '-bundle'] } } },
        'hooks.json': { ['{owner}-' + key]: { SessionStart: [{ type: 'command', command: 'node ./{folder}/server.mjs' }] } },
      } }
    }
    if (host === 'opencode') {
      for (const { factory, module } of data.entry.modules) {
        files[module.replace('{folder}/', '')] = `export function ${factory}(previous, id) {
  if (previous && previous.id !== id) throw Error('Owner mismatch')
  return { ...previous, id, families: [...(previous?.families || []), '${key}'] }
}\n`
      }
    }
    if (host === 'hermes') {
      files['__init__.py'] = `def register_bundle(ctx):\n    ctx.append('${key}')\n`
    }
    for (const { to } of events.files) {
      const name = to.replace('hooks/bundled.ts', 'hooks/' + key + '-bundled.ts').replaceAll('events-', key + '-')
      files[name] ??= '// ' + key + '\n'
    }
    const dir = join(root, key, host)
    data.files = Object.entries(files).map(([to, content]) => {
      write(join(dir, to), content)
      return { from: to, to, sha256: sha256(content) }
    })
    write(join(dir, 'bundle-manifest.json'), data)
  }
  return source
}

for (const host of [...Object.keys(ownerFiles), 'copilot-servers']) {
  test(host + ' adds and removes three families independently in either order', () => {
    const id = host === 'copilot-servers' ? 'copilot' : host
    const from = extraFamilies(id, host === 'copilot-servers')
    const args = ['--from', from, '--host', id]
    const create = () => plugin(ownerFiles[id])
    for (const order of [['events', 'alpha', 'beta'], ['beta', 'alpha', 'events']]) {
      const reference = create()
      ok(reference.run(...args, ...order))
      if (id === 'muse') {
        const capabilities = reference.json(muse).capabilities
        assert.deepEqual(capabilities.mcpServers.map(server => server.id), order.map(key => key + '-copy'))
        assert.deepEqual(capabilities.hooks.map(hook => hook.id), order.flatMap(key =>
          ['prompt', 'question', 'stop', 'failure'].map(suffix => key + '-copy-' + suffix)))
      }
      for (const key of order) {
        if (id === 'codex') assert.deepEqual(codexServers(reference)[manifest.name + '-' + key].args, ['./lib/' + key + '/helper.js', '--bundled'])
        if (host === 'copilot') assert.ok(existsSync(join(reference.dir, 'extensions', manifest.name + '-' + key, 'extension.mjs')))
        if (id === 'antigravity') {
          const short = { events: 'ev', alpha: 'aa', beta: 'bb' }[key]
          assert.ok(reference.json('mcp_config.json').mcpServers[short].args.includes('--agentpolyfill-' + key + '-bundle'))
          assert.ok(reference.json('hooks.json')[manifest.name + '-' + key].SessionStart.length)
        }
      }
      for (const remove of [order, [...order].reverse()]) {
        const p = create()
        const before = bundleTree(p.dir)
        for (const key of order) ok(p.run(...args, key))
        assert.deepEqual(bundleTree(p.dir), bundleTree(reference.dir))
        checkedAgain(p, args)
        const remaining = [...order]
        for (const key of remove) {
          const out = ok(p.run(...args, '--remove', key))
          assert.ok(out.includes(key + ' removed.'), out)
          remaining.splice(remaining.indexOf(key), 1)
          const fresh = create()
          if (remaining.length) {
            ok(fresh.run(...args, ...remaining))
            checkedAgain(p, args)
          }
          assert.deepEqual(bundleTree(p.dir), bundleTree(fresh.dir))
          if (id === 'opencode' && remaining.length && !remaining.includes('events')) {
            for (const file of Object.values(p.json('package.json').exports)) {
              const ran = spawnSync(process.execPath, ['--input-type=module', '-e',
                `import plugin from ${JSON.stringify(file)}; console.log(JSON.stringify(plugin.families))`], { cwd: p.dir, encoding: 'utf8' })
              assert.deepEqual(JSON.parse(ok(ran)), remaining)
            }
          }
        }
        assert.deepEqual(bundleTree(p.dir), before)
      }
    }
  })
}

test('Copilot registers both servers in the declaration it actually reads', () => {
  const args = ['--from', extraFamilies('copilot', true), '--host', 'copilot']
  const own = { clock: stdio }
  const declared = { ...manifest, mcpServers: './config/servers.json' }
  for (const [files, file, inline, wrap] of [
    [{ 'plugin.json': manifest }, '.mcp.json', false, true],
    [{ 'plugin.json': { ...manifest, mcpServers: own } }, 'plugin.json', true, false],
    [{ 'plugin.json': declared, 'config/servers.json': '\uFEFF \r\n{  "mcpServers" : { "clock" : {"command" : "node"} ,   "watch":{}  }, "other" : true } \r\n' }, 'config/servers.json', false, true],
    [{ 'plugin.json': declared, 'config/servers.json': '{ \r\n }' }, 'config/servers.json', false, false],
    [{ 'plugin.json': declared, 'config/servers.json': hand(own) }, 'config/servers.json', false, false],
    [{ 'plugin.json': declared, 'config/servers.json': hand(mcp(own)) }, 'config/servers.json', false, true],
    [{ 'plugin.json': declared, 'config/servers.json': own, '.github/mcp.json': own }, '.github/mcp.json', false, false],
    [{ 'plugin.json': declared, 'config/servers.json': own, '.github/mcp.json': own, '.mcp.json': mcp(own) }, '.mcp.json', false, true],
  ]) {
    const p = plugin(files)
    const initial = bundleTree(p.dir)
    const servers = () => {
      const value = JSON.parse(p.read(file).replace(/^\uFEFF/, ''))
      return inline || wrap ? value.mcpServers : value
    }
    for (const key of ['alpha', 'beta']) ok(p.run(...args, key))
    if (!files['.mcp.json'] && !files['.github/mcp.json'] && !files['plugin.json'].mcpServers) {
      assert.equal(p.json('plugin.json').mcpServers, './.mcp.json')
    } else if (!inline) {
      // The copies' session hooks go in a hooks file of their own.
      const { hooks, ...rest } = p.json('plugin.json')
      assert.equal(hooks, './hooks.json')
      assert.deepEqual(rest, files['plugin.json'])
    }
    for (const key of ['alpha', 'beta']) {
      assert.deepEqual(servers()[manifest.name + '-' + key], { type: 'local', command: 'node',
        args: ['${PLUGIN_ROOT}/lib/' + key + '/server.mjs', '--bundled'], tools: ['*'] })
    }
    checkedAgain(p, args)
    ok(p.run(...args, '--remove', 'alpha'))
    assert.ok(servers()[manifest.name + '-beta'])
    ok(p.run(...args, '--remove', 'all'))
    assert.deepEqual(bundleTree(p.dir), initial)
  }
})

test('Copilot adds each copy’s session hook to the one hooks source it reads, beside the author’s hooks', () => {
  const args = ['--from', extraFamilies('copilot', true), '--host', 'copilot']
  const own = { type: 'command', bash: 'echo mine', timeoutSec: 5 }
  const file = (events, extra = {}) => ({ version: 1, ...extra, hooks: events })
  for (const [files, where, prefix] of [
    [{ 'plugin.json': manifest }, 'hooks.json', ['hooks']],
    [{ 'plugin.json': manifest, 'hooks.json': file({ sessionStart: [own] }), 'hooks/hooks.json': file({ agentStop: [own] }) }, 'hooks.json', ['hooks']],
    [{ 'plugin.json': manifest, 'hooks/hooks.json': '{\r\n  "hooks": { "SessionStart": [{ "hooks": [{ "type": "command", "command": "echo claude" }] }] }\r\n}\r\n' }, 'hooks/hooks.json', ['hooks']],
    [{ 'plugin.json': { ...manifest, hooks: './config/copilot.json' }, 'config/copilot.json': file({ agentStop: [own] }), 'hooks.json': file({}) }, 'config/copilot.json', ['hooks']],
    [{ 'plugin.json': { ...manifest, hooks: { sessionStart: [own] } }, 'hooks.json': file({}) }, 'plugin.json', ['hooks']],
    [{ 'plugin.json': { ...manifest, hooks: './hooks.json' }, 'hooks.json': file({ sessionStart: [own] }) }, 'hooks.json', ['hooks']],
  ]) {
    const p = plugin(files)
    const initial = bundleTree(p.dir)
    const actions = () => existsSync(join(p.dir, where)) ? prefix.reduce((node, key) => node?.[key], p.json(where))?.sessionStart : undefined
    const theirs = actions() ?? []
    for (const key of ['alpha', 'beta']) ok(p.run(...args, key))
    assert.deepEqual(actions(), [...theirs, copilotHook('lib/alpha'), copilotHook('lib/beta')], where)
    if (Object.keys(files).length === 1) {
      assert.equal(p.json('plugin.json').hooks, './hooks.json')
      assert.deepEqual(Object.keys(p.json('hooks.json')), ['version', 'hooks'])
    } else if (where !== 'plugin.json') {
      const { mcpServers, ...rest } = p.json('plugin.json')
      assert.equal(mcpServers, './.mcp.json')
      assert.deepEqual(rest, files['plugin.json'])
    }
    checkedAgain(p, args)
    ok(p.run(...args, '--remove', 'alpha'))
    assert.deepEqual(actions(), [...theirs, copilotHook('lib/beta')])
    ok(p.run(...args, 'alpha'))
    checkedAgain(p, args)
    ok(p.run(...args, '--remove', 'all'))
    assert.deepEqual(bundleTree(p.dir), initial)
  }
  const shared = plugin({ 'plugin.json': manifest, [codex]: manifest, 'hooks/hooks.json': file({}) })
  fails(shared, [...args, 'alpha'], /Copilot and Codex both read hooks\/hooks\.json[\s\S]*Nothing was changed\./)
})

test('Copilot CLI finds the session hooks of the bundled ARD and Server Cards copies', { skip: !onPath('copilot') && 'no copilot command on PATH' }, () => {
  const p = plugin(ownerFiles.copilot)
  ok(p.run('--host', 'copilot', '--from', REPO, 'ard', 'server-cards', '--origin', 'https://docs.example'))
  const request = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'hooks.discover', params: {} })
  const ran = hostRun(process.execPath, [copilotRuntime, '--plugin-dir', p.dir, '--headless', '--no-auto-update', '--no-auto-login',
    '--disable-client-telemetry', '--stdio'], p.dir, 'Content-Length: ' + Buffer.byteLength(request) + '\r\n\r\n' + request)
  const { result } = JSON.parse(ok(ran).slice(ran.stdout.indexOf('\r\n\r\n') + 4))
  assert.deepEqual(result.errors, [])
  const found = result.hooks.filter(hook => hook.hookType === 'sessionStart' && hook.origin === 'plugin')
  assert.equal(found.length, 2, JSON.stringify(result))
  assert.ok(found.every(hook => hook.enabled && hook.definitionFileUri === pathToFileURL(join(p.dir, 'hooks.json')).href), JSON.stringify(found))
})

test('Antigravity counts the full name of each tool in the manifest', () => {
  const source = extraFamilies('antigravity')
  const args = ['--from', source, '--host', 'antigravity', 'alpha']
  const file = resolve(source, '../../polyfills/alpha/antigravity/bundle-manifest.json')
  const doc = json(file)
  const p = plugin(ownerFiles.antigravity)
  const prefix = 'mcp_' + manifest.name + '_aa_'
  doc.tools = ['x'.repeat(64 - prefix.length)]
  write(file, doc)
  ok(p.run(...args))
  checkedAgain(p, args)
  doc.tools[0] += 'x'
  write(file, doc)
  fails(p, args, /64 characters.*Nothing was changed/)
})

test('each host refuses an occupied registration before writing any of the plan', () => {
  const occupied = { command: 'mine' }
  for (const [host, files, message] of [
    ['copilot-servers', { 'plugin.json': manifest, '.mcp.json': { [manifest.name + '-alpha']: {
      type: 'local', command: 'node', args: ['${PLUGIN_ROOT}/lib/alpha/server.mjs', '--bundled'], tools: ['*'] } } }, /alpha is in use/],
    ['copilot', { ...ownerFiles.copilot, ['extensions/' + manifest.name + '-alpha/extension.mjs']: 'export default {}' }, /extension\.mjs is in use/],
    ['antigravity', { ...ownerFiles.antigravity, 'mcp_config.json': { mcpServers: { aa: { ownerOnly: true } } } }, /aa is in use/],
    ['antigravity', { ...ownerFiles.antigravity, 'hooks.json': { [manifest.name + '-alpha']: { Stop: [] } } }, /alpha is in use/],
    ['muse', { [muse]: { ...manifest, capabilities: { mcpServers: [{ id: 'alpha-copy', command: ['another'] }] } } }, /alpha-copy is in use/],
    ['hermes', { ...ownerFiles.hermes, 'mcp/plugin.json': { name: manifest.name, extensions: { 'org.agentpolyfill.alpha': occupied } } }, /alpha.*in use/],
    ['codex', { [codex]: manifest, '.mcp.json': mcp({ [manifest.name + '-alpha']: occupied }) }, /alpha is in use/],
    ['pi', { ...ownerFiles.pi, 'vendor/alpha/bundled.js': 'export default {}' }, /destination is in use/],
    ['opencode', { ...ownerFiles.opencode, 'vendor/alpha/owner-server.mjs': 'export default {}' }, /owner-server\.mjs is in use/],
    ['claude-code', { ...ownerFiles['claude-code'], 'hooks/register-polyfills.ts': 'export default {}' }, /register-polyfills\.ts is in use/],
  ]) {
    const id = host === 'copilot-servers' ? 'copilot' : host
    const args = ['--from', extraFamilies(id, host === 'copilot-servers'), '--host', id, 'beta', 'alpha']
    const p = plugin(files)
    fails(p, args, message)
    assert.match(p.run(...args).stderr, /Nothing was changed\./)
  }
})

test('Hermes runs each generated loader once and names only the edited family in a manual step', () => {
  const p = plugin(ownerFiles.hermes)
  const args = ['--from', extraFamilies('hermes'), '--host', 'hermes']
  ok(p.run(...args, 'beta', 'alpha'))
  const file = join(p.dir, 'runtime/__init__.py')
  const run = spawnSync('python3', ['-B', '-c', "import runpy; calls = []; runpy.run_path('runtime/__init__.py')['register'](calls); print(','.join(calls))"],
    { cwd: p.dir, encoding: 'utf8' })
  assert.equal(ok(run).trim(), 'alpha,beta')
  const edited = read(file) + '    ctx.append("owner")\n'
  write(file, edited)
  let out = ok(p.run(...args, '--remove', 'alpha'))
  assert.match(out, /remove these lines from register\(ctx\):[\s\S]*def _register_bundled_alpha/)
  assert.doesNotMatch(out, /_register_bundled_beta/)
  assert.equal(read(file), edited)
  const first = edited.indexOf('    def _register_bundled_alpha')
  const next = edited.indexOf('    def _register_bundled_beta')
  const remaining = edited.slice(0, first) + edited.slice(next)
  write(file, remaining)
  ok(p.run(...args, '--remove', 'alpha'))
  out = ok(p.run(...args, 'alpha'))
  assert.match(out, /include these lines:[\s\S]*def _register_bundled_alpha/)
  assert.doesNotMatch(out, /_register_bundled_beta/)
  assert.equal(read(file), remaining)
  assert.deepEqual(Object.keys(p.json('mcp/plugin.json').extensions).sort(), ['org.agentpolyfill.alpha', 'org.agentpolyfill.beta'])
})

test('Files bundles on each host with a copy and is offered where it installs on its own', () => {
  for (const host of ['codex', 'copilot', 'opencode', 'antigravity', 'hermes', 'muse', 'pi']) {
    const p = plugin(ownerFiles[host])
    assert.match(ok(p.run('--from', REPO, '--host', host, 'files')), /files bundled/)
    // The Pi offer installs the Pi package, which leaves the experimental Files out.
    if (host === 'pi') continue
    const offered = plugin(ownerFiles[host])
    ok(offered.run('--offer', 'files@' + host))
    assert.match(ok(offered.run('--list', '--host', host)), /files +offers once/)
  }
  fails(plugin(), ['files@claude-code'], /needs no polyfill for files/)
})

test('clone-only installs are not offered', () => {
  for (const [host, form] of [['pi', 'ard'], ['pi', 'files'], ['opencode', 'tasks']]) {
    fails(plugin(ownerFiles[host]), ['--offer', form + '@' + host], /has no polyfill.*Nothing was changed/)
  }
  const p = plugin(ownerFiles.copilot)
  assert.match(ok(p.run('--from', extraFamilies('copilot', true), '--help', '--host', 'copilot')), /Can bundle: .*alpha.*beta/)
})

function claudeFamilies() {
  const root = mkdtempSync(join(scratch, 'claude-families-'))
  const source = join(root, 'examples/plugin-with-polyfill')
  write(join(source, 'claude-code', assets['claude-code']), read(join(offerSource, 'claude-code', assets['claude-code'])))
  writeClaudeFamily(source, 'alpha')
  writeClaudeFamily(source, 'beta', { hooks: 'ordinary', plugins: 'setNames' })
  return source
}

test('the generated Claude module registers hooks directly and shares one engine.create observation', t => {
  const source = claudeFamilies()
  const args = ['--from', source]
  const require = createRequire(import.meta.url)
  const ts = require(require.resolve('typescript', { paths: [join(REPO, 'polyfills/events/claude-code')] }))
  for (const order of [['alpha', 'beta'], ['beta', 'alpha']]) {
    const p = plugin(ownerFiles['claude-code'], listing)
    const out = ok(p.run(...args, ...order, 'apps'))
    assert.doesNotMatch(out, /Left for you:/)
    const modules = order.map(key => 'vendor/' + key + '/hooks/' + key + '-bundled.ts')
    const generated = 'hooks/register-polyfills.ts'
    for (const file of [assets['claude-code'], ...modules, generated]) {
      const result = ts.transpileModule(p.read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
      write(join(p.dir, file.replace(/\.ts$/, '.js')), result.outputText)
    }
    const load = file => require(join(p.dir, file.replace(/\.ts$/, '.js')))
    const registrations = []
    const fallbacks = new Map()
    const on = (...args) => {
      registrations.push(args)
      return { catch: fn => fallbacks.set(args[0], fn) }
    }
    const families = modules.map(load)
    const ordinary = families.map((family, i) => t.mock.method(family, order[i] === 'beta' ? 'ordinary' : 'registerHooks'))
    load(generated).register(on)
    for (const method of ordinary) assert.deepEqual(method.mock.calls.map(call => call.arguments), [[on]])
    assert.deepEqual(registrations.map(([event]) => event), ['session.start',
      ...order.map(key => key === 'beta' ? 'session.start' : 'session.end'), 'engine.*'])
    assert.deepEqual(registrations.map(args => args[1]), [{ isInteractive: true }, {}, {}, {}])
    const engine = registrations.at(-1)[2]
    const unchanged = { plugins: ['owner'] }
    assert.equal(fallbacks.get('engine.*')({}, unchanged, e => e), unchanged)
    for (const kind of ['engine.create', 'engine.resume']) {
      const e = { kind, plugins: ['owner', 'full-polyfill'] }
      const result = {}
      let calls = 0
      const next = Object.assign(event => {
        assert.equal(event, e)
        for (const family of families) assert.equal(family.received.length, 1)
        calls++
        return result
      }, { is: (pattern, event) => pattern === event.kind })
      assert.equal(engine({}, e, next), result)
      assert.equal(calls, 1)
      if (kind === 'engine.create') for (const family of families) assert.equal(family.received[0], e.plugins)
    }
  }
})

test('Claude restores the single hook entry and the complete plugin in both add and removal orders', () => {
  const args = ['--from', claudeFamilies()]
  for (const order of [['alpha', 'beta'], ['beta', 'alpha']]) {
    for (const [first, last] of [order, [...order].reverse()]) {
      const p = plugin()
      const initial = bundleTree(p.dir)
      const alone = plugin()
      ok(alone.run(...args, last))
      ok(p.run(...args, order[0]))
      assert.deepEqual(claudeModules(p), ['../vendor/' + order[0] + '/hooks/' + order[0] + '-bundled.ts'])
      ok(p.run(...args, order[1]))
      assert.deepEqual(claudeModules(p), ['./register-polyfills.ts'])
      checkedAgain(p, args)
      ok(p.run(...args, '--remove', first))
      assert.deepEqual(bundleTree(p.dir), bundleTree(alone.dir))
      checkedAgain(p, args)
      ok(p.run(...args, '--remove', last))
      assert.deepEqual(bundleTree(p.dir), initial)
    }
  }
})

test('refreshing all Claude copies regenerates their imports and observer from the manifests', () => {
  const source = claudeFamilies()
  const p = plugin()
  ok(p.run('--from', source, 'alpha', 'beta'))
  const both = bundleTree(p.dir)
  writeClaudeFamily(source, 'alpha', { hooks: 'load', plugins: 'names', as: 'first' })
  ok(p.run('--from', source))
  const entry = p.read('hooks/register-polyfills.ts')
  assert.match(entry, /import \{ load as firstHooks, names as firstPlugins \}/)
  assert.match(entry, /firstHooks\(on\)[\s\S]*firstPlugins\(e\.plugins, inventory\)/)
  writeClaudeFamily(source, 'alpha')
  ok(p.run('--from', source))
  assert.deepEqual(bundleTree(p.dir), both)
})

test('an author’s Claude hooks module gets direct calls and a single shared observer', () => {
  const source = claudeFamilies()
  const file = 'hooks/author.ts'
  const owner = 'export function register(on) {}\n'
  const p = plugin({ [claude]: manifest, 'hooks/hooks.json': { modules: ['./author.ts'] }, [file]: owner })
  const args = ['--from', source]
  const output = ok(p.run(...args, 'alpha', 'beta'))
  assert.equal(p.read(file), owner)
  const imports = output.match(/^    import .*$/gm)
  const calls = output.match(/  alphaHooks\(on\)[\s\S]*?^  \}\)/m)[0]
  assert.equal(imports.length, 2)
  assert.match(calls, /betaHooks\(on\)[\s\S]*const inventory = \{\}[\s\S]*alphaPlugins\(e\.plugins, inventory\)[\s\S]*betaPlugins\(e\.plugins, inventory\)/)
  write(join(p.dir, file), imports.join('\n') + '\nexport function register(on) {\n' + calls + '\n}\n')
  assert.doesNotMatch(ok(p.run(...args)), /Left for you:/)
  const before = snapshot(p.dir)
  assert.match(ok(p.run(...args, '--remove', 'alpha')), /remove the import .* and the calls to alphaHooks and alphaPlugins/)
  assert.deepEqual(snapshot(p.dir), before)
})

test('Claude refuses a legacy copy beside any other copy before writing', () => {
  const source = claudeFamilies()
  const args = ['--from', source]
  writeClaudeFamily(source, 'alpha', { legacy: true })
  const error = /Refresh .*alpha copy \(version 1\.2\.3\).*from a source that has the newer copy.*Nothing was changed/
  for (const order of [['alpha', 'beta'], ['beta', 'alpha']]) {
    const p = plugin()
    fails(p, [...args, ...order], error)
    ok(p.run(...args, order[0]))
    fails(p, [...args, order[1]], error)
  }
  const p = plugin(ownerFiles['claude-code'], listing)
  ok(p.run(...args, 'alpha', 'apps'))
  assert.match(p.read('hooks/register-polyfills.ts'), /import \{ register as alpha \}/)
  assert.doesNotMatch(p.read('hooks/register-polyfills.ts'), /on\('engine\.\*'/)
  writeClaudeFamily(source, 'beta', { legacy: true })
  fails(p, [...args, 'beta'], /Refresh .*alpha copy \(version 1\.2\.3\).*beta copy \(version 1\.2\.3\).*newer copy/)
  writeClaudeFamily(source, 'alpha')
  writeClaudeFamily(source, 'beta')
  ok(p.run(...args, 'alpha', 'beta'))
  checkedAgain(p, args)
})

test('Claude requires both split hook exports to be identifiers', () => {
  const source = claudeFamilies()
  const file = resolve(source, '../../polyfills/beta/claude-code/bundle-manifest.json')
  const doc = json(file)
  const hook = doc.entry.claudeHook
  const p = plugin()
  for (const [key, value, error] of [
    ['hooks', undefined, /both hooks and plugins/], ['plugins', undefined, /both hooks and plugins/],
    ['hooks', 'some.hooks', /Invalid module identifier/], ['plugins', null, /Invalid module identifier/],
  ]) {
    write(file, { ...doc, entry: { claudeHook: { ...hook, [key]: value } } })
    fails(p, ['--from', source, 'alpha', 'beta'], error)
  }
})

test('Claude validates the generated static hooks for two bundled families', { skip: !onPath('claude') && 'no claude command on PATH' }, () => {
  const p = plugin()
  ok(p.run('--from', claudeFamilies(), 'alpha', 'beta'))
  const out = ok(hostRun('claude', ['plugin', 'validate', p.dir], p.dir))
  const hooks = out.match(/register-polyfills\.ts hooks: ([^\n]+)/)?.[1]
  assert.deepEqual(hooks?.match(/session\.end|session\.start|engine\.\*/g)?.sort(), ['engine.*', 'session.end', 'session.start'], out)
})

test('Hermes recognizes a generated register recorded by file hash when adding another family', () => {
  const args = ['--from', extraFamilies('hermes'), '--host', 'hermes']
  const p = plugin(ownerFiles.hermes)
  const initial = bundleTree(p.dir)
  ok(p.run(...args, 'alpha'))
  const stateFile = '.add-polyfill-hermes.json'
  const state = p.json(stateFile)
  const first = state.bundles.alpha
  const file = first.register.file
  delete first.register
  first.edits.push({ file, hash: sha256(p.read(file)) })
  write(join(p.dir, stateFile), state)
  assert.doesNotMatch(ok(p.run(...args, 'beta')), /include these lines/)
  assert.match(p.read(file), /def _register_bundled_alpha[\s\S]*def _register_bundled_beta/)
  checkedAgain(p, args)
  ok(p.run(...args, '--remove', 'all'))
  assert.deepEqual(bundleTree(p.dir), initial)
})

test('a second Pi bundle keeps the conventional resources after the first one is removed', () => {
  const args = ['--from', extraFamilies('pi'), '--host', 'pi']
  const files = { 'package.json': { ...manifest, files: ['extensions'], pi: {} }, 'extensions/owner.js': 'export default () => {}' }
  const p = plugin(files)
  const start = bundleTree(p.dir)
  ok(p.run(...args, 'alpha'))
  ok(p.run(...args, 'beta'))
  ok(p.run(...args, '--remove', 'alpha'))
  const alone = plugin(files)
  ok(alone.run(...args, 'beta'))
  assert.deepEqual(bundleTree(p.dir), bundleTree(alone.dir))
  checkedAgain(p, args)
  ok(p.run(...args, '--remove', 'all'))
  assert.deepEqual(bundleTree(p.dir), start)
})

const canDriveTerminal = process.platform !== 'win32' && spawnSync('python3', ['--version']).status === 0
const hostQuestion = 'Is this plugin also for any of these hosts?'
const formQuestion = "Which polyfills does your plugin's MCP server use?"
const originQuestion = 'Enter origins separated by spaces'
const registryQuestion = 'Enter registries separated by spaces'
const confirmQuestion = 'Proceed? (Y/n)'
const promptText = /Is this plugin also|Which polyfills does your plugin|Enter (origins|registries) separated|Proceed\?/
// plugin.json does not say which host it is for, so the guide asks about Copilot CLI.
const guidePlugin = () => plugin({ [claude]: manifest, [codex]: manifest, 'plugin.json': manifest, '.mcp.json': mcp({ clock: stdio }) })
// The tests run from an agent's shell too. Its markers are cleared so the guide can start.
const noAgent = { AI_AGENT: '', CLAUDECODE: '', CODEX_SANDBOX: '', CURSOR_AGENT: '', GEMINI_CLI: '' }
function terminalRun(p, args, steps, env = {}, script = SCRIPT) {
  const run = spawnSync('python3', [join(HERE, 'cli-terminal.py'), process.execPath, script, ...args],
    { cwd: p.dir, input: JSON.stringify(steps), encoding: 'utf8', env: { ...process.env, ...noAgent, CI: '', TERM: 'dumb', ...env } })
  const result = JSON.parse(ok(run))
  assert.equal(result.restored, true, result.output)
  return result
}

test('the guide and its printed command produce the same files as naming the selected polyfills', { skip: !canDriveTerminal }, () => {
  const [guided, flags, replay] = Array.from({ length: 3 }, guidePlugin)
  const args = ['--from', REPO]
  const origin = 'https://cards.example'
  const run = terminalRun(guided, args, [[hostQuestion, '\r'], [formQuestion, ['events', 'server-cards', 'files']],
    [originQuestion, 'http://not-secure.example\r'], [originQuestion, origin + '\r'], [confirmQuestion, '\r']])
  assert.equal(run.status, 0, run.output)
  assert.match(run.output, /needs an absolute HTTPS URL/)
  assert.match(run.output, /Can bundle: .*events/)
  assert.match(run.output, /Can only offer:/)
  assert.match(run.output, /No polyfill needed for skills:/)
  assert.match(run.output, /server-cards \(Claude Code, Codex\)/)
  assert.match(run.output, /\[x\] files \(Codex\)/)
  assert.doesNotMatch(run.output, /files \([^)]*Claude Code|\x1b/)
  // The script is outside the plugin's folder, so the command names it where it is.
  const cmd = run.output.match(/To run this again without questions:\n([^\n]+)/)?.[1]
  assert.ok(cmd.startsWith('node ' + realpathSync(SCRIPT) + " 'events@claude-code,codex' "), cmd)
  ok(flags.run(...args, 'events', 'server-cards', 'files', '--origin', origin))
  ok(spawnSync('sh', ['-c', cmd], { cwd: replay.dir, encoding: 'utf8' }))
  assert.deepEqual(bundleTree(guided.dir), bundleTree(flags.dir))
  assert.deepEqual(bundleTree(replay.dir), bundleTree(flags.dir))
})

test('selecting all available families on first setup includes Files', { skip: !canDriveTerminal }, () => {
  const p = plugin(ownerFiles.codex)
  const run = terminalRun(p, ['--from', REPO], [[formQuestion, 'a\r'],
    [originQuestion, '\r'], [registryQuestion, '\r'], [confirmQuestion, '\r']])
  assert.equal(run.status, 0, run.output)
  assert.match(run.output, /\[x\] files \(Codex\)/)
  assert.equal(p.json('lib/files/.add-polyfill-files.json').extension, 'files')
})

for (const [where, steps] of [
  ['extra hosts', [[hostQuestion, '\x03']]],
  ['polyfills', [[hostQuestion, '\r'], [formQuestion, '\x1b']]],
  ['origins', [[hostQuestion, '\r'], [formQuestion, ['events', 'server-cards']], [originQuestion, '\x04']]],
  ['registries', [[hostQuestion, '\r'], [formQuestion, ['ard']], [originQuestion, '\r'], [registryQuestion, '\x03']]],
  ['confirmation', [[hostQuestion, '\r'], [formQuestion, ['events', 'server-cards']], [originQuestion, '\r'], [confirmQuestion, '\x1b']]],
]) test('cancelling at ' + where + ' restores the terminal and leaves the plugin alone', { skip: !canDriveTerminal }, () => {
  const p = guidePlugin()
  const before = snapshot(p.dir)
  const run = terminalRun(p, ['add', '--from', REPO], steps)
  assert.equal(run.status, 130, run.output)
  assert.equal(run.output.match(/Nothing was changed\./g)?.length, 1)
  assert.deepEqual(snapshot(p.dir), before)
})

test('declining after selecting another host leaves the plugin alone', { skip: !canDriveTerminal }, () => {
  const p = plugin({ [claude]: manifest, 'plugin.json': manifest })
  const before = snapshot(p.dir)
  const run = terminalRun(p, ['add', '--from', REPO], [[hostQuestion, ' \r'], [formQuestion, 'aak\x1b[B \r'], [confirmQuestion, 'n\r']])
  assert.equal(run.status, 0, run.output)
  assert.match(run.output, /This run will set up:\n  events \(Claude Code, Copilot CLI\)\nTo run this again/)
  assert.match(run.output, /Nothing was changed/)
  assert.deepEqual(snapshot(p.dir), before)
})

test('terminal colours follow NO_COLOR and TERM', { skip: !canDriveTerminal }, () => {
  const p = guidePlugin()
  // A menu is drawn over itself after a key unless the terminal is dumb. NO_COLOR removes the colour and nothing else.
  for (const [env, colour, redraw] of [[{ TERM: 'xterm', NO_COLOR: undefined }, true, true],
    [{ TERM: 'xterm', NO_COLOR: '1' }, false, true], [{ TERM: 'dumb', NO_COLOR: undefined }, false, false]]) {
    const run = terminalRun(p, ['add', '--from', REPO], [['Copilot CLI (plugin.json)', 'j'], ['> [ ] ', '\x03']], env)
    assert.equal(run.status, 130)
    assert.equal(run.output.includes('\x1b[36m'), colour)
    assert.equal(run.output.includes('\x1b[0J'), redraw)
  }
})

test('a nameless add without a terminal gives the command even on a configured plugin', () => {
  const p = guidePlugin()
  for (const configured of [false, true]) {
    if (configured) ok(p.run('events'))
    const before = snapshot(p.dir)
    const run = spawnSync(process.execPath, [SCRIPT, 'add', '--from', REPO], { cwd: p.dir, encoding: 'utf8', timeout: 3000 })
    assert.equal(run.status, 1)
    assert.match(run.stderr, /node add-polyfill\.cjs events/)
    assert.doesNotMatch(run.stdout + run.stderr, promptText)
    assert.deepEqual(snapshot(p.dir), before)
  }
})

test('CI, --no-input, named polyfills and refresh never ask at a terminal', { skip: !canDriveTerminal }, () => {
  const p = guidePlugin()
  const before = snapshot(p.dir)
  for (const [args, env] of [[['add'], { CI: '1' }], [['add', '--no-input'], {}], [[], { CI: '1' }], [['--no-input'], {}], [['update'], {}],
    [['add'], { AI_AGENT: 'some-agent' }], [[], { CLAUDECODE: '1' }], [['add'], { CURSOR_AGENT: '1' }]]) {
    const run = terminalRun(p, [...args, '--from', REPO], [], env)
    assert.equal(run.status, 1, run.output)
    assert.doesNotMatch(run.output, promptText)
    assert.match(run.output, /node add-polyfill\.cjs events/)
    assert.deepEqual(snapshot(p.dir), before)
  }
  for (const args of [['add', 'events'], [], ['update'], ['check'], ['list']]) {
    const run = terminalRun(p, [...args, '--from', REPO], [])
    assert.equal(run.status, 0, run.output)
    assert.doesNotMatch(run.output, promptText)
  }
  const kept = snapshot(p.dir)
  const add = terminalRun(p, ['add', '--from', REPO], [[hostQuestion, '\x03']])
  assert.equal(add.status, 130)
  assert.deepEqual(snapshot(p.dir), kept)
})

test('the guide uses saved lists and accepts an empty list on first setup', { skip: !canDriveTerminal }, () => {
  const p = guidePlugin()
  const args = ['add', '--host', 'claude-code', '--from', REPO]
  const empty = terminalRun(p, args, [[formQuestion, ['server-cards']], [originQuestion, '\r'], [confirmQuestion, 'y\r']])
  assert.equal(empty.status, 0, empty.output)
  assert.match(empty.output, /Add an entry to origins/)
  ok(p.run('--from', REPO, 'server-cards@claude-code', '--origin', 'https://cards.example'))
  const existing = terminalRun(p, args, [[formQuestion, ['server-cards']], [confirmQuestion, '\r']])
  assert.equal(existing.status, 0, existing.output)
  assert.doesNotMatch(existing.output, /Enter origins/)
})

test('the guide asks only about hosts whose file is here, and a first bare run asks in a folder that needs a host named', { skip: !canDriveTerminal }, () => {
  const alone = plugin()
  const none = terminalRun(alone, ['add', '--from', REPO], [[formQuestion, '\x03']])
  assert.equal(none.status, 130)
  assert.doesNotMatch(none.output, /Is this plugin also/)

  const opencode = plugin({ 'package.json': { name: 'acme-deploys', version: '1.0.0' } })
  const before = snapshot(opencode.dir)
  const outside = spawnSync(process.execPath, [SCRIPT, '--from', REPO], { cwd: opencode.dir, encoding: 'utf8' })
  assert.equal(outside.status, 1)
  assert.match(outside.stderr, /Use --host opencode/)
  // The script is in the plugin's folder here, so the command names it alone.
  const copy = join(opencode.dir, 'add-polyfill.cjs')
  write(copy, read(SCRIPT))
  const asked = terminalRun(opencode, ['--from', REPO], [[hostQuestion, ' \r'], [formQuestion, ['events']], [confirmQuestion, 'n\r']], {}, copy)
  assert.equal(asked.status, 0, asked.output)
  assert.match(asked.output, /> \[ \] OpenCode \(package\.json\)\n(?!  \[)/)
  assert.match(asked.output, /To run this again without questions:\nnode add-polyfill\.cjs events@opencode --from /)
  rmSync(copy)
  assert.deepEqual(snapshot(opencode.dir), before)
})

test('a command printed as an example keeps where the run works and drops what another polyfill would refuse', () => {
  const p = plugin()
  for (const extra of [['--registry', 'https://registry.example'], ['--ask=ard'], ['--origin', 'https://cards.example', '--no-combine']]) {
    const absent = spawnSync(process.execPath, [SCRIPT, 'add', '--plugin', p.dir, '--from', REPO, '--host', 'claude-code', ...extra], { encoding: 'utf8' })
    assert.equal(absent.status, 1)
    const cmd = absent.stderr.match(/for example:\n\n    ([^\n]+)/)?.[1]
    assert.equal(cmd, `node add-polyfill.cjs events --plugin ${p.dir} --from ${REPO} --host claude-code`)
    assert.match(ok(spawnSync(process.execPath, [SCRIPT, ...cmd.split(' ').slice(2)], { encoding: 'utf8' })), /Claude Code: events bundled/)
  }
})

test('a printed command is quoted for the shells of its platform', () => {
  const preload = join(mkdtempSync(join(scratch, 'platform-')), 'windows.cjs')
  write(preload, "Object.defineProperty(process, 'platform', { value: 'win32' })\n")
  const printed = (args, windows) => spawnSync(process.execPath, [...(windows ? ['--require', preload] : []), SCRIPT, 'add', ...args], { encoding: 'utf8' })
    .stderr.match(/for example:\n\n    ([^\n]+)/)?.[1]
  assert.equal(printed(['--plugin', "My Plugins/it's"], false), `node add-polyfill.cjs events --plugin 'My Plugins/it'\\''s'`)
  assert.equal(printed(['--plugin', 'C:\\My Plugins\\demo'], true), 'node add-polyfill.cjs events --plugin "C:\\My Plugins\\demo"')
  assert.equal(printed(['--plugin', 'C:\\Plugins\\demo', '--host', 'codex,pi'], true), 'node add-polyfill.cjs events --plugin C:\\Plugins\\demo --host "codex,pi"')
})

test('verbs reject conflicting operations before changing files', () => {
  const p = plugin()
  const start = snapshot(p.dir)
  for (const args of [['add', '--remove', 'events'], ['add', '--list'], ['remove', '--list', 'events'],
    ['list', '--check'], ['list', '--offer'], ['remove', 'events', '--ask'], ['check', '--list'], ['update', '--remove', 'events'], ['update', 'events'],
    ['help', '--remove'], ['version', '--check'], ['add', '--no-ref', '--ref', 'v1', 'events']]) {
    const run = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: p.dir, encoding: 'utf8' })
    assert.equal(run.status, 1, args.join(' '))
    assert.match(run.stderr, /Conflicting options/)
  }
  assert.deepEqual(snapshot(p.dir), start)
})

test('a standalone script and stdin ignore an unrelated package for version and default ref', () => {
  const p = plugin({ 'package.json': { name: 'someone-else', version: '4.0.0', setupRef: 'unrelated' } })
  const file = join(p.dir, 'add-polyfill.cjs')
  write(file, read(SCRIPT))
  for (const arg of ['version', '--version']) {
    for (const script of ['-', file]) {
      const run = spawnSync(process.execPath, [script, arg], { cwd: p.dir, input: read(SCRIPT), encoding: 'utf8' })
      assert.match(ok(run), /not installed from npm/)
    }
  }
  assert.equal(ok(spawnSync(process.execPath, [SCRIPT, '--version'], { encoding: 'utf8' })).trim(), json(join(EXAMPLES, 'package.json')).version)
})

test('the package ships the repository licence', () => {
  assert.deepEqual(readFileSync(join(EXAMPLES, 'LICENSE')), readFileSync(join(REPO, 'LICENSE')))
})

const npmAvailable = spawnSync('npm', ['--version'], { shell: process.platform === 'win32',
  env: { ...process.env, npm_config_cache: join(scratch, 'npm-cache'), npm_config_update_notifier: 'false' } }).status === 0
test('npm packs the four CLI files and its installed bin uses the local checkout and release refs', { skip: !npmAvailable }, () => {
  const dir = mkdtempSync(join(scratch, 'npm-'))
  const env = { ...process.env, npm_config_cache: join(dir, 'cache'), npm_config_update_notifier: 'false', npm_config_offline: 'true', npm_command: '' }
  const npm = (args, cwd) => ok(spawnSync('npm', args, { cwd, env, encoding: 'utf8', shell: process.platform === 'win32' }))
  const [pack] = JSON.parse(npm(['pack', '--dry-run', '--json'], EXAMPLES))
  assert.deepEqual(pack.files.map(file => file.path).sort(), ['LICENSE', 'README.md', 'add-polyfill.cjs', 'package.json'])
  const [tarball] = JSON.parse(npm(['pack', '--json', '--pack-destination', dir], EXAMPLES))
  npm(['install', '--ignore-scripts', '--no-audit', '--no-fund', './' + tarball.filename], dir)
  const bin = join(dir, 'node_modules/.bin/agentpolyfill')
  const pkgFile = join(dir, 'node_modules/agentpolyfill/package.json')
  const packed = json(pkgFile)
  assert.equal(packed.setupRef, undefined)
  assert.ok(npm(['exec', '--', 'agentpolyfill', 'help'], dir).startsWith('Usage: npx agentpolyfill <command>'))
  const p = plugin()
  const run = (args, extraEnv = {}) => spawnSync(bin, args, { cwd: p.dir, env: { ...env, ...extraEnv }, encoding: 'utf8', shell: process.platform === 'win32' })
  const local = ['--from', REPO]
  const auto = plugin({ [codex]: manifest, '.mcp.json': mcp({ feed: autoServer('events') }) })
  assert.match(ok(run(['add', '--auto', '--probe', '--plugin', auto.dir, ...local])), /events bundled/)
  const source = plugin({ [codex]: manifest, '.mcp.json': mcp({ clock: sourceCommand('./clock.mjs') }),
    'clock.mjs': read(join(EXAMPLES, 'codex/server.mjs')) })
  assert.match(ok(run(['add', '--source-only', '--plugin', source.dir, ...local])), /clock uses events \(\S+clock\.mjs\)/)
  assert.match(ok(run(['list', ...local])), /Can bundle: .*events/)
  const before = contents(p.dir)
  assert.match(ok(run(['add', 'events', ...local])), /events bundled/)
  assert.match(ok(run(['remove', 'events', ...local])), /events removed/)
  assert.deepEqual(contents(p.dir), before)
  for (const [npm_command, executable] of [['exec', 'npx agentpolyfill'], ['', 'agentpolyfill']]) {
    assert.ok(ok(run(['help'], { npm_command })).startsWith('Usage: ' + executable + ' <command>'))
    const help = ok(run(['help', '--all'], { npm_command }))
    assert.ok(help.startsWith('Usage: ' + executable + ' add '))
    assert.ok(help.includes(executable + ' remove <polyfill>'))
    assert.ok(help.includes(executable + ' list'))
    assert.match(help, /--no-input/)
    const absent = run(['add'], { npm_command })
    assert.equal(absent.status, 1)
    assert.ok(absent.stderr.includes(executable + ' add events'))
    assert.match(ok(run(['--version'])).trim(), /^\d+\.\d+\.\d+/)
  }
  const needsOrigin = ok(run(['add', 'server-cards', ...local], { npm_command: 'exec' }))
  assert.match(needsOrigin, /npx agentpolyfill add server-cards@claude-code --origin/)
  ok(run(['remove', 'all', ...local]))
  if (canDriveTerminal) {
    // The guide writes its command for where the package is: a release npx fetched, or a dependency of the project.
    const steps = [[formQuestion, ['events']], [confirmQuestion, 'n\r']]
    const asking = { ...env, ...noAgent, CI: '' }
    const fetched = terminalRun(p, ['add', ...local], steps, { ...asking, npm_command: 'exec' }, bin)
    assert.ok(fetched.output.includes('without questions:\nnpx agentpolyfill@' + packed.version + ' add events@claude-code --from '), fetched.output)
    const inside = { dir: join(dir, 'plugin') }
    write(join(inside.dir, claude), manifest)
    const dependency = terminalRun(inside, ['add', ...local], steps, asking, bin)
    assert.ok(dependency.output.includes('without questions:\nnpx agentpolyfill add events@claude-code --from '), dependency.output)
  }

  const preload = join(dir, 'fetch.cjs')
  const urls = join(dir, 'urls')
  write(preload, `global.fetch = async url => {
    require('node:fs').appendFileSync(${JSON.stringify(urls)}, url + '\\n')
    if (process.env.REFUSE) throw Error('refused')
    return new Response('// offer-polyfill.ts: local fixture\\n')
  }`)
  const offline = { NODE_OPTIONS: '--require ' + JSON.stringify(preload) }
  const tag = 'cli-v' + packed.version
  for (const setupRef of ['../invalid', '.', 'tags/./v1']) {
    write(pkgFile, { ...packed, setupRef })
    assert.match(run(['add', '--offer', 'events'], { ...offline, REFUSE: '1' }).stderr, /\/AgentPolyfill\/main\//)
  }
  write(pkgFile, { ...packed, setupRef: tag })
  const refused = run(['add', '--offer', 'events'], { ...offline, REFUSE: '1' })
  assert.equal(refused.status, 1)
  assert.ok(refused.stderr.includes('/AgentPolyfill/' + tag + '/examples/plugin-with-polyfill/'))
  for (const [args, ref, pin] of [
    [['add', '--offer', 'events'], tag, undefined],
    [['update', '--offer', '--ref', 'branch/v2'], 'branch/v2', 'branch/v2'],
    [['update', '--offer'], 'branch/v2', 'branch/v2'],
    [['update', '--offer', '--ref', 'main'], 'main', 'main'],
    [['update', '--offer'], 'main', 'main'],
    [['update', '--offer', '--no-ref'], tag, undefined],
  ]) {
    writeFileSync(urls, '')
    const out = ok(run(args, offline))
    const reads = read(urls).trim().split('\n')
    assert.ok(reads.every(url => url.startsWith('https://raw.githubusercontent.com/idosal/AgentPolyfill/' + ref + '/')), reads.join('\n'))
    assert.ok(out.includes('The files come from AgentPolyfill at ' + ref))
    assert.equal(out.includes('default for this package'), pin === undefined)
    assert.equal(p.json('.claude-plugin/.add-polyfill.json').ref, pin)
  }
  ok(run(['update', '--ref', 'other', '--offer'], offline))
  // A Windows shim starts the installed file by its own name. It is the same command there.
  const direct = args => ok(spawnSync(process.execPath, [join(dir, 'node_modules/agentpolyfill/add-polyfill.cjs'), ...args],
    { cwd: p.dir, env: { ...env, ...offline }, encoding: 'utf8' }))
  direct(['--ref', 'main', '--offer'])
  assert.equal(p.json('.claude-plugin/.add-polyfill.json').ref, 'main')
  assert.ok(direct(['help']).startsWith('Usage: agentpolyfill <command>'))
  // The same standalone file falls back to main and clears either spelling of a pin.
  const standalone = join(dir, 'standalone.cjs')
  write(standalone, read(SCRIPT))
  for (const clear of [['--no-ref'], ['--ref', 'main']]) {
    for (const options of [['--ref', 'other'], clear]) {
      writeFileSync(urls, '')
      ok(spawnSync(process.execPath, [standalone, '--offer', ...options], { cwd: p.dir, env: { ...env, ...offline }, encoding: 'utf8' }))
      const ref = options === clear ? 'main' : 'other'
      assert.ok(read(urls).includes('/AgentPolyfill/' + ref + '/'))
      assert.equal(p.json('.claude-plugin/.add-polyfill.json').ref, options === clear ? undefined : 'other')
    }
  }
})

const autoServer = (mode, ...args) => ({ command: process.execPath, args: [join(HERE, 'auto-server.mjs'), mode, ...args], cwd: '.' })
const autoArgs = ['--from', REPO, '--auto']
const probeArgs = [...autoArgs, '--probe']

const sourceCommand = (entry, ...args) => ({ command: 'node', cwd: '.', args: [entry, ...args] })
const sourceArgs = ['--from', REPO, '--source-only']

test('--auto reads actual clock and report server code without launching either publisher', () => {
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({
    clock: sourceCommand('./clock.mjs'), jobs: sourceCommand('./jobs.mjs', 'job-started')
  }), 'clock.mjs': "import { writeFileSync } from 'node:fs'\nwriteFileSync('clock-started', '')\n" + read(join(EXAMPLES, 'codex/server.mjs')),
    'jobs.mjs': read(join(HERE, 'report-server.mjs')) })
  fails(p, [...autoArgs, '--check'], /clock uses events \(clock\.mjs\)/)
  const ran = p.run(...autoArgs)
  assert.match(ok(ran), /jobs uses apps, files and tasks \(jobs\.mjs\)/)
  assert.doesNotMatch(ran.stderr + ran.stdout, /It starts|do not say|private-signature/)
  const records = p.json('.codex-plugin/.add-polyfill.json').bundles
  assert.deepEqual(Object.keys(records).sort(), ['events', 'files', 'tasks'])
  for (const form of Object.keys(records)) {
    const file = 'lib/' + form + '/bundle.json'
    if (existsSync(join(p.dir, file))) assert.equal(p.json(file).skipServers, undefined)
  }
  again(p, ...autoArgs)
  ok(p.run(...sourceArgs, '--check'))
  assert.equal(existsSync(join(p.dir, 'job-started')), false)
  assert.equal(existsSync(join(p.dir, 'clock-started')), false)
  // An explicit probe or removal decision still requires a live inventory.
  ok(p.run(...probeArgs))
  assert.equal(read(join(p.dir, 'job-started')), 'server/discover\n')
  assert.equal(existsSync(join(p.dir, 'clock-started')), true)
  assert.deepEqual(p.json('lib/events/bundle.json').skipServers, ['jobs'])
  ok(p.run(...probeArgs, '--prune'))
  assert.equal(read(join(p.dir, 'job-started')), 'server/discover\n'.repeat(2))
})

test('--auto leaves a server it cannot read for --probe, which isolates exclusions', () => {
  const log = join(scratch, 'request-log')
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({
    reports: sourceCommand('./report.mjs', 'source-started'),
    feed: sourceCommand('./dynamic.mjs', 'events', log)
  }), 'report.mjs': read(join(HERE, 'report-server.mjs')), 'dynamic.mjs': read(join(HERE, 'auto-server.mjs')) })
  const ran = p.run(...autoArgs)
  assert.match(ok(ran), /reports uses apps, files and tasks \(report\.mjs\)/)
  assert.match(ran.stdout, /feed: dynamic\.mjs uses apps only in some cases/)
  assert.equal(existsSync(log), false)
  assert.equal(existsSync(join(p.dir, 'source-started')), false)
  assert.equal(p.existing('lib/tasks/bundle.json')?.skipServers, undefined)
  assert.match(ok(p.run(...probeArgs)), /feed uses events \(from its answer\)/)
  assert.equal(read(log), 'server/discover\n')
  assert.deepEqual(p.json('lib/tasks/bundle.json').skipServers, ['feed'])
  assert.deepEqual(p.json('lib/events/bundle.json').skipServers, ['reports'])
  // A run that reads files only keeps what the servers ruled out, until the code says otherwise.
  const hint = p.json('lib/events/bundle.json')
  again(p, ...autoArgs)
  assert.deepEqual(p.json('lib/events/bundle.json'), hint)
  write(join(p.dir, 'report.mjs'), "server.registerCapabilities({ extensions: { 'io.modelcontextprotocol/events': {} } })")
  assert.match(ok(p.run(...autoArgs)), /reports uses events \(report\.mjs\)/)
  assert.equal(p.existing('lib/events/bundle.json')?.skipServers, undefined)
  assert.deepEqual(Object.keys(p.json('.codex-plugin/.add-polyfill.json').bundles).sort(), ['events', 'files', 'tasks'])
  assert.equal(read(log), 'server/discover\n')
})

test('--source-only follows local TS constants, root variables and SDK aliases and checks dependencies offline', () => {
  const server = { command: 'tsx', args: ['${CLAUDE_PLUGIN_ROOT}/src/server.ts', '--key', '${SECRET_TOKEN}'], env_vars: ['SECRET_TOKEN'] }
  const args = [...sourceArgs, '--probe-config', 'dev.json']
  const p = plugin({ ...ownerFiles.pi, 'dev.json': mcp({ demo: server }),
    'src/info.ts': "const prefix = 'io.modelcontextprotocol/'\nexport const features = { [prefix + 'events']: {} } as const\n",
    'src/server.ts': [
      "import { registerAppTool as attach } from '@modelcontextprotocol/ext-apps/server'",
      "import { features as extensions } from './info.js'",
      "const ui: AppMeta = { resourceUri: 'ui://demo/main' }",
      "const server = new McpServer({ name: 'demo', version: '1' }, { capabilities: { extensions } })",
      "attach(server, 'demo', { _meta: { ui } }, async () => ({}))"
    ].join('\n') })
  const ran = p.run(...args)
  assert.match(ok(ran), /demo uses apps and events \(src\/server\.ts\)/)
  assert.doesNotMatch(ran.stderr + ran.stdout, /SECRET_TOKEN|do not say/)
  assert.doesNotMatch(p.read('.add-polyfill-pi.json'), /SECRET_TOKEN|ui:\/\/demo/)
  again(p, ...args)
  ok(p.run('--from', REPO, '--check'))
  write(join(p.dir, 'src/info.ts'), 'export const features = {}')
  hintsOutOfDate(p)
  const update = p.run(...args)
  assert.match(ok(update), /demo uses apps \(src\/server\.ts\)/)
  assert.match(update.stdout, /Pi: kept events, which was not found in your servers' code\. To take it out, run:\n\n    node add-polyfill\.cjs --remove events@pi\n/)
  assert.ok(p.json('.add-polyfill-pi.json').bundles.events)
})

test('--source-only notices an import that appears after the first scan and rejects unresolved entry paths', () => {
  const server = sourceCommand('./index.mjs')
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ server, unknown: sourceCommand('${CMD}', './other.mjs') }),
    'index.mjs': "import './extra.mjs'\nserver.registerCapabilities({ extensions: { 'io.modelcontextprotocol/events': {} } })",
    'other.mjs': "server.registerCapabilities({ extensions: { 'io.modelcontextprotocol/files': {} } })" })
  const first = p.run(...sourceArgs)
  assert.match(ok(first), /server uses events \(index\.mjs\)/)
  assert.match(first.stdout, /server: it may use more, because its code loads extra\.mjs, which --auto could not read/)
  assert.match(first.stdout, /unknown: the app fills in part of its command/)
  assert.doesNotMatch(first.stdout, /files bundled/)
  ok(p.run('--from', REPO, '--check'))
  write(join(p.dir, 'extra.mjs'), "server.registerCapabilities({ extensions: { 'io.modelcontextprotocol/tasks': {} } })")
  hintsOutOfDate(p)
  assert.match(ok(p.run(...sourceArgs)), /server uses events and tasks \(index\.mjs\)/)
})

test('--source-only reads model-visible Apps and server extensions from a Pi development declaration', () => {
  const p = plugin({ ...ownerFiles.pi, 'dev.json': mcp({
    sdk: sourceCommand('./server.cjs'), jobs: sourceCommand('./report.mjs', 'must-not-run')
  }), 'report.mjs': read(join(HERE, 'report-server.mjs')),
    'server.cjs': [
      "const extensions = { 'io.modelcontextprotocol/skills': {}, 'io.modelcontextprotocol/events': {} }",
      'server.registerCapabilities({ resources: {}, extensions })',
      "server.registerTool('view', { _meta: { 'ui/resourceUri': 'ui://example/legacy' } }, handler)"
    ].join('\n') })
  const ran = p.run(...sourceArgs, '--probe-config', 'dev.json')
  assert.match(ok(ran), /sdk uses apps, events and skills \(server\.cjs\)/)
  assert.match(ran.stdout, /jobs uses apps, files and tasks \(report\.mjs\)/)
  assert.match(ran.stdout, /apps bundled/)
  assert.equal(existsSync(join(p.dir, 'must-not-run')), false)
})

test('--source-only ignores decoys, app-only tools, invalid capabilities, disabled and external code', () => {
  const outside = join(scratch, 'outside.mjs')
  const app = "registerAppTool(server, 'chart', { _meta: { ui: { resourceUri: 'ui://example/chart' } } }, handler)"
  write(outside, app)
  const p = plugin({ ...ownerFiles.pi, 'dev.json': mcp({
    data: sourceCommand('./decoy.mjs', './sample.mjs'),
    disabled: { ...sourceCommand('./sample.mjs'), disabled: true },
    remote: { url: 'https://example.invalid/mcp' },
    external: sourceCommand(outside),
    linked: sourceCommand('./linked.mjs'),
    launcher: { command: 'node', args: ['-e', 'process.exit(1)', './sample.mjs'] },
    tooBig: sourceCommand('./large.mjs'),
    imported: sourceCommand('./import.mjs')
  }), 'sample.mjs': app, 'large.mjs': app + '\n' + ' '.repeat(1024 * 1024),
    'import.mjs': "import '../outside.mjs'",
    'decoy.mjs': [
      '// ' + app, '/* ' + app + ' */', 'const doc = ' + JSON.stringify(app),
      'const sample = ' + String.fromCharCode(96) + app + String.fromCharCode(96),
      "const fake = /registerAppTool(server, 'chart', {}, handler)/",
      "const clientCapabilities = { extensions: { 'io.modelcontextprotocol/tasks': {} } }",
      "if (false) { " + app + " }",
      "if (false) server.registerCapabilities({ extensions: { 'io.modelcontextprotocol/events': {} } })",
      "client.registerCapabilities({ extensions: { 'io.modelcontextprotocol/tasks': {} } })",
      "registerAppTool(server, 'unrelated', {}, handler)",
      "switch (fixture) { case 'tools/list': return { tools: [{_meta:{ui:{resourceUri:'ui://x'}}}] } }",
      "server.registerTool('hide', { _meta: { ui: { resourceUri: 'ui://demo/hide', visibility: ['app'] } } }, handler)",
      "server.registerCapabilities({ extensions: { 'io.modelcontextprotocol/skills': {}, 'io.modelcontextprotocol/files': { revision: 'old' } } })"
    ].join('\n') })
  symlinkSync(outside, join(p.dir, 'linked.mjs'))
  const ran = fails(p, [...sourceArgs, '--probe-config', 'dev.json'], /No polyfill was chosen/)
  assert.doesNotMatch(ran.stdout, / uses /)
  assert.match(ran.stderr, /data: decoy\.mjs uses apps and events only in some cases/)
  assert.match(ran.stderr, /disabled: the plugin turns it off/)
  assert.match(ran.stderr, /linked: linked\.mjs is a link, which --auto does not follow/)
  // The app in a file that no server runs is named only as a possible match for the address.
  assert.match(ran.stderr, /\nsample\.mjs uses apps\. If that is the code at that address, name what it uses\.\n/)
})

test('--auto probes mutated declarations and trusts a complete live reply over the initial literal', () => {
  const log = join(scratch, 'mutated')
  const source = read(join(EXAMPLES, 'codex/server.mjs'))
    .replace("const revision =", "if (process.argv[2]) capabilities.extensions = { 'io.modelcontextprotocol/tasks': {} }\nconst revision =")
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ jobs: sourceCommand('./jobs.mjs', log) }),
    'jobs.mjs': "import { appendFileSync } from 'node:fs'\nappendFileSync(process.argv[2], 'start')\n" + source })
  const ran = p.run(...probeArgs)
  assert.match(ok(ran), /jobs uses tasks \(from its answer\)/)
  assert.doesNotMatch(ran.stdout, /events bundled/)
  assert.equal(read(log), 'start')
})

test('--source-only never starts a process or contacts an HTTP server, including during a partial preview', () => {
  const started = join(scratch, 'started')
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({
    feed: autoServer('events', started), http: { url: 'http://127.0.0.1:9999/mcp' },
    local: sourceCommand('./report.mjs', started)
  }), 'report.mjs': read(join(HERE, 'report-server.mjs')),
    'deny.cjs': [
      "require('node:child_process').spawn = global.fetch = () => {",
      "  require('node:fs').writeFileSync(" + JSON.stringify(started) + ", 'executed')",
      "  throw Error('Unexpected MCP connection') }"
    ].join('\n') })
  for (const args of [['--prune'], ['--probe'], ['--offer'], ['--remove', 'events'], ['--capabilities', 'dev.json']]) {
    fails(p, [...sourceArgs, ...args], /Conflicting options/)
  }
  const original = snapshot(p.root)
  const ran = spawnSync(process.execPath, ['--require', './deny.cjs', SCRIPT, 'add', ...autoArgs, '--source-only', '--check'],
    { cwd: p.dir, encoding: 'utf8' })
  assert.equal(ran.status, 1)
  assert.match(ran.stdout, /local uses apps, files and tasks \(report\.mjs\)/)
  assert.match(ran.stdout, /http: the plugin has only its address, at 127\.0\.0\.1:9999/)
  assert.match(ran.stdout, /feed: \S+auto-server\.mjs could not be read/)
  assert.match(ran.stdout, /No server was started or contacted/)
  assert.deepEqual(snapshot(p.root), original)
  assert.equal(existsSync(started), false)
})

test('Codex adapts only tool-less Skills publishers, stays idempotent and restores the shared file', () => {
  const docs = { command: 'node', args: ['./feed.mjs', 'skills-only'], cwd: '.', env: { LABEL: 'private-literal' } }
  const tools = { ...docs, args: ['./feed.mjs', 'skills-tools'] }
  const disabled = { ...docs, enabled: false }
  const original = mcp({ docs, tools, disabled })
  const p = plugin({ [codex]: manifest, [claude]: manifest, '.mcp.json': original, 'feed.mjs': read(join(HERE, 'auto-server.mjs')) })
  const args = [...probeArgs, '--host', 'codex']
  const before = snapshot(p.root)
  assert.equal(p.run(...args, '--check').status, 1)
  assert.deepEqual(snapshot(p.root), before)
  assert.match(ok(p.run(...args)), /docs uses the Skills launcher/)
  const current = () => p.json('.codex-plugin/mcp-servers.json').mcpServers
  assert.deepEqual(current().docs, { ...docs, args: ['./lib/skills/stdio.mjs', 'node', ...docs.args] })
  assert.deepEqual(current().tools, tools)
  assert.deepEqual(current().disabled, disabled)
  assert.deepEqual(p.json('.mcp.json'), original)
  assert.doesNotMatch(p.read('.codex-plugin/.add-polyfill.json'), /private-literal/)
  again(p, ...args)
  assert.match(ok(p.run('--from', REPO, '--host', 'codex', '--check')), /Everything matches/)
  ok(p.run('--from', REPO, '--remove', 'skills@codex'))
  assert.deepEqual(p.json('.mcp.json'), original)
  assert.equal(existsSync(join(p.dir, '.codex-plugin/mcp-servers.json')), false)
  assert.equal(existsSync(join(p.dir, 'lib/skills/stdio.mjs')), false)
})

test('refreshing capability evidence unwraps an upgraded publisher and respects edited arguments', () => {
  const docs = { command: 'node', args: ['./feed.mjs', 'skills-only'], cwd: '.' }
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ docs, feed: autoServer('events') }), 'feed.mjs': read(join(HERE, 'auto-server.mjs')) })
  ok(p.run(...probeArgs))
  const config = p.json('.mcp.json')
  const entry = config.mcpServers.docs
  assert.equal(entry.args[0], './lib/skills/stdio.mjs')
  const hint = p.json('lib/events/bundle.json').autoDiscovery.byServer.find(([name]) => name === 'docs')
  assert.equal(hint[3], sha256(JSON.stringify(['docs', entry])))
  entry.args[3] = 'skills-tools'
  write(join(p.dir, '.mcp.json'), config)
  hintsOutOfDate(p)
  ok(p.run(...probeArgs))
  assert.deepEqual(p.json('.mcp.json').mcpServers.docs, { ...docs, args: ['./feed.mjs', 'skills-tools'] })
  again(p, ...probeArgs)
})

test('a probe override cannot wrap a different Codex publisher with the same name', () => {
  const actual = autoServer('empty')
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ docs: actual }), 'dev.json': mcp({ docs: autoServer('skills-only') }) })
  ok(p.run(...probeArgs, '--probe-config', 'dev.json'))
  assert.deepEqual(p.json('.mcp.json').mcpServers.docs, actual)
})

test('Codex Skills uses the declared working directory for a nested local publisher', () => {
  const docs = { command: 'node', args: ['./feed.mjs', 'skills-only'], cwd: './src' }
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ docs }), 'src/feed.mjs': read(join(HERE, 'auto-server.mjs')) })
  ok(p.run(...probeArgs))
  assert.deepEqual(p.json('.mcp.json').mcpServers.docs, { ...docs, args: ['../lib/skills/stdio.mjs', 'node', ...docs.args] })
  again(p, ...probeArgs)
  ok(p.run('--from', REPO, '--remove', 'skills@codex'))
  assert.deepEqual(p.json('.mcp.json').mcpServers.docs, docs)
})

test('--auto probes each launch once, keeps only supported bundles and never calls a tool', () => {
  const log = join(scratch, 'requests')
  const jobs = { command: process.execPath, cwd: '.', args: [join(HERE, 'report-server.mjs'), log] }
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ jobs, alias: jobs, clock: autoServer('empty') }) })
  const run = (...args) => spawnSync(process.execPath, [SCRIPT, 'add', ...probeArgs, ...args], { cwd: p.dir, encoding: 'utf8' })
  const start = snapshot(p.root)
  const preview = run('--check')
  assert.equal(preview.status, 1)
  assert.match(preview.stdout, /jobs uses files and tasks \(from its answer\)/)
  assert.deepEqual(snapshot(p.root), start)
  assert.match(ok(run()), /tasks bundled/)
  assert.deepEqual(Object.keys(p.json('.codex-plugin/.add-polyfill.json').bundles).sort(), ['files', 'tasks'])
  for (const form of ['tasks', 'files']) assert.deepEqual(p.json('lib/' + form + '/bundle.json').skipServers, ['clock'])
  const installed = snapshot(p.root)
  const next = run('--check')
  assert.doesNotMatch(ok(next), /Codex \/ acme-deploys-/)
  assert.deepEqual(snapshot(p.root), installed)
  assert.equal(read(log), 'server/discover\n'.repeat(3))
})

test('--auto leaves incomplete and dynamic servers discoverable, clearing old exclusions', () => {
  const log = join(scratch, 'must-not-run')
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ feed: autoServer('events'), clock: autoServer('empty') }) })
  ok(p.run(...probeArgs))
  const settings = () => p.json('lib/events/bundle.json')
  assert.deepEqual(settings().skipServers, ['clock'])
  const declared = p.json('.mcp.json')
  Object.assign(declared.mcpServers, {
    clock: autoServer('dynamic'), bad: autoServer('broken'), loop: autoServer('loop'), noisy: autoServer('oversize'),
    absent: { command: 'missing-server-0000' }, failed: autoServer('alarm', 'sensitive-argument'),
    token: { ...autoServer('empty', log), env: { KEY: '${SECRET}' } },
    remote: { ...autoServer('empty', log), url: 'https://example.org/sensitive-url' },
    offline: { ...autoServer('empty', log), disabled: true }, other: autoServer('empty'),
  })
  write(join(p.dir, '.mcp.json'), declared)
  const ran = p.run(...probeArgs)
  assert.doesNotMatch(ok(ran) + ran.stderr, /sensitive-/)
  assert.match(ran.stdout, /What your servers did not say:/)
  assert.match(ran.stdout, /failed: it did not answer as an MCP server when it was started\./)
  assert.match(ran.stdout, /token: this command cannot ask it/)
  assert.deepEqual(settings().skipServers, ['other'])
  assert.equal(existsSync(log), false)
})

test('--auto uses positive signals from a changing catalog without excluding the server from other families', () => {
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ changing: autoServer('dynamic'), clock: autoServer('empty') }) })
  const ran = p.run(...probeArgs)
  assert.match(ok(ran), /events bundled/)
  assert.match(ran.stdout, /changing: its tools can change while it runs/)
  ok(p.run(...probeArgs, 'tasks'))
  assert.deepEqual(p.json('lib/tasks/bundle.json').skipServers, ['clock'])
})

test('--auto reads paginated Apps metadata after legacy initialization and ignores legacy extension claims', () => {
  const log = join(scratch, 'legacy')
  const p = plugin({ ...ownerFiles.pi, 'dev.json': mcp({ feed: autoServer('legacy', log) }) })
  fails(p, probeArgs, /--probe-config/)
  const ran = ok(p.run(...probeArgs, '--probe-config', 'dev.json'))
  assert.match(ran, /apps bundled/)
  assert.doesNotMatch(ran, /events bundled/)
  assert.equal(read(log), 'server/discover\ninitialize\nnotifications/initialized\ntools/list\ntools/list\n')
})

test('--auto ignores app-only actions when detecting Apps', () => {
  const p = plugin({ ...ownerFiles.pi, 'dev.json': mcp({ feed: autoServer('app-only') }) })
  const run = p.run(...probeArgs, '--probe-config', 'dev.json')
  assert.match(ok(run), /events bundled/)
  assert.doesNotMatch(run.stdout, /apps bundled/)
})

test('--auto refresh separates Copilot publisher commands from installed discovery helpers', () => {
  const server = { type: 'local', tools: ['*'], command: 'node', args: ['${COPILOT_PLUGIN_ROOT}/feed.mjs', 'events'] }
  for (const source of [{ '.mcp.json': mcp({ feed: server }) }, { '.mcp.json': { feed: server } },
    { 'plugin.json': { ...manifest, mcpServers: { feed: server } } }]) {
    const p = plugin({ ...ownerFiles.copilot, ...source, 'feed.mjs': read(join(HERE, 'auto-server.mjs')) })
    const args = ['--from', REPO, '--host', 'copilot']
    ok(p.run(...args, 'ard', '--origin', 'http://127.0.0.1:9'))
    const result = p.run(...args, '--auto', '--probe')
    assert.match(ok(result), /events bundled/)
    assert.match(result.stdout, /Copilot CLI with --experimental/)
    assert.doesNotMatch(result.stdout + result.stderr, /did not say/)
    again(p, ...args, '--auto', '--probe')
    const [report] = JSON.parse(ok(spawnSync(process.execPath, [SCRIPT, 'doctor', '--host', 'copilot', '--explain', '--json'],
      { cwd: p.dir, encoding: 'utf8' })))
    assert.deepEqual(report.bundles.find(b => b.form === 'events').servers.map(s => s.server), ['feed'])
  }
})

test('--auto separates the same server name on two hosts and ignores installed helpers on refresh', () => {
  const p = plugin({ [claude]: { ...manifest, mcpServers: ['./claude.json'] }, 'claude.json': { feed: autoServer('events'), local: autoServer('empty') },
    [codex]: { ...manifest, mcpServers: { feed: autoServer('empty'), local: autoServer('events') } } })
  ok(p.run(...probeArgs))
  assert.deepEqual(p.json('vendor/events/bundle.json').skipServers, ['local'])
  assert.deepEqual(p.json('lib/events/bundle.json').skipServers, ['feed'])
  again(p, ...probeArgs)
})

test('--auto is explicit, rejects conflicting modes before launch and leaves unknown servers out of skip lists', () => {
  const log = join(scratch, 'no-start')
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ clock: autoServer('empty', log) }), 'caps.json': { servers: { clock: [] } } })
  ok(p.run('--from', REPO, '--list'))
  ok(p.run('--from', REPO, '--check'))
  ok(p.run('--from', REPO, '--capabilities', 'caps.json'))
  for (const args of [['--capabilities', 'caps.json'], ['--offer'], ['--remove', 'events'], ['--list']]) {
    fails(p, [...autoArgs, ...args], /Conflicting options/)
  }
  assert.equal(existsSync(log), false)
  const start = snapshot(p.root)
  assert.match(ok(p.run(...probeArgs)), /There is no polyfill to add/)
  assert.deepEqual(snapshot(p.root), start)
  write(join(p.dir, '.mcp.json'), mcp({ clock: autoServer('alarm') }))
  fails(p, probeArgs, /No polyfill was chosen/)
  ok(p.run(...probeArgs, 'events', '--ask'))
  assert.deepEqual(p.json('lib/events/bundle.json'), { ask: true })
})

for (const [host, files] of Object.entries(ownerFiles)) {
  test(host + ' --auto chooses Events and refreshes without probing the bundled copy', () => {
    const { folder } = json(join(REPO, 'polyfills/events', host, 'bundle-manifest.json'))
    const servers = { feed: autoServer('events'), clock: autoServer('empty') }
    const args = [...probeArgs, '--host', host]
    const input = { ...files }
    if (host === 'claude-code' || host === 'hermes') {
      const root = host === 'claude-code' ? '${CLAUDE_PLUGIN_ROOT}' : '${PLUGIN_ROOT}'
      input[(host === 'hermes' ? 'mcp/' : '') + 'feed.mjs'] = read(join(HERE, 'auto-server.mjs'))
      servers.feed.args[0] = root + '/feed.mjs'
    }
    if (host === 'pi' || host === 'opencode') {
      input['dev.json'] = mcp(servers)
      args.push('--probe-config', 'dev.json')
    } else if (host === 'hermes') input['mcp/mcp.json'] = hermesMcp(servers)
    else if (host === 'muse') {
      const mcpServers = Object.entries(servers).map(([id, s]) => ({ id, transport: 'stdio', command: [s.command, ...s.args] }))
      input[muse] = { ...files[muse], capabilities: { mcpServers } }
    } else input[host === 'antigravity' ? 'mcp_config.json' : '.mcp.json'] = mcp(servers)
    const p = plugin(input)
    assert.match(ok(p.run(...args)), /events bundled/)
    assert.deepEqual(p.json(join(folder, 'bundle.json')).skipServers, ['clock'])
    const refresh = p.run(...args, '--check')
    assert.match(ok(refresh), /Everything matches/)
    assert.match(ok(p.run('--host', host, '--from', REPO, '--check')), /Everything matches/)
    assert.doesNotMatch(refresh.stdout + refresh.stderr, /did not say/)
    assert.equal(refresh.stdout.match(/^  (?:feed uses events|clock uses none) \(from its answer\)$/gm)?.length, 2)
    if (host === 'claude-code' && onPath('claude')) assert.match(ok(hostRun('claude', ['plugin', 'validate', p.dir], p.dir)), /bundled\.ts hooks: session\.start/)
  })
}

for (const host of ['pi', 'opencode']) {
  test(host + ' --auto reads the servers the plugin declares for another host, once for both', () => {
    const log = join(scratch, 'shared-' + host)
    const p = plugin({ ...ownerFiles[host], [codex]: manifest, '.mcp.json': mcp({ feed: autoServer('events', log), clock: autoServer('empty') }) })
    const args = [...probeArgs, '--host', host + ',codex']
    const ran = p.run(...args)
    assert.match(ok(ran), /^What your servers support:\n  feed uses events \(from its answer\)\n/)
    assert.match(ran.stderr, /registered in code here, so --auto read the ones declared for Codex/)
    assert.doesNotMatch(ran.stderr, /no publisher servers/)
    assert.equal(read(log).match(/^server\/discover$/gm).length, 1)
    // Servers registered in code can differ from the borrowed list, so it rules none out.
    const { folder } = json(join(REPO, 'polyfills/events', host, 'bundle-manifest.json'))
    assert.equal(p.existing(join(folder, 'bundle.json'))?.skipServers, undefined)
    // The helper that setup registered for Codex is not one of the author's servers.
    assert.ok(Object.keys(p.json('.mcp.json').mcpServers).length > 2)
    const refresh = p.run(...args, '--check')
    assert.match(ok(refresh), /Everything matches/)
    const plain = p.run('--from', REPO, '--check')
    assert.match(ok(plain), /Everything matches/)
    assert.doesNotMatch(plain.stdout + plain.stderr, /changed since --auto/)
    write(join(p.dir, '.mcp.json'), { mcpServers: { ...p.json('.mcp.json').mcpServers, later: autoServer('empty') } })
    const stale = ok(p.run('--from', REPO, '--host', host, '--check'))
    assert.match(stale, /MCP servers changed since --auto/)
    assert.doesNotMatch(stale, /--probe-config/)
  })
}

test('a borrowed server list never removes a copy, and a development file replaces it', () => {
  const files = { ...ownerFiles.pi, [claude]: manifest, '.mcp.json': mcp({ feed: autoServer('events') }), 'dev.json': mcp({ clock: autoServer('empty') }) }
  const { folder } = json(join(REPO, 'polyfills/events/pi/bundle-manifest.json'))
  const args = [...probeArgs, '--host', 'pi']
  const p = plugin(files)
  const ran = p.run(...args)
  assert.match(ok(ran), /events bundled/)
  assert.match(ran.stderr, /declared for Claude Code/)
  write(join(p.dir, '.mcp.json'), mcp({ feed: autoServer('empty') }))
  const pruned = p.run(...args, '--prune')
  ok(pruned)
  assert.match(pruned.stdout, /Pi: kept events\. Its servers are registered in code/)
  assert.ok(existsSync(join(p.dir, folder)))
  const other = plugin(files)
  const dev = other.run(...args, '--probe-config', 'dev.json')
  assert.match(ok(dev), /There is no polyfill to add/)
  assert.doesNotMatch(dev.stdout + dev.stderr, /feed|declared for/)
})

test('a capability inventory chooses the smallest bundle, restricts probes and restores owner hooks', () => {
  const hook = { hooks: [{ type: 'command', command: 'echo original' }] }
  const p = plugin({ [codex]: { ...manifest, mcpServers: './.mcp.json' }, '.mcp.json': mcp({ clock: stdio, weather: stdio }),
    'hooks/hooks.json': { hooks: { SessionStart: [hook] } }, 'capabilities.json': { servers: { clock: ['tasks'], weather: [] } } })
  const original = [p.read(codex), p.read('.mcp.json'), p.read('hooks/hooks.json')]
  const args = ['--from', REPO, '--capabilities', 'capabilities.json']
  ok(p.run(...args))
  assert.deepEqual(Object.keys(p.json('.mcp.json').mcpServers).sort(), ['acme-deploys-tasks','clock','weather'])
  assert.deepEqual(p.json('lib/tasks/bundle.json').skipServers, ['weather'])
  assert.deepEqual(p.json('hooks/hooks.json').hooks.SessionStart, [hook, {hooks:[{type:'mcp_tool',server:'acme-deploys-tasks',tool:'tasks_session_start',input:{}}]}])
  again(p, ...args)
  ok(p.run('--from', REPO, '--remove', 'all'))
  assert.deepEqual([p.read(codex), p.read('.mcp.json'), p.read('hooks/hooks.json')], original)
  assert.equal(existsSync(join(p.dir, 'lib/tasks')), false)
  write(join(p.dir, 'capabilities.json'), { servers: { clock: ['taks'] } })
  fails(p, args, /Declare clock/)
})

for (const [host, files] of Object.entries(ownerFiles)) {
  test(host + ' updates capability hints independently for two publishers', t => {
    const { folder } = json(join(REPO, 'polyfills/events', host, 'bundle-manifest.json'))
    const inventory = 'servers.json'
    const profile = events => ({ servers: { clock: events ? ['events'] : [], weather: [] } })
    const a = plugin({ ...files, [inventory]: profile(true) })
    const second = JSON.parse(JSON.stringify(files).replaceAll(manifest.name, 'orchard-deploys'))
    const b = plugin({ ...second, [inventory]: profile(false) })
    const args = ['--from', REPO, '--host', host, '--capabilities', inventory, 'events']
    const started = performance.now()
    ok(a.run(...args, '--ask'))
    const cold = performance.now()
    ok(b.run(...args))
    const settings = p => p.json(join(folder, 'bundle.json'))
    assert.deepEqual(settings(a).skipServers, ['weather'])
    assert.deepEqual(settings(b).skipServers, ['clock', 'weather'])
    again(a, ...args)
    write(join(a.dir, inventory), { servers: { clock: ['events'], weather: ['events'] } })
    ok(a.run(...args))
    assert.equal(settings(a).ask, true)
    assert.equal(settings(a).skipServers, undefined)
    assert.deepEqual(settings(b).skipServers, ['clock', 'weather'])
    const elapsed = performance.now()
    for (const p of [a, b]) {
      ok(p.run('--from', REPO, '--host', host, '--remove', 'events'))
      assert.equal(existsSync(join(p.dir, folder, '.add-polyfill-files.json')), false)
    }
    t.diagnostic(JSON.stringify({ host, coldSetupMs: Math.round(cold - started), twoPublisherSetupAndRefreshMs: Math.round(elapsed - started) }))
  })
}

test('--auto recovers a strict legacy pipe once, honors Skills prerequisites and keeps partial positives', () => {
  const log = join(scratch, 'legacy')
  const p = plugin({ ...ownerFiles.pi, 'dev.json': mcp({
    old: autoServer('strict', log), broken: autoServer('loop'), invalid: autoServer('invalid'), plain: autoServer('empty'),
  }) })
  const args = [...probeArgs, '--probe-config', 'dev.json']
  const result = p.run(...args)
  const output = ok(result)
  assert.match(output, /old uses apps and skills/)
  assert.match(output, /broken uses events/)
  assert.match(output, /broken: its answer was not complete/)
  assert.match(output, /invalid: its answer was not complete/)
  assert.doesNotMatch(output, /files bundled/)
  assert.deepEqual(p.json('vendor/skills/bundle.json').skipServers, ['plain'])
  assert.deepEqual(p.json('vendor/events/bundle.json').skipServers, ['old', 'plain'])
  assert.equal(read(log), 'server/discover\ninitialize\nnotifications/initialized\ntools/list\ntools/list\n')
})

test('--auto check notices local code and configuration drift without executing the publisher', () => {
  const log = join(scratch, 'probes')
  const source = read(join(HERE, 'auto-server.mjs'))
  const server = { ...autoServer('events'), args: ['./feed.mjs', 'events', log], env: { LABEL: 'private-literal' } }
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ feed: server }), 'feed.mjs': source })
  ok(p.run(...probeArgs))
  assert.doesNotMatch(p.read('.codex-plugin/.add-polyfill.json'), /private-literal/)
  write(join(p.dir, 'feed.mjs'), source + '\n// new server version\n')
  hintsOutOfDate(p)
  assert.equal(read(log), 'server/discover\n')
  const refresh = spawnSync(process.execPath, [SCRIPT, 'update', ...probeArgs], { cwd: p.dir, encoding: 'utf8' })
  ok(refresh)
  assert.match(ok(p.run('--from', REPO, '--check')), /Everything matches/)
  const declared = p.json('.mcp.json')
  declared.mcpServers.feed.args[1] = 'empty'
  write(join(p.dir, '.mcp.json'), declared)
  hintsOutOfDate(p)
  assert.equal(read(log), 'server/discover\n'.repeat(2))
  fails(p, [...probeArgs, '--prune', '--check'], /events removed/)
  ok(p.run(...probeArgs, '--prune'))
  assert.deepEqual(Object.keys(p.json('.mcp.json').mcpServers), ['feed'])
  assert.equal(existsSync(join(p.dir, 'lib/events/helper.js')), false)
})

test('--auto --prune preserves manual choices, changed settings and unresolved servers', () => {
  for (const mode of ['manual', 'custom', 'unresolved', 'promoted', 'launcher']) {
    const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ feed: autoServer('events') }) })
    ok(p.run(...probeArgs, ...(mode === 'manual' ? ['events'] : [])))
    if (mode === 'promoted') ok(p.run('--from', REPO, 'events'))
    if (mode === 'custom') write(join(p.dir, 'lib/events/bundle.json'), { ask: true })
    const declared = p.json('.mcp.json')
    if (mode === 'launcher') declared.mcpServers['acme-deploys-events'].env_vars.push('APP_SECRET')
    declared.mcpServers.feed = autoServer(mode === 'unresolved' ? 'dynamic' : 'empty')
    if (mode === 'unresolved') declared.mcpServers.feed = { url: 'https://example.org/mcp', oauth: true }
    write(join(p.dir, '.mcp.json'), declared)
    ok(p.run(...probeArgs, '--prune'))
    ok(p.run(...probeArgs, '--prune'))
    assert.ok(p.json('.mcp.json').mcpServers['acme-deploys-events'], mode)
    if (mode === 'custom') assert.equal(p.json('lib/events/bundle.json').ask, true)
  }
})

test('--auto isolates identical commands with different server secrets and never prunes from partial overrides', () => {
  const log = join(scratch, 'scoped-methods')
  const launch = autoServer('scoped', log)
  const feed = { ...launch, env: { FEED_KEY: 'feed-private' } }
  const store = { ...launch, env: { FILE_KEY: 'file-private' } }
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ feed, store }), 'partial.json': mcp({ feed }) })
  const child = spawnSync(process.execPath, [SCRIPT, ...probeArgs], {
    cwd: p.dir, env: { ...process.env, PARENT_KEY: 'parent-private' }, encoding: 'utf8'
  })
  const out = ok(child)
  assert.match(out, /feed uses events/)
  assert.match(out, /store uses files/)
  assert.equal(read(log), 'server/discover\n'.repeat(2))
  assert.doesNotMatch(out + child.stderr + p.read('.codex-plugin/.add-polyfill.json'), /-private/)
  assert.deepEqual(p.json('lib/events/bundle.json').skipServers, ['store'])
  assert.deepEqual(p.json('lib/files/bundle.json').skipServers, ['feed'])
  const args = [...probeArgs, '--probe-config', 'partial.json', '--prune']
  ok(p.run(...args))
  ok(p.run(...args))
  assert.ok(p.json('.mcp.json').mcpServers['acme-deploys-files'])
})

test('--unified shares one Codex registration, keeps approvals, survives updates and restores the remaining family', () => {
  for (const remove of ['files', 'tasks']) {
    const jobs = { command: process.execPath, cwd: '.', args: [join(HERE, 'report-server.mjs'), join(scratch, 'pair-log')] }
    const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ jobs }) })
    const servers = () => p.json('.mcp.json').mcpServers
    ok(p.run(...probeArgs, '--unified'))
    assert.deepEqual(Object.keys(servers()), ['jobs', 'acme-deploys-tasks'])
    const shared = servers()['acme-deploys-tasks']
    assert.equal(shared.env.AGENTPOLYFILL_PAIR, 'tasks-files')
    assert.equal(shared.tools.call_file_tool.approval_mode, 'approve')
    assert.equal(shared.tools.start_task.approval_mode, 'approve')
    assert.equal(shared.tools.provide_task_input.approval_mode, 'approve')
    again(p, ...probeArgs)
    again(p, '--from', REPO, '--check')
    ok(p.run('--from', REPO, '--no-unified'))
    assert.ok(servers()['acme-deploys-files'])
    assert.equal(servers()['acme-deploys-tasks'].env, undefined)
    ok(p.run('--from', REPO, '--unified'))
    assert.deepEqual(servers()['acme-deploys-tasks'], shared)
    ok(p.run('--from', REPO, '--remove', remove))
    const other = remove === 'files' ? 'tasks' : 'files'
    assert.deepEqual(Object.keys(servers()), ['jobs', 'acme-deploys-' + other])
    assert.equal(servers()['acme-deploys-' + other].env, undefined)
    ok(p.run('--from', REPO, '--remove', other))
    assert.deepEqual(servers(), { jobs })
  }
})

test('--unified leaves separate registrations for additional servers, credentials, custom launchers and HTTP', () => {
  const jobs = autoServer('events')
  for (const servers of [{ jobs, reports: jobs }, { jobs: { ...jobs, env_vars: ['PRIVATE'] } },
    { jobs: { ...jobs, env: { PRIVATE: 'secret' } } }, { jobs: { url: 'https://example.org/mcp' } }]) {
    const p = plugin({ [codex]: manifest, '.mcp.json': mcp(servers) })
    assert.match(ok(p.run('--from', REPO, '--unified', 'tasks', 'files')), /kept separate/)
    assert.ok(p.json('.mcp.json').mcpServers['acme-deploys-files'])
  }
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ jobs }) })
  ok(p.run('--from', REPO, 'tasks', 'files'))
  const doc = p.json('.mcp.json')
  doc.mcpServers['acme-deploys-files'].env_vars.push('EXTRA_TOKEN')
  write(join(p.dir, '.mcp.json'), doc)
  assert.match(ok(p.run('--from', REPO, '--unified')), /kept separate/)
  assert.deepEqual(p.json('.mcp.json'), doc)
})

test('--unified fails closed on a modified launcher and splits on a second upstream', () => {
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ jobs: autoServer('events') }) })
  ok(p.run('--from', REPO, '--unified', 'tasks', 'files'))
  const doc = p.json('.mcp.json')
  const shared = doc.mcpServers['acme-deploys-tasks']
  shared.env_vars.push('UNDECLARED_SECRET')
  write(join(p.dir, '.mcp.json'), doc)
  fails(p, ['--from', REPO], /launcher was edited/)
  shared.env_vars.pop()
  doc.mcpServers.more = autoServer('empty')
  write(join(p.dir, '.mcp.json'), doc)
  assert.match(ok(p.run('--from', REPO)), /kept separate/)
  assert.ok(p.json('.mcp.json').mcpServers['acme-deploys-files'])
})

test('--auto --prune can split a verified launcher when only one family is still advertised', () => {
  const jobs = { command: process.execPath, cwd: '.', args: [join(HERE, 'report-server.mjs'), join(scratch, 'prune-pair')] }
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ jobs }) })
  ok(p.run(...probeArgs, '--unified'))
  const doc = p.json('.mcp.json')
  doc.mcpServers.jobs = { ...autoServer('scoped'), env: { FILE_KEY: 'file-private' } }
  write(join(p.dir, '.mcp.json'), doc)
  fails(p, [...probeArgs, '--prune', '--check'], /tasks removed/)
  ok(p.run(...probeArgs, '--prune'))
  const servers = p.json('.mcp.json').mcpServers
  assert.deepEqual(Object.keys(servers), ['jobs', 'acme-deploys-files'])
  assert.equal(servers['acme-deploys-files'].env, undefined)
  assert.equal(existsSync(join(p.dir, 'lib/tasks/helper.js')), false)
  again(p, ...probeArgs, '--prune')
})

test('importing the --auto probe from stdin never runs the installer', () => {
  const p = plugin({ [codex]: manifest })
  const before = snapshot(p.root)
  const result = spawnSync(process.execPath, ['-', 'invalid-verb-that-must-never-run'], {
    cwd: p.dir, encoding: 'utf8', input: 'console.log(typeof require(' + JSON.stringify(SCRIPT) + ').probeServer)'
  })
  assert.equal(ok(result).trim(), 'function')
  assert.deepEqual(snapshot(p.root), before)
})

test('doctor reports drift offline, previews safe fixes and keeps custom settings', async () => {
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({
    feed: autoServer('events'), clock: { command: 'node', args: ['./clock.mjs', 'empty'], env: { FIXTURE_TOKEN: 'private-literal' }, cwd: '.' }
  }), 'clock.mjs': read(join(HERE, 'auto-server.mjs')), 'yarn.lock': 'version one' })
  ok(p.run(...probeArgs, '--ask'))
  again(p, ...probeArgs, '--ask')
  const config = 'lib/events/bundle.json'
  const file = join(p.dir, config)
  const { readList } = await import('../../../polyfills/events/core/src/bundle/settings.ts')
  const skips = () => readList(file, 'skipServers', 4096)
  assert.deepEqual(skips(), ['clock'])
  const doctor = (...flags) => {
    const result = ok(spawnSync(process.execPath, [SCRIPT, 'doctor', '--json', ...flags], { cwd: p.dir, encoding: 'utf8' }))
    assert.doesNotMatch(result, /private-literal|clock\.mjs/)
    return JSON.parse(result)[0].bundles[0]
  }
  assert.equal(doctor().discovery, 'automatic')
  const original = read(file)
  write(file, { ...p.json(config), autoDiscovery: { expiresAt: 1, inputs: [] } })
  assert.deepEqual(skips(), [])
  assert.equal(doctor('--fix').settings, 'locally changed')
  write(file, original)
  write(join(p.dir, 'yarn.lock'), 'version two')
  assert.deepEqual(skips(), [])
  write(join(p.dir, 'yarn.lock'), 'version one')
  write(join(p.dir, 'clock.mjs'), 'throw new Error("should never execute")')
  assert.deepEqual(skips(), [])
  const prior = snapshot(p.root)
  assert.equal(doctor().discovery, 'inputs changed')
  assert.equal(doctor('--fix', '--check').repair, 'would clear stale exclusions')
  assert.deepEqual(snapshot(p.root), prior)
  assert.equal(doctor('--fix').repair, 'cleared stale exclusions')
  assert.deepEqual(p.json(config), { ask: true })
  assert.equal(doctor('--fix').repair, undefined)
})

/** What doctor says about each copy of one host, with its exit code. */
function diagnosed(p, ...args) {
  const run = spawnSync(process.execPath, [SCRIPT, 'doctor', ...args], { cwd: p.dir, encoding: 'utf8' })
  const data = spawnSync(process.execPath, [SCRIPT, 'doctor', '--json', ...args], { cwd: p.dir, encoding: 'utf8' })
  assert.equal(data.status, run.status, data.stderr)
  return { status: run.status, output: run.stdout + run.stderr, copies: JSON.parse(data.stdout).flatMap(row => row.bundles) }
}

test('doctor says a complete copy is ready and exits 0', () => {
  const p = plugin({ [claude]: manifest, [codex]: manifest, '.mcp.json': mcp({ clock: stdio }) })
  ok(p.run('--from', bundleSource().source, 'events'))
  const before = snapshot(p.root)
  const { status, output, copies } = diagnosed(p)
  assert.equal(status, 0, output)
  assert.match(output, /Claude Code\n  events · ready · files ok/)
  assert.match(output, /Codex\n  events · ready · files ok/)
  assert.deepEqual(copies.map(row => [row.ready, row.problems]), [[true, []], [true, []]])
  assert.deepEqual(snapshot(p.root), before)
})

test('doctor names the missing files of a copy and the command that restores them', () => {
  const f = bundleSource()
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ clock: stdio }) })
  ok(p.run('--from', f.source, 'events'))
  rmSync(join(p.dir, 'lib/events/helper.js'))
  const { status, output, copies } = diagnosed(p)
  assert.equal(status, 1)
  assert.match(output, /events · will not run · files changed or missing/)
  assert.match(output, /helper\.js is missing from lib\/events\.\n    To fix it: node add-polyfill\.cjs --host codex\n/)
  assert.equal(copies[0].ready, false)
  assert.deepEqual(copies[0].problems, [{ reason: 'helper.js is missing from lib/events.', fix: 'node add-polyfill.cjs --host codex' }])
  ok(p.run('--from', f.source, '--host', 'codex'))
  assert.equal(diagnosed(p).status, 0)
})

test('doctor names a copy whose whole folder is gone', () => {
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ clock: stdio }) })
  ok(p.run('--from', bundleSource().source, 'events'))
  rmSync(join(p.dir, 'lib/events'), { recursive: true })
  const { status, output } = diagnosed(p)
  assert.equal(status, 1)
  assert.match(output, /Its folder lib\/events is gone\.\n    To fix it: node add-polyfill\.cjs events@codex\n/)
})

test('doctor mentions a locally changed file without calling the copy broken', () => {
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ clock: stdio }) })
  ok(p.run('--from', bundleSource().source, 'events'))
  write(join(p.dir, 'lib/events/helper.js'), '// mine\n')
  const { status, output, copies } = diagnosed(p)
  assert.equal(status, 0, output)
  assert.match(output, /events · ready · files changed or missing/)
  assert.match(output, /helper\.js in lib\/events differs from the published file\. An update replaces it\./)
  assert.deepEqual(copies[0].problems, [])
  assert.equal(copies[0].notes.length, 1)
})

test('doctor says which list a copy waits for and how to fill it', () => {
  const f = bundleSource()
  cardManifest(f, 'codex', { ask: true, lists: cardLists, required: ['origins'] })
  cardManifest(f, 'codex', { ask: true, lists: cardLists, requiredAny: ['origins', 'registries'] }, 'ard')
  const p = plugin(ownerFiles.codex)
  const from = ['--from', f.source]
  ok(p.run(...from, 'server-cards', 'ard'))
  const { status, output } = diagnosed(p)
  assert.equal(status, 1)
  assert.match(output, /server-cards · will not run[^\n]*\n    The origins list in vendor\/codex\/server-cards\/bundle\.json is empty\.\n    To fix it: node add-polyfill\.cjs server-cards@codex --origin https:\/\/example\.com\n/)
  assert.match(output, /ard · will not run[^\n]*\n    The origins and registries lists in vendor\/codex\/ard\/bundle\.json are empty\.\n    To fix it: node add-polyfill\.cjs ard@codex --origin https:\/\/example\.com\n/)
  ok(p.run(...from, 'server-cards', 'ard', '--origin', 'https://cards.example'))
  assert.equal(diagnosed(p).status, 0)
})

test('doctor finds a copy Claude Code no longer loads', () => {
  const f = bundleSource()
  const p = plugin(ownerFiles['claude-code'])
  ok(p.run('--from', f.source, 'events'))
  write(join(p.dir, 'hooks/hooks.json'), {})
  const { status, output } = diagnosed(p)
  assert.equal(status, 1)
  assert.match(output, /hooks\/hooks\.json does not load the copy\.\n    To fix it: node add-polyfill\.cjs --host claude-code\n/)
  ok(p.run('--from', f.source, '--host', 'claude-code'))
  assert.equal(diagnosed(p).status, 0)
})

test('doctor finds a hooks module of the author’s that never got the copy’s lines', () => {
  const p = plugin({ [claude]: manifest, 'hooks/hooks.json': { modules: ['./own.ts'] }, 'hooks/own.ts': 'export function register(on) {}\n' })
  ok(p.run('--from', bundleSource().source, 'events'))
  const { status, output } = diagnosed(p)
  assert.equal(status, 1)
  assert.match(output, /Your hooks module hooks\/own\.ts does not load the copy\.\n    To see the lines to add: node add-polyfill\.cjs --host claude-code\n/)
  write(join(p.dir, 'hooks/own.ts'), "import { register as events } from '../vendor/events/hooks/bundled'\nexport function register(on, options) { events(on, options) }\n")
  assert.equal(diagnosed(p).status, 0)
})

test('doctor finds a registration someone took out of a shared file', () => {
  const f = bundleSource()
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ clock: stdio }) })
  ok(p.run('--from', f.source, 'events'))
  write(join(p.dir, '.mcp.json'), mcp({ clock: stdio }))
  const { status, output } = diagnosed(p)
  assert.equal(status, 1)
  assert.match(output, new RegExp(`\\.mcp\\.json no longer has mcpServers\\.${ownerKey}, which the copy needs\\.\\n    To fix it: node add-polyfill\\.cjs --host codex\\n`))
  ok(p.run('--from', f.source, '--host', 'codex'))
  assert.equal(diagnosed(p).status, 0)
})

test('doctor names the Codex servers a copy cannot serve', () => {
  const bare = { command: 'node', args: ['bare.mjs'] }
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ clock: stdio, bare }) })
  ok(p.run('--from', bundleSource().source, 'events'))
  // One served server is enough for the copy to run.
  const some = diagnosed(p)
  assert.equal(some.status, 0, some.output)
  assert.match(some.output, /events · ready[^\n]*\n    bare: no "cwd" in \.mcp\.json/)
  const servers = p.json('.mcp.json')
  delete servers.mcpServers.clock
  write(join(p.dir, '.mcp.json'), servers)
  const none = diagnosed(p)
  assert.equal(none.status, 1)
  assert.match(none.output, /events · will not run[^\n]*\n    bare: no "cwd" in \.mcp\.json, so Codex starts it in the session's folder and the copy does not serve it\. If the server can start in the plugin's folder, add "cwd": "\." to its entry\.\n/)
})

test('doctor reports a copy set to skip every server', () => {
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ clock: stdio }) })
  ok(p.run('--from', bundleSource().source, 'events'))
  write(join(p.dir, 'lib/events/bundle.json'), { skipServers: ['clock'] })
  const { status, output } = diagnosed(p)
  assert.equal(status, 1)
  assert.match(output, /skipServers in lib\/events\/bundle\.json leaves out every server of this plugin\.\n    To ask the servers again: node add-polyfill\.cjs --auto --probe --host codex\n/)
})

test('doctor says when Hermes has no server for a copy to serve', { skip: !existsSync(join(REPO, 'polyfills/events/hermes/bundle-manifest.json')) }, () => {
  const p = plugin({ 'mcp/plugin.json': { name: manifest.name }, 'mcp/mcp.json': hermesMcp({}) })
  ok(p.run('--from', REPO, '--host', 'hermes', 'events'))
  const { status, output } = diagnosed(p, '--host', 'hermes')
  assert.equal(status, 1)
  assert.match(output, /mcp\/mcp\.json lists no server for the copy to serve\./)
  write(join(p.dir, 'mcp/mcp.json'), hermesMcp({ clock: stdio }))
  assert.equal(diagnosed(p, '--host', 'hermes').status, 0)
})

test('doctor tells Copilot CLI authors to start it with --experimental', () => {
  const p = plugin({ 'plugin.json': manifest, '.mcp.json': mcp({ clock: stdio }) })
  ok(p.run('--from', REPO, 'events@copilot'))
  const { status, output } = diagnosed(p)
  assert.equal(status, 0, output)
  assert.match(output, /events · ready[^\n]*\n    Copilot CLI loads it only when started with --experimental\.\n/)
})

for (const host of ['pi', 'opencode', 'muse', 'antigravity', 'hermes']) {
  test('doctor says a fresh ' + host + ' copy is ready', () => {
    const p = plugin(ownerFiles[host])
    ok(p.run('--from', REPO, 'events@' + host))
    const { status, output } = diagnosed(p, '--host', host)
    assert.equal(status, 0, output)
    assert.match(output, /events · ready · files ok/)
  })
}

test('--auto isolates server changes and doctor explains effective exclusions without exposing secrets', async () => {
  const script = read(join(HERE, 'auto-server.mjs'))
  const local = file => ({ command: 'node', args: ['./' + file, 'empty'], env: { TOKEN: 'fixture-secret' }, cwd: '.' })
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({
    feed: autoServer('events'), clock: local('clock server.mjs'), other: local('other.mjs')
  }), 'clock server.mjs': script, 'other.mjs': script, 'yarn.lock': 'one' })
  ok(p.run(...probeArgs))
  const config = 'lib/events/bundle.json'
  const { readList } = await import('../../../polyfills/events/core/src/bundle/settings.ts')
  const skips = () => readList(join(p.dir, config), 'skipServers', 4096)
  assert.deepEqual(skips(), ['clock', 'other'])
  assert.equal(p.json(config).autoDiscovery.inputs.length, 3)
  assert.doesNotMatch(p.read(config), /fixture-secret/)
  const original = p.json('.mcp.json')
  const changedArgs = structuredClone(original)
  changedArgs.mcpServers.clock.args[1] = 'events'
  write(join(p.dir, '.mcp.json'), changedArgs)
  assert.deepEqual(skips(), ['other'])
  const changedEnv = structuredClone(original)
  changedEnv.mcpServers.clock.env.TOKEN = 'different'
  write(join(p.dir, '.mcp.json'), changedEnv)
  assert.deepEqual(skips(), ['other'])
  write(join(p.dir, '.mcp.json'), original)
  write(join(p.dir, 'bun.lock'), 'new dependency graph')
  assert.deepEqual(skips(), [])
  rmSync(join(p.dir, 'bun.lock'))
  assert.deepEqual(skips(), ['clock', 'other'])
  write(join(p.dir, 'clock server.mjs'), 'throw Error("must not execute")')
  assert.deepEqual(skips(), ['other'])
  const output = ok(spawnSync(process.execPath, [SCRIPT, 'doctor', '--json', '--explain'], { cwd: p.dir, encoding: 'utf8' }))
  assert.doesNotMatch(output, /fixture-secret|clock server|other\.mjs/)
  const report = JSON.parse(output)[0].bundles[0]
  assert.deepEqual(report.excluded, skips())
  assert.deepEqual(report.configuredExclusions, ['clock', 'other'])
  assert.deepEqual(report.servers.map(row => [row.server, row.discovery]), [['clock', 'check at runtime'], ['feed', 'check at runtime'], ['other', 'skip']])
  const repair = (...args) => JSON.parse(ok(spawnSync(process.execPath, [SCRIPT, 'doctor', '--fix', '--json', ...args],
    { cwd: p.dir, encoding: 'utf8' })))[0].bundles[0]
  const expiresAt = p.json(config).autoDiscovery.expiresAt
  assert.deepEqual(repair('--check').configuredExclusions, ['other'])
  assert.deepEqual(p.json(config).skipServers, ['clock', 'other'])
  assert.deepEqual(repair().configuredExclusions, ['other'])
  assert.equal(p.json(config).autoDiscovery.expiresAt, expiresAt)
  assert.equal(p.json(config).autoDiscovery.inputs.length, 2)
  assert.deepEqual(skips(), ['other'])
  assert.equal(repair().repair, undefined)
  write(join(p.dir, 'yarn.lock'), 'two')
  assert.deepEqual(skips(), [])
  write(join(p.dir, 'yarn.lock'), 'one')
  const changed = p.json('.mcp.json')
  changed.mcpServers.other.args = ['./other.mjs', 'events']
  write(join(p.dir, '.mcp.json'), changed)
  assert.equal(repair().repair, 'cleared stale exclusions')
  assert.deepEqual(skips(), [])
  write(join(p.dir, config), { skipServers: ['other'], autoDiscovery: { inputs: [], expiresAt: Date.now() + 10000 } })
  assert.deepEqual(skips(), [])
})

test('--auto leaves an unrepresentable dependency set discoverable and keeps unrelated evidence', async () => {
  const script = read(join(HERE, 'auto-server.mjs')).replace('process.argv.slice(2)', 'process.argv.slice(2, 3)')
  const deps = Object.fromEntries(Array.from({ length: 32 }, (_, i) => ['dep' + i + '.mjs', '// dependency']))
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({
    feed: autoServer('events'), big: { command: 'node', args: ['./big.mjs', 'empty', ...Object.keys(deps)], cwd: '.' },
    other: { command: 'node', args: ['./other.mjs', 'empty'], cwd: '.' }
  }), 'big.mjs': script, 'other.mjs': script, ...deps })
  ok(p.run(...probeArgs))
  const { readList } = await import('../../../polyfills/events/core/src/bundle/settings.ts')
  assert.deepEqual(readList(join(p.dir, 'lib/events/bundle.json'), 'skipServers', 4096), ['other'])
})

test('Codex keeps excluded assets without starting helpers or hooks and restores them on a changed inventory', () => {
  const files = { [codex]: { ...manifest, mcpServers: './.mcp.json' }, '.mcp.json': mcp({ clock: stdio }),
    'servers.json': { servers: { clock: ['tasks'] } } }
  const p = plugin(files)
  const args = ['--from', REPO, '--capabilities', 'servers.json', 'events', 'tasks', 'skills', 'files']
  ok(p.run(...args))
  const keys = () => Object.keys(p.json('.mcp.json').mcpServers).sort()
  assert.deepEqual(keys(), ['acme-deploys-tasks', 'clock'])
  for (const form of ['events', 'skills', 'files']) assert.deepEqual(p.json('lib/' + form + '/bundle.json').skipServers, ['clock'])
  assert.doesNotMatch(p.read('hooks/hooks.json'), /events_session_start/)
  again(p, ...args)
  write(join(p.dir, 'servers.json'), { servers: { clock: ['events'] } })
  ok(p.run(...args))
  assert.deepEqual(keys(), ['acme-deploys-events', 'clock'])
  assert.match(p.read('hooks/hooks.json'), /events_session_start/)
  assert.doesNotMatch(p.read('hooks/hooks.json'), /tasks_session_start/)
  const changed = p.json('.mcp.json')
  changed.mcpServers.unclassified = stdio
  write(join(p.dir, '.mcp.json'), changed)
  ok(p.run(...args))
  assert.equal(keys().length, 6)
  ok(p.run('--from', REPO, '--remove', 'all'))
  assert.deepEqual(keys(), ['clock', 'unclassified'])
})

test('--auto keeps an excluded Codex launcher dormant until its publisher changes', async () => {
  const p = plugin({ [codex]: manifest, 'clock.mjs': read(join(HERE, 'auto-server.mjs')),
    '.mcp.json': mcp({ clock: { command: 'node', args: ['./clock.mjs', 'empty'], cwd: '.' } }) })
  ok(p.run(...probeArgs, 'events'))
  const home = mkdtempSync(join(scratch, 'home-'))
  const cwd = join(home, 'plugins/cache/local', manifest.name, manifest.version)
  cpSync(p.dir, cwd, { recursive: true })
  const { excludedLauncher } = await import('../../../polyfills/events/codex/src/bundle-kit/inventory.ts')
  const entry = join(cwd, 'lib/events/helper.js')
  assert.equal(excludedLauncher(entry, home, 'events'), 'acme-deploys-events')
  const input = [
    ['server/discover', {}], ['initialize', { protocolVersion: '2025-11-25' }], ['tools/list', {}],
    ['tools/call', { name: 'events_session_start' }], ['tools/call', { name: 'watch_event' }]
  ].map(([method, params], id) => JSON.stringify({ jsonrpc: '2.0', id, method, params })).join('\n') + '\n'
  const replies = ok(spawnSync(process.execPath, [entry, '--bundled'], { cwd, input, timeout: 5000,
    encoding: 'utf8', env: { HOME: home, CODEX_HOME: home, PATH: '' } })).trim().split('\n').map(line => JSON.parse(line))
  assert.equal(replies[0].error.code, -32601)
  assert.equal(replies[1].result.serverInfo.name, 'acme-deploys-events')
  assert.deepEqual(replies[2].result.tools, [])
  assert.equal(replies[3].result.isError, false)
  assert.equal(replies[4].error.code, -32601)
  const config = json(join(cwd, '.mcp.json'))
  config.mcpServers.clock.args[1] = 'events'
  write(join(cwd, '.mcp.json'), config)
  assert.equal(excludedLauncher(entry, home, 'events'), undefined)
})

test('Streamable HTTP discovers extensions and Apps, isolating sessions and refusing redirects', async t => {
  const { probeServer } = createRequire(import.meta.url)(SCRIPT)
  const calls = []
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const b of req) chunks.push(b)
    const { id, method } = JSON.parse(Buffer.concat(chunks))
    calls.push([req.url, method, req.headers['mcp-session-id'], req.headers.authorization])
    if (req.url === '/redirect') return res.writeHead(307, { location: '/other' }).end()
    if (req.url === '/oversize') return res.writeHead(200, { 'content-type': 'application/json' }).end(' '.repeat(4194305))
    if (req.url === '/modern') {
      res.setHeader('content-type', 'application/json')
      return res.end(JSON.stringify({ jsonrpc: '2.0', id, result: { supportedVersions: ['2026-07-28'],
        capabilities: { extensions: { 'io.modelcontextprotocol/events': {} } } } }))
    }
    if (method === 'server/discover') return res.writeHead(400).end()
    if (method === 'notifications/initialized') return res.writeHead(202).end()
    if (method === 'initialize') res.setHeader('mcp-session-id', req.url.slice(1))
    const result = method === 'initialize' ? { protocolVersion: '2025-11-25',
      capabilities: { resources: {}, tools: {}, extensions: { 'io.modelcontextprotocol/skills': {} } } }
      : { tools: [{ name: 'plot', _meta: { ui: { resourceUri: 'ui://plot' } } }] }
    res.setHeader('content-type', 'text/event-stream')
    res.write(': ready\r\n\r\n')
    res.end('data: ' + JSON.stringify({ jsonrpc: '2.0', id, result }) + '\r\n\r\n')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close(); server.closeAllConnections() })
  const probe = name => probeServer({ url: 'http://127.0.0.1:' + server.address().port + '/' + name })
  const both = await Promise.all(['first', 'second'].map(probe))
  for (const [i, name] of ['first', 'second'].entries()) {
    assert.deepEqual([...both[i].found].sort(), ['apps', 'skills'])
    assert.deepEqual(calls.filter(row => row[0] === '/' + name).map(row => row.slice(1)), [
      ['server/discover', undefined, undefined], ['initialize', undefined, undefined],
      ['notifications/initialized', name, undefined], ['tools/list', name, undefined],
    ])
  }
  assert.deepEqual([...(await probe('modern')).found], ['events'])
  await assert.rejects(probe('redirect'))
  assert(!calls.some(row => row[0] === '/other'))
  await assert.rejects(probe('oversize'), /Oversize/)
})

test('HTTP probes reject unsafe and unresolved targets before network access', async () => {
  const { probeServer } = createRequire(import.meta.url)(SCRIPT)
  for (const url of ['http://example.org/mcp', 'https://user:password@example.org/mcp',
    'https://example.org/$TOKEN', 'https://example.org/mcp#fragment', 'file:///mcp']) {
    await assert.rejects(probeServer({ url }), /Unsupported HTTP probe address/)
  }
})

test('a check of a plugin with a step left says so beside "Everything matches"', () => {
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ bare: { command: 'node', args: ['bare.mjs'] } }) })
  const from = ['--from', bundleSource().source]
  ok(p.run(...from, 'events'))
  const out = ok(p.run(...from, '--check'))
  assert.match(out, /^Everything matches\. A run would change no file\. What is left for you is below\.\n/)
  assert.match(out, /Left for you: bare: no "cwd"/)
  write(join(p.dir, '.mcp.json'), { mcpServers: { ...p.json('.mcp.json').mcpServers, bare: stdio } })
  assert.match(ok(p.run(...from, '--check')), /^Everything matches\. A run would change no file\.\n/)
})

test('a refresh names the version it moves a copy from', () => {
  const f = bundleSource()
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ clock: stdio }) })
  assert.match(ok(p.run('--from', f.source, 'events')), /events bundled, version 0\.9\.0, lib\/events/)
  write(f.description('codex'), { ...json(f.description('codex')), version: '0.10.0' })
  assert.match(p.run('--from', f.source, '--check').stdout, /events bundled, version 0\.9\.0 → 0\.10\.0, lib\/events/)
  assert.match(ok(p.run('--from', f.source)), /events bundled, version 0\.9\.0 → 0\.10\.0, lib\/events/)
  assert.match(ok(p.run('--from', f.source)), /events bundled, version 0\.10\.0, lib\/events/)
})

for (const host of Object.keys(ownerFiles)) test('a change for ' + host + ' ends with how to try it', () => {
  const p = plugin(ownerFiles[host])
  const from = ['--from', REPO]
  const line = new RegExp(`\\n\\nTo try it in your own ${host === 'copilot' ? 'Copilot CLI' : '[A-Z][A-Za-z ]+'}, run:\\n\\n    node add-polyfill\\.cjs try --host ${host}\\n$`)
  assert.match(ok(p.run(...from, '--host', host, 'events')), line)
  // A run that changes nothing, a preview and a removal leave it out.
  for (const args of [[], ['--check'], ['--remove', 'all']]) assert.doesNotMatch(p.run(...from, '--host', host, ...args).stdout, /To try it/)
})

/** Where try puts its files, for a plugin and a temporary folder of the test's own. */
function trying(p, ...args) {
  const tmp = p.dir + '-tmp'
  mkdirSync(tmp, { recursive: true })
  const run = spawnSync(process.execPath, [SCRIPT, 'try', ...args], { cwd: p.dir, encoding: 'utf8', env: { ...process.env, TMPDIR: tmp, TEMP: tmp, TMP: tmp } })
  const [folder] = readdirSync(tmp)
  return { ...run, folder: folder && join(realpathSync(tmp), folder), left: readdirSync(tmp) }
}

test('try links the plugin into a marketplace for hosts that install from one', () => {
  const p = plugin({ [claude]: manifest, [codex]: manifest, 'plugin.json': manifest, '.mcp.json': mcp({ clock: stdio }) }, listing)
  const before = contents(p.dir)
  const { stdout, stderr, status, folder } = trying(p, '--host', 'claude-code,codex,copilot')
  assert.equal(status, 0, stderr)
  assert.deepEqual(contents(p.dir), before)
  assert.match(folder, /agentpolyfill-try-[a-f0-9]{12}$/)
  assert.equal(realpathSync(join(folder, 'acme-deploys')), realpathSync(p.dir))
  const name = 'acme-deploys-try'
  assert.deepEqual(json(join(folder, '.github/plugin/marketplace.json')),
    { name, owner: { name: 'acme-deploys' }, plugins: [{ name: 'acme-deploys', source: './acme-deploys', description: 'Deploys', version: '1.0.0' }] })
  assert.deepEqual(json(join(folder, '.agents/plugins/marketplace.json')), { name, plugins: [{ name: 'acme-deploys',
    source: { source: 'local', path: './acme-deploys' }, category: 'Developer Tools', policy: { installation: 'AVAILABLE' } }] })
  // Claude Code refuses a hooks module it reaches through a link out of the marketplace, so it opens the folder itself.
  assert.equal(existsSync(join(folder, '.claude-plugin')), false)
  for (const line of [`claude --plugin-dir ${realpathSync(p.dir)}`,
    `codex plugin marketplace add ${folder}`, 'codex plugin add acme-deploys@acme-deploys-try',
    `copilot plugin marketplace add ${folder}`, 'copilot plugin install acme-deploys@acme-deploys-try']) {
    assert.ok(stdout.includes('\n    ' + line + '\n'), line + '\n' + stdout)
  }
  // Each host says how it takes an edit. What was installed can be taken out again.
  assert.equal(stdout.match(/edit/g).length >= 3, true)
  assert.equal(stdout.match(/To take it out again:/g).length, 2)
  assert.match(stdout, /None of these commands has been run\./)
})

test('try gives Claude Code a copy to install when the plugin carries Apps', () => {
  const p = plugin({ [claude]: manifest, '.git/HEAD': 'ref\n', 'server.mjs': 'one\n' })
  const f = bundleSource()
  writeClaudeFamily(f.source, 'apps')
  ok(p.run('--from', f.source, 'apps'))
  const { stdout, stderr, status, folder } = trying(p)
  assert.equal(status, 0, stderr)
  const market = join(folder, 'claude-code')
  assert.deepEqual(json(join(market, '.claude-plugin/marketplace.json')).plugins[0].source, './acme-deploys')
  assert.equal(lstatSync(join(market, 'acme-deploys')).isSymbolicLink(), false)
  assert.equal(read(join(market, 'acme-deploys/server.mjs')), 'one\n')
  assert.equal(existsSync(join(market, 'acme-deploys/.git')), false)
  for (const line of [`claude plugin marketplace add ${market}`, 'claude plugin install acme-deploys@acme-deploys-try', 'claude plugin uninstall acme-deploys@acme-deploys-try']) {
    assert.ok(stdout.includes('\n    ' + line + '\n'), line + '\n' + stdout)
  }
  assert.doesNotMatch(stdout, /--plugin-dir/)
  assert.match(stdout, /After an edit, run this command again/)
  write(join(p.dir, 'server.mjs'), 'two\n')
  trying(p)
  assert.equal(read(join(market, 'acme-deploys/server.mjs')), 'two\n')
})

test('try keeps one folder per plugin and follows the plugin’s name', () => {
  const p = plugin({ [codex]: manifest })
  const first = trying(p)
  assert.equal(first.status, 0, first.stderr)
  write(join(p.dir, codex), { ...manifest, name: 'renamed' })
  const second = trying(p)
  assert.equal(second.folder, first.folder)
  assert.deepEqual(second.left.length, 1)
  assert.equal(json(join(second.folder, '.agents/plugins/marketplace.json')).name, 'renamed-try')
  assert.deepEqual(readdirSync(second.folder).sort(), ['.agents', 'renamed'])
})

test('try refuses a folder it did not make', { skip: process.platform === 'win32' }, () => {
  const p = plugin({ [codex]: manifest })
  const { folder } = trying(p)
  const elsewhere = mkdtempSync(join(p.root, 'elsewhere-'))
  rmSync(folder, { recursive: true })
  symlinkSync(elsewhere, folder)
  const again = trying(p)
  assert.equal(again.status, 1)
  assert.match(again.stderr, /is not a folder of yours/)
  assert.deepEqual(readdirSync(elsewhere), [])
})

test('try prints the folder itself for hosts that load one, and writes nothing for them', () => {
  for (const [host, lines] of Object.entries({
    'claude-code': ['claude --plugin-dir DIR'], pi: ['pi -e DIR'], muse: ['muse plugins install DIR', 'muse plugins approve acme-deploys'], antigravity: ['agy plugin install DIR'],
    opencode: ['{ "plugins": ["DIR"] }'], hermes: ['cp -R DIR/. "${HERMES_HOME:-$HOME/.hermes}/plugins/acme-deploys"', 'hermes plugins enable acme-deploys'],
  })) {
    const p = plugin(ownerFiles[host])
    const { stdout, stderr, status, left } = trying(p, '--host', host)
    assert.equal(status, 0, stderr)
    assert.deepEqual(left, [], host)
    if (process.platform !== 'win32') for (const line of lines) assert.ok(stdout.includes('\n    ' + line.replace('DIR', realpathSync(p.dir)) + '\n'), line + '\n' + stdout)
  }
})

test('try says which copies will not run yet, and that Copilot CLI needs --experimental', () => {
  const p = plugin({ [codex]: manifest, 'plugin.json': manifest, '.mcp.json': mcp({ clock: stdio }) })
  ok(p.run('--from', REPO, 'events@copilot,codex'))
  const ready = trying(p)
  assert.match(ready.stdout, /\n    copilot --experimental\n/)
  assert.doesNotMatch(ready.stdout, /will not run/)
  rmSync(join(p.dir, p.json('.codex-plugin/.add-polyfill.json').bundles.events.folder), { recursive: true })
  assert.match(trying(p).stdout, /The events copy for Codex will not run yet\. To see why, run:\n\n    node add-polyfill\.cjs doctor\n/)
})

test('try takes --plugin and --host only', () => {
  for (const args of [['events'], ['--check'], ['--auto'], ['--from', REPO]]) {
    const run = trying(plugin(), ...args)
    assert.equal(run.status, 1)
    assert.match(run.stderr, /Conflicting options/)
  }
})

test('the first help is short, and --all has every option', () => {
  const help = (...args) => ok(spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' }))
  const short = help('help')
  assert.ok(short.split('\n').length <= 32, short)
  for (const word of ['--auto', 'try', 'doctor', 'list', 'check', 'update', 'remove', 'help --all']) assert.ok(short.includes(word), word)
  assert.equal(short, help('--help'))
  const every = help('help', '--all')
  // The options the command reads are the ones it describes.
  const source = read(SCRIPT)
  const known = [...source.match(/^const (?:VALUES|SWITCHES|CHOICES|LIST_FLAGS) = .*$/gm).join('\n').matchAll(/'(--[a-z-]+)'/g)].map(match => match[1])
  for (const flag of known) assert.ok(every.includes(flag), flag)
  assert.match(help('help', '--host', 'copilot', '--from', REPO), /Copilot CLI\n  Can bundle: /)
})

test('a mistyped command or option names the one that was meant, before anything is read', () => {
  const p = plugin({})
  for (const [word, meant] of [['install', 'add'], ['upgrade', 'update'], ['status', 'doctor'], ['uninstall', 'remove'], ['ls', 'list'], ['test', 'try'], ['docter', 'doctor'], ['updat', 'update']]) {
    fails(p, [word], new RegExp(`There is no "${word}" command\\. Did you mean ${meant}\\? See --help\\.`))
  }
  fails(p, ['--autoo'], /Unknown option --autoo\. Did you mean --auto\?/)
  fails(p, ['--bundle', 'events'], /Unknown option --bundle\. See --help --all\./)
})

test('--offer without a name keeps the copies a plugin has', () => {
  const p = plugin()
  const from = ['--from', bundleSource().source]
  ok(p.run(...from, 'events'))
  fails(p, [...from, '--offer'], /--offer would replace the events copy with a question to install it\. Name what to offer, for example:\n\n    node add-polyfill\.cjs --offer events\n/)
  ok(p.run(...from, '--offer', 'events'))
  // With offers only, a run without names refreshes them.
  assert.match(ok(p.run(...from, '--offer')), /Nothing changed/)
})

test('the guide starts from the polyfills the server code uses', { skip: !canDriveTerminal }, () => {
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ clock: sourceCommand('./clock.mjs'), jobs: sourceCommand('./jobs.mjs', 'job-started') }),
    'clock.mjs': read(join(EXAMPLES, 'codex/server.mjs')), 'jobs.mjs': read(join(HERE, 'report-server.mjs')) })
  const run = terminalRun(p, ['add', '--from', REPO], [[formQuestion, '\r'], [confirmQuestion, '\r']])
  assert.equal(run.status, 0, run.output)
  assert.match(run.output, /Your server code uses events, tasks, files, so they are selected\./)
  assert.match(run.output, /\[x\] events \(Codex\)/)
  assert.match(run.output, /\[ \] skills \(Codex\)/)
  assert.deepEqual(Object.keys(p.json('.codex-plugin/.add-polyfill.json').bundles).sort(), ['events', 'files', 'tasks'])
  // Reading the code starts no server.
  assert.equal(existsSync(join(p.dir, 'job-started')), false)
})

test('Enter on an empty list of polyfills asks again', { skip: !canDriveTerminal }, () => {
  const p = plugin()
  const run = terminalRun(p, ['add', '--from', REPO], [[formQuestion, '\r'], ['Select at least one with Space.', ' \r'], [confirmQuestion, 'n\r']])
  assert.equal(run.status, 0, run.output)
  assert.match(run.output, /This run will set up:\n  events \(Claude Code\)/)
})

/** Run the command with a file loaded first, which can stand in for a clock or stop the process. */
function preloaded(p, code, args) {
  const file = join(scratch, 'preload.cjs')
  write(file, code)
  return spawnSync(process.execPath, ['--require', file, SCRIPT, ...args], { cwd: p.dir, encoding: 'utf8' })
}

test('hints older than a week leave check and update passing, and naming a family ends the record of them', () => {
  const clock = { command: 'node', args: ['./clock.mjs', 'empty'], cwd: '.' }
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ feed: autoServer('events'), clock }), 'clock.mjs': read(join(HERE, 'auto-server.mjs')) })
  ok(p.run(...probeArgs))
  assert.deepEqual(p.json('lib/events/bundle.json').skipServers, ['clock'])
  assert.doesNotMatch(ok(p.run('--from', REPO, '--check')), /hints/)
  const later = 'const now = Date.now; Date.now = () => now() + 8 * 86400000'
  const before = snapshot(p.root)
  for (const args of [['--check'], []]) {
    const output = ok(preloaded(p, later, ['--from', REPO, ...args]))
    assert.match(output, /the hints --auto left about your MCP servers are more than 7 days old/)
  }
  assert.deepEqual(snapshot(p.root), before)
  // Asked to look at the servers, a check still fails until they are looked at again.
  assert.equal(preloaded(p, later, [...probeArgs, '--check']).status, 1)
  // An update still brings back what the copy lost.
  write(join(p.dir, 'clock.mjs'), '// changed')
  rmSync(join(p.dir, 'lib/events/README.md'))
  assert.match(ok(p.run('--from', REPO)), /lib\/events\/README\.md: copied/)
  assert.ok(existsSync(join(p.dir, 'lib/events/README.md')))
  hintsOutOfDate(p)
  ok(p.run('--from', REPO, 'events'))
  assert.equal(p.json('.codex-plugin/.add-polyfill.json').bundles.events.probe, undefined)
  assert.doesNotMatch(ok(p.run('--from', REPO, '--check')), /hints/)
})

test('an OpenCode copy stays while a module of the author\'s imports it', () => {
  const own = `export default { id: '${manifest.name}', server: async () => ({}) }\n`
  const wrapped = `const original = { id: '${manifest.name}', server: async () => ({}) }\nimport { withEvents as wrap } from "../vendor/events/bundled.mjs"\nexport default wrap(original, "${manifest.name}")\n`
  const files = { 'package.json': { ...manifest, type: 'module', exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } } },
    'dist/index.d.ts': 'export default {}\n', 'dist/index.js': own }
  const from = ['--from', REPO, '--host', 'opencode']
  const load = p => spawnSync(process.execPath, ['--input-type=module', '-e', 'await import("./dist/index.js")'], { cwd: p.dir, encoding: 'utf8' })
  const p = plugin(files)
  const before = contents(p.dir)
  const added = ok(p.run(...from, 'events'))
  assert.match(added, /events bundled.*It starts working once the step below is done\./)
  assert.match(added, /If OpenCode loads \.\/dist\/index\.js for export \./)
  assert.doesNotMatch(added, /index\.d\.ts|could not read one id/)
  write(join(p.dir, 'dist/index.js'), wrapped)
  assert.doesNotMatch(ok(p.run(...from)), /Left for you|step below/)
  checkedAgain(p, from)
  const during = snapshot(p.root)
  const waiting = ok(p.run(...from, '--remove', 'events'))
  assert.match(waiting, /events is still loaded from vendor\/events, so the copy stays until the step below is done\.\nNothing changed\./)
  assert.match(waiting, /In dist\/index\.js, remove these lines:\n\n    import \{ withEvents as wrap \} from "\.\.\/vendor\/events\/bundled\.mjs"\n    export default wrap\(original, "acme-deploys"\)\n/)
  assert.deepEqual(snapshot(p.root), during)
  assert.equal(load(p).status, 0, load(p).stderr)
  write(join(p.dir, 'dist/index.js'), own)
  assert.match(ok(p.run(...from, '--remove', 'events')), /events removed\./)
  assert.deepEqual(contents(p.dir), before)
  // The same holds when an offer takes the copy's place, and a copy deleted by hand is named.
  const swapped = plugin({ ...files, 'dist/index.js': wrapped })
  ok(swapped.run(...from, 'events'))
  assert.match(ok(swapped.run(...from, '--offer', 'events')), /Your plugin still loads the events copy\. In dist\/index\.js, remove these lines/)
  assert.equal(load(swapped).status, 0)
  const gone = plugin({ ...files, 'dist/index.js': wrapped })
  ok(gone.run(...from, 'events'))
  rmSync(join(gone.dir, 'vendor/events'), { recursive: true })
  assert.match(ok(gone.run(...from, '--remove', 'events')), /Your plugin still imports the deleted copy\.\nIn dist\/index\.js, remove these lines/)
})

test('two OpenCode copies are wrapped by one set of lines, and leave one at a time', () => {
  const own = `export default { id: '${manifest.name}', server: async () => ({}) }\n`
  const p = plugin({ 'package.json': { ...manifest, type: 'module', exports: { '.': { import: './dist/index.js' } } }, 'dist/index.js': own })
  const from = ['--from', REPO, '--host', 'opencode']
  const load = () => spawnSync(process.execPath, ['--input-type=module', '-e',
    'const { default: plugin } = await import("./dist/index.js"); console.log(plugin.id, typeof plugin.server)'], { cwd: p.dir, encoding: 'utf8' })
  const follow = lines => write(join(p.dir, 'dist/index.js'), own.replace('export default', 'const original =') + lines)
  const added = ok(p.run(...from, 'events', 'skills'))
  const steps = [...added.matchAll(/use these lines:\n\n((?: {4}.*\n)+)/g)].map(match => match[1].replaceAll('    ', ''))
  assert.equal(steps.length, 1, added)
  assert.equal(steps[0].match(/^export default /gm).length, 1)
  assert.equal(added.match(/It starts working once the step below is done\./g).length, 2, added)
  follow(steps[0])
  assert.equal(load().stdout, `${manifest.name} function\n`, load().stderr)
  assert.doesNotMatch(ok(p.run(...from)), /Left for you|step below/)
  // Taking one out keeps the other's call.
  for (const name of ['events', 'skills']) {
    const waiting = ok(p.run(...from, '--remove', name))
    const gone = waiting.match(/remove (?:this line|these lines):\n\n((?: {4}.*\n)+)/)[1].split('\n').map(line => line.trim()).filter(Boolean)
    let text = readFileSync(join(p.dir, 'dist/index.js'), 'utf8')
    for (const line of gone) text = text.replace(line + '\n', line.startsWith('export default') ? 'export default original\n' : '')
    const change = waiting.match(/Change this line:\n\n {4}(.*)\n\nto:\n\n {4}(.*)\n/)
    assert.equal(Boolean(change), name === 'events', waiting)
    if (change) text = text.replace(change[1], change[2])
    write(join(p.dir, 'dist/index.js'), text)
    assert.match(ok(p.run(...from, '--remove', name)), new RegExp(name + ' removed\\.'))
    assert.equal(load().stdout, `${manifest.name} function\n`, load().stderr)
  }
})

test('an OpenCode offer names the lines that still load it, and its module goes once they are out', () => {
  const tui = 'export default { id: "acme", setup(context) {\n} }\n'
  const loads = "import { offerPolyfills } from '../offer-polyfill.mjs'\nexport default { id: 'acme', setup(context) {\n  void offerPolyfills(context)\n} }\n"
  const files = { 'package.json': { ...manifest, exports: { '.': './server.js', './tui': './src/tui.js' }, files: ['src', 'server.js'] },
    'server.js': `export default { id: '${manifest.name}' }\n`, 'src/tui.js': tui }
  const step = /Your plugin still loads offer-polyfill\.mjs, which offers nothing now\. In src\/tui\.js, remove these lines:\n\n    import \{ offerPolyfills \} from '\.\.\/offer-polyfill\.mjs'\n    void offerPolyfills\(context\)\n/
  for (const swap of [false, true]) {
    const p = plugin(files)
    const before = contents(p.dir)
    ok(p.run('events@opencode', '--offer'))
    write(join(p.dir, 'src/tui.js'), loads)
    if (swap) assert.match(ok(p.run('--from', REPO, 'events@opencode')), step)
    const output = ok(p.run('--remove', 'all', '--host', 'opencode'))
    assert.match(output, step)
    assert.ok(existsSync(join(p.dir, 'offer-polyfill.mjs')))
    write(join(p.dir, 'src/tui.js'), tui)
    assert.match(ok(p.run('--remove', 'all', '--host', 'opencode')), /offer-polyfill\.mjs: removed the unused offer module/)
    assert.deepEqual(contents(p.dir), before)
  }
})

const lockOf = p => join(realpathSync(tmpdir()), `agentpolyfill-${process.getuid?.() ?? ''}-${sha256(realpathSync(p.dir)).slice(0, 32)}.lock`)

test('two runs in one plugin follow each other, and both are kept', async () => {
  for (let i = 0; i < 3; i++) {
    const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ clock: stdio }) })
    const codes = await Promise.all(['events', 'tasks'].map(async form => {
      const child = spawn(process.execPath, [SCRIPT, form, '--from', REPO], { cwd: p.dir, stdio: 'ignore' })
      return (await once(child, 'close'))[0]
    }))
    assert.deepEqual(codes, [0, 0])
    assert.deepEqual(Object.keys(p.json('.mcp.json').mcpServers).sort(), ['acme-deploys-events', 'acme-deploys-tasks', 'clock'])
    assert.deepEqual(Object.keys(p.json('.codex-plugin/.add-polyfill.json').bundles).sort(), ['events', 'tasks'])
    assert.equal(existsSync(lockOf(p)), false)
  }
})

test('a run waits for the one before it, says so when that takes long, and takes over from one that is gone', () => {
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ clock: stdio }) })
  const lock = lockOf(p)
  // Each look at the clock is a second later, so the wait is over at once.
  const fast = 'const now = Date.now; let n = 0; Date.now = () => now() + 1000 * n++'
  const before = snapshot(p.root)
  try {
    write(lock, process.pid + ' other')
    const busy = preloaded(p, fast, ['events', '--from', REPO])
    assert.equal(busy.status, 1)
    assert.match(busy.stderr, new RegExp(`Waiting for another run in this plugin to finish\\.\\n.*Another run of this command is still working on this plugin \\(process ${process.pid}\\)\\. Wait for it to finish`))
    assert.equal(read(lock), process.pid + ' other')
    assert.deepEqual(snapshot(p.root), before)
    // Reading needs no lock.
    ok(p.run('--list'))
    const gone = spawnSync(process.execPath, ['-e', '']).pid
    write(lock, gone + ' other')
    ok(p.run('events', '--from', REPO))
    assert.equal(existsSync(lock), false)
    // A process number that now belongs to another program holds nothing.
    write(lock, process.pid + ' other')
    const old = new Date(Date.now() - 120000)
    utimesSync(lock, old, old)
    ok(p.run('tasks', '--from', REPO))
    assert.equal(existsSync(lock), false)
    fails(p, ['nope', '--from', REPO], /Unknown polyfill/)
    assert.equal(existsSync(lock), false)
  } finally { rmSync(lock, { force: true }) }
})

test('a run killed at any file change is undone by the next, which then finishes', { skip: process.platform === 'win32' }, () => {
  const files = { [claude]: manifest, [codex]: { ...manifest, mcpServers: './.mcp.json' }, '.mcp.json': mcp({ clock: stdio }), 'hooks/hooks.json': { hooks: {} } }
  const stop = at => `const fs = require('node:fs'); let n = 0
    for (const name of ['renameSync', 'unlinkSync', 'writeFileSync']) { const real = fs[name]
      fs[name] = (file, ...rest) => { if (!String(file).endsWith('.lock') && ++n === ${at}) process.kill(process.pid, 'SIGKILL'); return real(file, ...rest) } }
    process.on('exit', () => fs.writeSync(2, 'changes ' + n))`
  const add = ['server-cards', '--from', REPO]
  const remove = ['--remove', 'all', '--from', REPO]
  const whole = plugin(files)
  const start = contents(whole.dir)
  const count = args => Number(/changes (\d+)/.exec(preloaded(whole, stop(0), args).stderr)[1])
  const steps = count(add)
  const finished = contents(whole.dir)
  const removal = count(remove)
  assert.deepEqual(contents(whole.dir), start)
  let undone = 0
  function interrupted(args, at, from, to) {
    const p = plugin(files)
    if (from !== start) ok(p.run(...add))
    assert.equal(preloaded(p, stop(at), args).signal, 'SIGKILL')
    // Whatever a manifest names is there.
    for (const file of [p.existing(codex)?.mcpServers, p.existing(claude)?.hooks]) assert.ok(!file || existsSync(join(p.dir, file)), file)
    const state = existsSync(join(p.dir, '.add-polyfill-run.json')) || existsSync(join(p.dir, '.add-polyfill-run-done.json'))
    if (state) fails(p, ['--check', '--from', REPO], /An earlier run was stopped while it changed files here/)
    const next = p.run(...args)
    ok(next)
    if (/An earlier run was stopped while it changed files\..* back as/.test(next.stderr)) undone++
    assert.deepEqual(contents(p.dir), to)
  }
  for (let at = 1; at <= steps; at += 3) interrupted(add, at, start, finished)
  for (let at = 2; at <= removal; at += 3) interrupted(remove, at, finished, start)
  assert.ok(undone > 5, String(undone))
})

test('a file edited after a killed run is kept, with the earlier version named', { skip: process.platform === 'win32' }, () => {
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ clock: stdio }) })
  const kill = "const fs = require('node:fs'); const real = fs.renameSync; fs.renameSync = (from, to) => { if (to.endsWith('done.json')) process.kill(process.pid, 'SIGKILL'); return real(from, to) }"
  assert.equal(preloaded(p, kill, ['server-cards', '--from', REPO]).signal, 'SIGKILL')
  const edited = { ...p.json('.mcp.json'), note: 'mine' }
  write(join(p.dir, '.mcp.json'), edited)
  const next = p.run('--from', REPO, 'server-cards')
  const saved = /\.mcp\.json was edited after an earlier run was stopped, so it was left as it is\. (\S+\.original) holds the version from before that run/.exec(next.stderr)?.[1]
  assert.ok(saved, next.stderr)
  assert.deepEqual(p.json(saved), mcp({ clock: stdio }))
  assert.equal(p.json('.mcp.json').note, 'mine')
  // A journal names only files of this plugin.
  const outside = join(scratch, 'outside.txt')
  write(outside, 'theirs')
  write(join(p.dir, '.add-polyfill-run.json'), { files: [{ file: relative(p.dir, outside), original: relative(p.dir, outside), temp: relative(p.dir, join(scratch, '.add-polyfill-' + '0'.repeat(36))), before: false, next: sha256('theirs') }] })
  p.run('--from', REPO)
  assert.equal(read(outside), 'theirs')
  assert.equal(existsSync(join(p.dir, '.add-polyfill-run.json')), false)
})

test('files the command cannot read or change are named in plain words', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => {
  const p = plugin({ [codex]: manifest, '.mcp.json': mcp({ clock: stdio }) })
  const locked = (name, mode, message) => {
    const file = join(p.dir, name)
    const { mode: was } = statSync(file)
    chmodSync(file, mode)
    try {
      const ran = p.run('server-cards', '--from', REPO)
      assert.equal(ran.status, 1)
      assert.match(ran.stderr, message)
      assert.doesNotMatch(ran.stderr, /EACCES|ENOENT/)
    } finally { chmodSync(file, was) }
  }
  const before = contents(p.dir)
  locked(codex, 0o000, /No permission to read \.codex-plugin\/plugin\.json\./)
  locked('.mcp.json', 0o444, /No permission to change \.mcp\.json\./)
  locked('.codex-plugin', 0o555, /No permission to change \.codex-plugin\./)
  locked('.', 0o555, /No permission to change this folder\./)
  assert.deepEqual(contents(p.dir), before)
  fails(p, ['--capabilities', 'missing.json'], /: There is no missing\.json\. Nothing was changed\.\n$/)
  write(join(p.dir, 'bad.json'), '{')
  fails(p, ['--capabilities', 'bad.json'], /bad\.json is not valid JSON/)
})

test('the size of a large copy is printed before it is written, and the guide gives the sizes of the others', () => {
  const p = plugin(ownerFiles.pi)
  const size = /^Pi: the apps copy in vendor\/apps takes about (\d+) MiB/m
  const first = ok(p.run('--from', REPO, 'apps'))
  assert.match(first, size)
  assert.ok(first.search(size) < first.indexOf('apps bundled'))
  assert.doesNotMatch(ok(p.run('--from', REPO)), size)
  assert.doesNotMatch(ok(plugin(ownerFiles.pi).run('--from', REPO, 'events')), /takes about/)
  const sizes = new Map()
  for (const family of readdirSync(join(REPO, 'polyfills'))) {
    for (const host of readdirSync(join(REPO, 'polyfills', family), { withFileTypes: true })) {
      const file = join(REPO, 'polyfills', family, host.name, 'bundle-manifest.json')
      if (!host.isDirectory() || !existsSync(file)) continue
      // Between a version change and its release, the sizes of the downloads are not known.
      if (json(file).files.some(item => item.url && item.sha256 === null)) continue
      const total = json(file).files.reduce((sum, item) => sum + (item.size ?? statSync(join(dirname(file), item.from)).size), 0)
      sizes.set(family + '@' + host.name, total / 1024)
    }
  }
  const guide = read(join(REPO, 'site/guide/plugin-authors.md')).replace(/\s+/g, ' ')
  const [, low, high, pi, claudeCode] = /take about (\d+) KiB to ([\d.]+) MiB each, except for Apps: about (\d+) MiB on Pi and about (\d+) MiB on Claude Code/.exec(guide)
  const near = (value, said) => assert.ok(Math.abs(value - said) <= said * 0.1, `${value} is not about ${said}`)
  near(sizes.get('apps@pi') / 1024, Number(pi))
  if (sizes.has('apps@claude-code')) near(sizes.get('apps@claude-code') / 1024, Number(claudeCode))
  const others = [...sizes].filter(([name]) => !name.startsWith('apps@')).map(([, size]) => size)
  near(Math.min(...others), Number(low))
  near(Math.max(...others) / 1024, Number(high))
})

test("the Cursor sample's server speaks the revision it is asked for", () => {
  // Cursor's command line refuses a server that answers with a revision it does not know.
  const ask = protocolVersion => JSON.parse(spawnSync(process.execPath, [join(EXAMPLES, 'cursor/publisher.mjs')], {
    input: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion } }) + '\n', encoding: 'utf8',
  }).stdout).result.protocolVersion
  assert.equal(ask('2025-06-18'), '2025-06-18')
  assert.equal(ask('2025-11-25'), '2025-11-25')
  assert.equal(ask('2099-01-01'), '2025-11-25')
})
