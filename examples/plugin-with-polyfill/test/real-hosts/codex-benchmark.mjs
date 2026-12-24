// Offline, signed-out app-server. Count CLI invocations separately from the
// second helper wave that Codex itself launches for mcpServerStatus/list.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { fixture, repo, tools as expectedTools, write } from './common.mjs'
import { withRpc } from './rpc.mjs'

const unified = process.argv.includes('--unified')
const dual = unified || process.argv.includes('--dual')
const auto = dual || process.argv.includes('--auto')
const bin = process.env.CODEX_BIN || process.env.PATH.split(delimiter).map(dir => join(dir, 'codex')).find(existsSync)
assert.ok(bin, 'Set CODEX_BIN to the Codex CLI')
const root = realpathSync(mkdtempSync(join(tmpdir(), 'publisher-bench-')))
const market = join(root, 'market'), home = join(root, 'codex'), wrappers = join(root, 'bin')
const owners = dual ? ['garden'] : ['garden', 'orchard', 'park']
const proxy = 'http://127.0.0.1:1'
const env = { HOME: root, CODEX_HOME: home, TMPDIR: join(root, 'tmp'), PATH: wrappers + delimiter + process.env.PATH,
  HTTP_PROXY: proxy, HTTPS_PROXY: proxy, ALL_PROXY: proxy, NO_PROXY: '127.0.0.1,localhost',
  XDG_CACHE_HOME: join(root, 'cache'), XDG_CONFIG_HOME: join(root, 'config'), XDG_DATA_HOME: join(root, 'data'),
  GIT_ALLOW_PROTOCOL: 'file', DISABLE_AUTOUPDATER: '1', OTEL_SDK_DISABLED: 'true' }
const exec = (exe, ...args) => execFileSync(exe, args, { cwd: root, env, timeout: 30000, encoding: 'utf8' })
const quote = s => "'" + s.replaceAll("'", "'\\''") + "'"
const lines = file => existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf8').split('\n').filter(Boolean) : []
const requests = method => owners.flatMap(name => lines(name + '.log')).filter(row => JSON.parse(row).method === method).length
function snapshot() {
  return { cli: lines('cli').length, helpers: lines('node').filter(path => path.startsWith('./lib/')).length,
    servers: lines('starts').length }
}
async function check() {
  const metrics = { host: 'codex', auto, unified, dual, version: exec(bin, '--version').trim(), publishers: owners.length }
  let decision = 'no', questions = 0, fileQuestions = 0
  const fileServer = unified ? 'garden-tasks' : 'garden-files'
  await withRpc({ bin, root, env, quiet: true, problem: message => { throw Error(message) },
    elicit(params) {
      if (dual && params.message.includes('file-only')) {
        assert.equal(params.serverName, fileServer)
        assert.match(params.message, /gardenjobs/)
        assert.match(params.message, /slow/)
        fileQuestions++
        return { action: 'accept', content: { decision: 'no' }, _meta: null }
      }
      assert.equal(params.serverName, 'garden-tasks')
      assert.match(params.message, /gardenjobs[\s\S]*long[\s\S]*benchmark/)
      questions++
      return { action: 'accept', content: { decision }, _meta: null }
    }
  }, ['app-server'], async rpc => {
    const started = performance.now()
    const { thread } = await rpc('thread/start', { cwd: root, ephemeral: true, approvalPolicy: 'on-request', sandbox: 'read-only' })
    metrics.threadMs = Math.round(performance.now() - started)
    const call = async (tool, args = {}, server = 'garden-tasks') => {
      const result = await rpc('mcpServer/tool/call', { threadId: thread.id, server, tool, arguments: args })
      return result.content.map(c => c.text).join('\n')
    }
    metrics.startup = snapshot()
    for (const phase of ['first', 'repeat']) {
      const at = performance.now()
      const [answer, files] = await Promise.all([
        call('list_task_servers'), dual && call('list_file_servers', {}, fileServer)
      ])
      if (dual) assert.match(files, /gardenjobs/)
      if (phase === 'first') {
        metrics.catalogMs = Math.round(performance.now() - started)
        metrics.initialGets = lines('cli').filter(line => line === 'mcp get').length
        metrics.discoveryToolCalls = requests('tools/call')
        assert.equal(metrics.discoveryToolCalls, 0)
      }
      metrics[phase] = { ...snapshot(), ms: Math.round(performance.now() - at) }
      for (const owner of owners) assert.ok(answer.includes(owner + 'jobs: offers Tasks'), answer)
    }
    assert.equal(metrics.repeat.servers, metrics.first.servers, 'a repeated listing reopened the publisher')
    if (!auto) assert.equal(metrics.first.helpers, owners.length * 3, 'excluded families started a Codex helper')
    if (dual) {
      assert.equal(requests('tools/call'), 0, 'listing must never invoke a tool')
      assert.equal(metrics.first.helpers, unified ? 1 : 2)
      assert.ok(metrics.first.servers <= 3, 'expected at most one host and two family connections')
      assert.ok(metrics.initialGets <= 2, 'redundant effective MCP configuration reads')
      assert.equal(metrics.first.cli, metrics.repeat.cli, 'repeat listing queried Codex again')
      const refused = await call('call_file_tool', { server: 'gardenjobs', tool: 'slow', arguments: { text: 'file-only' } }, fileServer)
      assert.match(refused, /chose not to call/)
      assert.equal(fileQuestions, 1)
      assert.equal(requests('tools/call'), 0, 'a refused Files call reached the publisher')
    }
    const args = { server: 'gardenjobs', tool: 'long', arguments: { text: 'benchmark' } }
    assert.match(await call('start_task', args), /chose not to start/)
    assert.equal(requests('tools/call'), 0)
    decision = 'start'
    const accepted = await call('start_task', args)
    const task = accepted.match(/t-[a-f0-9]{6}/)?.[0]
    assert.ok(task, accepted)
    await call('cancel_task', { task })
    assert.equal(questions, 2)
    metrics.starts = requests('tools/call')
    metrics.cancellations = requests('tasks/cancel')
    assert.equal(metrics.starts, 1)
    assert.equal(metrics.cancellations, 1)
    const before = performance.now()
    let cursor
    const rows = []
    do {
      const page = await rpc('mcpServerStatus/list', { threadId: thread.id, cursor })
      rows.push(...page.data.filter(row => owners.some(owner => row.name.startsWith(owner + '-'))))
      cursor = page.nextCursor
    } while (cursor)
    const tools = rows.flatMap(row => Object.keys(row.tools))
    if (dual) assert.deepEqual([...tools].sort(), [...expectedTools.tasks, ...expectedTools.files].sort())
    assert.equal(tools.filter(name => name === 'start_task').length, 1)
    assert.equal(tools.filter(name => name === 'list_file_servers').length, dual ? 1 : 0)
    assert.ok(!tools.some(name => ['list_event_types', 'list_skills'].includes(name)))
    metrics.status = { ...snapshot(), ms: Math.round(performance.now() - before), tools: tools.length,
      schemaBytes: Buffer.byteLength(JSON.stringify(rows.map(row => row.tools))) }
  })
  console.log(JSON.stringify(metrics))
  assert.ok(metrics.first.helpers >= owners.length && metrics.first.cli > 0, 'launcher counters are missing')
  assert.ok(metrics.status.schemaBytes < 12000, 'redundant family schemas reached the model')
  // Generous wall-clock ceilings catch hangs on shared runners. The exact
  // process, schema, call and lookup budgets above catch smaller regressions.
  assert.ok(metrics.catalogMs < 15000, 'cold catalog exceeded 15 seconds')
  assert.ok(metrics.repeat.ms < 1500, 'a warm local listing took over 1.5 seconds')
  assert.ok(metrics.first.cli < 60, 'repeated launcher discovery exceeded the startup budget')
}

try {
  mkdirSync(env.TMPDIR)
  mkdirSync(wrappers)
  for (const [name, exe] of [['node', process.execPath], ['codex', resolve(bin)]]) {
    const log = quote(join(root, name === 'codex' ? 'cli' : 'node'))
    writeFileSync(join(wrappers, name), `#!/bin/sh\nprintf '%s\\n' "${name === 'codex' ? '$1 $2' : '$1'}" >> ${log}\nexec ${quote(exe)} "$@"\n`, { mode: 0o755 })
  }
  write(join(home, 'config.toml'), [
    'check_for_update_on_startup = false', 'model = "local"', 'model_provider = "fixture"',
    '[model_providers.fixture]', 'name = "Local fixture"', 'base_url = "http://127.0.0.1:1/v1"',
    'wire_api = "responses"', 'requires_openai_auth = false', '[analytics]', 'enabled = false', '[feedback]', 'enabled = false'
  ].join('\n'))
  write(join(market, '.agents/plugins/marketplace.json'), { name: 'local-tasks', plugins: owners.map(name => ({
    name, source: { source: 'local', path: './' + name }, category: 'Developer Tools', policy: { installation: 'AVAILABLE' }
  })) })
  for (const name of owners) {
    const dir = join(market, name), key = name + 'jobs'
    write(join(dir, '.codex-plugin/plugin.json'), { name, version: '1.0.0', description: 'Garden', mcpServers: './.mcp.json' })
    let source = readFileSync(fixture, 'utf8')
    if (dual) source = source.replace('process.env.FIXTURE_LOG', JSON.stringify(join(root, name + '.log')))
      .replace('c.extensions = { [EXT]: {} }', "c.extensions = { [EXT]: {}, 'io.modelcontextprotocol/files': {} }")
    write(join(dir, 'jobs.mjs'), source + '\nappendFileSync(' + JSON.stringify(join(root, 'starts')) + ', process.pid + "\\n")\n')
    write(join(dir, '.mcp.json'), { mcpServers: { [key]: { command: 'node', args: ['./jobs.mjs'], cwd: '.',
      ...(!dual && { env: { FIXTURE_LOG: join(root, name + '.log') } }) } } })
    if (!auto) write(join(dir, 'capabilities.json'), { servers: { [key]: ['tasks'] } })
    exec(process.execPath, join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs'), '--from', repo, '--plugin', dir,
      '--host', 'codex', ...(unified ? ['--unified'] : []), ...(auto ? ['--auto', '--probe'] : ['--capabilities', join(dir, 'capabilities.json'),
        'events', 'skills', 'tasks', 'files', 'ard', 'server-cards', '--origin', 'https://example.org']))
    if (auto) {
      const state = JSON.parse(readFileSync(join(dir, '.codex-plugin/.add-polyfill.json'), 'utf8'))
      assert.deepEqual(Object.keys(state.bundles).sort(), dual ? ['files', 'tasks'] : ['tasks'])
      assert.deepEqual(lines(name + '.log').map(line => JSON.parse(line).method), ['server/discover'])
    }
  }
  exec(bin, 'plugin', 'marketplace', 'add', market)
  for (const owner of owners) exec(bin, 'plugin', 'add', owner + '@local-tasks')
  for (const name of ['cli', 'node', 'starts']) write(join(root, name), '')
  await check()
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 5 })
}
