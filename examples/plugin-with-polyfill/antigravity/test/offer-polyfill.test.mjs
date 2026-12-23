// The two command hooks take JSON on stdin. The eager server speaks MCP on
// stdio. Each plugin copy shares only the temporary home for its test.
import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const example = fileURLToPath(new URL('../', import.meta.url))
const id = 'ec33ebf9-0cba-4100-8142-c61503f6c587'
const later = 'ec33ebf9-0cba-4100-8142-c61503f6c588'
const url = ext => 'https://github.com/idosal/AgentPolyfill/tree/main/polyfills/' + ext + '/antigravity/plugin'
const manual = ext => 'agy plugin install ' + url(ext)
const json = file => JSON.parse(readFileSync(file, 'utf8'))
const write = (file, value) => writeFileSync(file, JSON.stringify(value))

// A plugin list row from CLI 1.5.25. A locally installed copy also has
// source "antigravity", regardless of who published it.
function row(home, name, enabled = true) {
  const skills = name === 'mcp-skills'
  return { name, enabled, version: skills ? '0.1.1' : '0.1.0', source: 'antigravity',
    path: join(home, '.gemini/config/plugins', name), skills: [skills ? 'mcp-skills' : 'events'],
    mcpServers: [skills ? 'skills' : 'events'], hooks: [skills ? 'mcp-skills-approval' : 'mcp-events-conversation'] }
}

function world(t) {
  const home = mkdtempSync(join(tmpdir(), 'agy-offer-test-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const bin = join(home, 'bin')
  const workspace = join(home, 'workspace')
  const config = join(home, '.gemini/config')
  const state = join(home, '.gemini/agentpolyfill/plugin-offers/offered.json')
  for (const dir of [bin, workspace]) mkdirSync(dir)
  symlinkSync(process.execPath, join(bin, 'node'))
  const env = { HOME: home, PATH: bin }
  const cli = join(bin, 'agy')
  write(join(home, 'rows'), [])
  write(join(home, 'packages'), { [url('events')]: row(home, 'mcp-events'), [url('skills')]: row(home, 'mcp-skills'),
    [url('files')]: row(home, 'mcp-files') })
  writeFileSync(cli, `#!/usr/bin/env node
const fs = require('node:fs'), p = require('node:path')
const file = name => p.join(process.env.HOME, name)
const args = process.argv.slice(2)
fs.appendFileSync(file('commands'), JSON.stringify(args) + '\\n')
if (args.join(' ') === 'plugin list --json') {
  process.stdout.write(fs.readFileSync(file('rows')))
} else if (args.length === 3 && args[0] === 'plugin' && args[1] === 'install') {
  if (args[2] === process.env.FAIL) { console.error('Error: install failed'); process.exit(1) }
  const item = JSON.parse(fs.readFileSync(file('packages')))[args[2]]
  if (!item) process.exit(2)
  if (process.env.NOOP) process.exit(0)
  const rows = JSON.parse(fs.readFileSync(file('rows')))
  rows.push(item)
  fs.writeFileSync(file('rows'), JSON.stringify(rows))
  console.log('  [ok]    ' + item.name)
  for (const component of ['skills', 'mcpServers', 'hooks'])
    console.log('          ✔ ' + component.padEnd(12) + ': 1 installed (' + item[component][0] + ')')
  console.log('          Installed to ' + item.path)
} else process.exit(2)
`, { mode: 0o700 })

  function plugin(name = 'example-with-polyfill', wanted = ['mcp-events'], serverKey) {
    const root = join(home, name)
    mkdirSync(root)
    copyFileSync(join(example, 'offer-polyfill.mjs'), join(root, 'offer-polyfill.mjs'))
    write(join(root, 'plugin.json'), { name })
    write(join(root, 'polyfills.json'), wanted)
    const eager = 'mcp_' + name + '_' + (serverKey ?? 'deps') + '_offer'
    function input(event, opts = {}) {
      const conversationId = opts.conversationId ?? id
      const artifacts = join(home, '.gemini', opts.surface ?? 'antigravity', 'brain', conversationId)
      return { hookEventName: event, cwd: workspace, conversationId, workspacePaths: [workspace],
        transcriptPath: join(artifacts, '.system_generated/logs/transcript.jsonl'),
        artifactDirectoryPath: artifacts, modelName: 'gemini-test', lastUserInput: 'hello',
        ...(event === 'PreToolUse' && { stepIdx: 3, toolCall: { id: 'toolu_01', name: eager, args: { toolSummary: 'Offer optional plugins' } } }),
        ...opts.fields }
    }
    function hook(mode, payload) {
      return new Promise((resolve, reject) => {
        const child = execFile(process.execPath, ['./offer-polyfill.mjs', mode, ...(serverKey ? [serverKey] : [])], { cwd: root, env, timeout: 10000 },
          (err, stdout) => { if (err) reject(err); else { try { resolve(JSON.parse(stdout)) } catch (e) { reject(e) } } })
        child.stdin.end(JSON.stringify(payload))
      })
    }
    function rpc(messages) {
      const run = spawnSync(process.execPath, [join(root, 'offer-polyfill.mjs'), 'server'], {
        cwd: workspace, env, input: messages.map(m => JSON.stringify({ jsonrpc: '2.0', ...m })).join('\n') + '\n',
        encoding: 'utf8', timeout: 10000,
      })
      assert.equal(run.status, 0, run.stderr)
      return run.stdout.trim().split('\n').map(JSON.parse)
    }
    const init = { id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } } }
    const initialized = { method: 'notifications/initialized' }
    const call = (args = {}) => rpc([init, initialized, { id: 2, method: 'tools/call', params: { name: 'offer', arguments: args } }])[1].result
    const start = opts => hook('start', input('SessionStart', opts))
    const gate = opts => hook('gate', input('PreToolUse', opts))
    return { root, eager, start, gate, call, list: () => rpc([init, initialized, { id: 2, method: 'tools/list' }]) }
  }
  const runs = () => existsSync(join(home, 'commands')) ? readFileSync(join(home, 'commands'), 'utf8').trim().split('\n').map(JSON.parse) : []
  const installs = () => runs().filter(argv => argv[1] === 'install')
  return { home, bin, env, cli, config, workspace, state, plugin, runs, installs, rows: rows => write(join(home, 'rows'), rows) }
}

const hint = out => out.injectSteps?.[0]?.systemMessage?.systemMessage
const notice = result => result.content.map(c => c.text).join('\n')

test('the installed entries launch both hooks and expose only the eager offer tool', async t => {
  const w = world(t), p = w.plugin()
  assert.equal(json(join(example, 'plugin.json')).name, 'example-with-polyfill')
  assert.deepEqual(json(join(example, 'polyfills.json')), ['mcp-events'])
  const hooks = json(join(example, 'hooks.json'))['polyfill-offer']
  assert.equal(hooks.SessionStart[0].command, 'node ./offer-polyfill.mjs start')
  assert.equal(hooks.PreToolUse[0].hooks[0].command, 'node ./offer-polyfill.mjs gate')
  assert.equal(hooks.PreToolUse[0].matcher, p.eager)
  const server = json(join(example, 'mcp_config.json')).mcpServers.deps
  assert.deepEqual([server.command, ...server.args], ['node', '${PLUGIN_ROOT}/offer-polyfill.mjs', 'server'])
  assert.equal(server.tools.offer.eager, true)
  const [hello, list] = p.list()
  assert.equal(hello.result.protocolVersion, '2025-11-25')
  assert.deepEqual(list.result.tools.map(tool => tool.name), ['offer'])
  assert.deepEqual(w.runs(), [])
})

test('the hint offers one tool and the card names the plugin, source and choices in order', async t => {
  const w = world(t), p = w.plugin()
  const start = await p.start()
  assert.equal(start.injectSteps.length, 1)
  assert.ok(hint(start).includes(p.eager))
  const card = await p.gate()
  assert.equal(card.decision, 'force_ask')
  assert.match(card.reason, /example-with-polyfill.*mcp-events.*AgentPolyfill \(github\.com\/idosal\/AgentPolyfill, an independent community project\)/)
  assert.match(card.reason, /Not now.*[Aa]pprove/s)
  assert.ok(card.reason.includes(manual('events')))
  assert.deepEqual(w.installs(), [])
})

test('only the approved call installs, exactly once, even after removal or from another plugin', async t => {
  const w = world(t), p = w.plugin(), other = w.plugin('another-plugin')
  assert.equal(p.call().isError, true)
  assert.equal(p.call({ ticket: '0'.repeat(64) }).isError, true)
  await p.start()
  const card = await p.gate()
  assert.equal(other.call(card.overwrite).isError, true)
  assert.deepEqual(w.installs(), [])
  assert.match(notice(p.call(card.overwrite)), /mcp-events.*new conversation/is)
  w.rows([])
  assert.equal(p.call(card.overwrite).isError, true)
  assert.deepEqual(await other.start({ conversationId: later }), {})
  assert.deepEqual(w.installs(), [['plugin', 'install', url('events')]])
})

for (const outcome of ['denial (Not now)', 'dismissal', 'unanswered card']) {
  test(outcome + ' never reaches the tool or installs; an unconfirmed answer can be offered again', async t => {
    const w = world(t), p = w.plugin(), other = w.plugin('another-plugin')
    await p.start()
    const card = await p.gate()
    assert.equal(card.decision, 'force_ask')
    assert.ok(card.reason.includes(manual('events')))
    // All three outcomes have the same observable host behavior: no tools/call.
    assert.deepEqual(await other.start(), {})
    assert.equal((await p.gate()).decision, 'deny')
    const record = json(w.state)
    assert.deepEqual(record.asked, [])
    record.pending.expires = Date.now() - 1
    write(w.state, record)
    assert.equal(p.call(card.overwrite).isError, true)
    assert.ok(hint(await other.start({ conversationId: later })))
    assert.deepEqual(w.installs(), [])
  })
}

for (const [label, enabled] of [['installed', true], ['turned off', false]]) {
  test(label + ' copies from any publisher suppress the offer', async t => {
    const w = world(t), p = w.plugin()
    w.rows([row(w.home, 'mcp-events', enabled)])
    assert.deepEqual(await p.start(), {})
    assert.notEqual((await p.gate()).decision, 'force_ask')
    assert.deepEqual(w.installs(), [])
  })
}

test('a workspace copy from another source counts even if the CLI omits it', async t => {
  const w = world(t), p = w.plugin()
  const other = join(w.workspace, '.agents/plugins/another-folder')
  mkdirSync(other, { recursive: true })
  write(join(other, 'plugin.json'), { name: 'mcp-events', repository: 'https://example.org/plugins' })
  assert.deepEqual(await p.start(), {})
})

test('matching is exact; several missing polyfills share one card', async t => {
  const w = world(t), p = w.plugin('some-plugin', ['mcp-events', 'mcp-skills', 'mcp-files', 'mcp-events'])
  w.rows([row(w.home, 'acme-mcp-events')])
  await p.start()
  const card = await p.gate()
  assert.match(card.reason, /mcp-events.*mcp-skills.*mcp-files/)
  p.call(card.overwrite)
  assert.deepEqual(w.installs().map(args => args[2]), [url('events'), url('skills'), url('files')])
})

test('invalid, unsupported and already installed names never reach the card or an install', async t => {
  const w = world(t), p = w.plugin('some-plugin', ['mcp-events', 'mcp-skills', 'mcp-tasks', '../bad', '--bad', null, 'constructor', 'mcp-events;echo'])
  w.rows([row(w.home, 'mcp-skills', false)])
  await p.start()
  const card = await p.gate()
  assert.doesNotMatch(card.reason, /bad|tasks|skills|constructor|echo/)
  p.call(card.overwrite)
  assert.deepEqual(w.installs(), [['plugin', 'install', url('events')]])
})

test('a changed inventory after approval cannot add a second copy', async t => {
  const w = world(t), p = w.plugin()
  await p.start()
  const card = await p.gate()
  w.rows([row(w.home, 'mcp-events', false)])
  assert.match(notice(p.call(card.overwrite)), /already installed/)
  assert.deepEqual(w.installs(), [])
})

test('another tool, a lazy call and a caller-supplied ticket get no ticket', async t => {
  const w = world(t), p = w.plugin()
  for (const name of ['mcp_other_deps_offer', 'call_mcp_tool']) {
    assert.deepEqual(await p.gate({ fields: { toolCall: { name, args: {} } } }), { decision: 'allow' })
  }
  assert.notEqual((await p.gate({ fields: { toolCall: { name: p.eager, args: { ticket: 'made-up' } } } })).decision, 'force_ask')
  assert.deepEqual(w.installs(), [])
})

test('two simultaneous gate processes cannot raise two cards for the same polyfill', async t => {
  const w = world(t), plugins = [w.plugin('one'), w.plugin('two')]
  await Promise.all(plugins.map(p => p.start()))
  const replies = await Promise.all(plugins.map(p => p.gate()))
  assert.deepEqual(replies.map(r => r.decision).sort(), ['deny', 'force_ask'])
})

test('a headless, unidentified CLI or IDE run leaves the question and the record untouched', async t => {
  const w = world(t), p = w.plugin()
  for (const surface of ['antigravity-cli', 'antigravity-ide', 'unknown']) {
    assert.deepEqual(await p.start({ surface }), {})
    assert.equal((await p.gate({ surface })).decision, 'deny')
  }
  assert.equal(existsSync(w.state), false)
  assert.deepEqual(w.runs(), [])
  assert.ok(hint(await p.start()))
})

test('an uncertain inventory is retried next session', async t => {
  const w = world(t), p = w.plugin()
  for (const bad of [{ plugins: [] }, [row(w.home, 'other'), {}], [{ name: 'other', enabled: 'false' }]]) {
    w.rows(bad)
    assert.deepEqual(await p.start(), {})
    assert.notEqual((await p.gate()).decision, 'force_ask')
  }
  writeFileSync(join(w.home, 'rows'), '[')
  assert.deepEqual(await p.start(), {})
  w.rows([])
  assert.ok(hint(await p.start({ conversationId: later })))
})

test('without agy, an unreadable registry defers; both registry sources count and manual install is offered', async t => {
  const w = world(t), p = w.plugin('some-plugin', ['mcp-events', 'mcp-skills', 'mcp-server-cards'])
  rmSync(w.cli)
  assert.deepEqual(await p.start(), {})
  mkdirSync(join(w.config, 'plugins/mcp-skills'), { recursive: true })
  write(join(w.config, 'plugins/mcp-skills/plugin.json'), { name: 'mcp-skills' })
  write(join(w.config, 'config.json'), { plugins: { 'mcp-events': { enabled: false } } })
  assert.ok(hint(await p.start()))
  const card = await p.gate()
  assert.doesNotMatch(card.reason, /mcp-events|mcp-skills/)
  assert.ok(notice(p.call(card.overwrite)).includes(manual('server-cards')))
  assert.deepEqual(await p.start({ conversationId: later }), {})
})

test('install failure remembers the answer and gives the exact remaining command', async t => {
  const w = world(t), p = w.plugin('some-plugin', ['mcp-events', 'mcp-skills'])
  w.env.FAIL = url('skills')
  await p.start()
  const result = p.call((await p.gate()).overwrite)
  assert.equal(result.isError, true)
  assert.match(notice(result), /mcp-events.*new conversation/is)
  assert.ok(notice(result).includes(manual('skills')))
  assert.ok(!notice(result).includes(manual('events')))
  assert.deepEqual(await p.start({ conversationId: later }), {})
})

test('there is no reload operation or callback for a failure to load in the next conversation', async t => {
  const w = world(t), p = w.plugin()
  await p.start()
  const result = p.call((await p.gate()).overwrite)
  assert.match(notice(result), /new conversation/i)
  assert.doesNotMatch(notice(result), /already loaded|loaded successfully/i)
  // A server that fails to start still has the same installed plugin row.
  assert.deepEqual(await p.start({ conversationId: later }), {})
  assert.ok(w.runs().every(([group, verb]) => group === 'plugin' && ['list', 'install'].includes(verb)))
})

test('a local CLI terminal can offer; print, ACP and blanket approval cannot', async t => {
  const w = world(t), p = w.plugin(), cli = { surface: 'antigravity-cli' }
  // ps reports one ancestor's parent, controlling terminal and executable.
  writeFileSync(join(w.bin, 'ps'), `#!/usr/bin/env node
const args = process.argv.slice(2)
console.log(args.includes('command=') ? process.env.LAUNCH : '1 ttys005 /usr/bin/agy')
`, { mode: 0o700 })
  for (const args of ['-p hi', '--print=hi', '--prompt hi', 'acp', '--dangerously-skip-permissions',
    '-i fix the login bug -p', '-i fix it --dangerously-skip-permissions', '--model current fix the login bug']) {
    w.env.LAUNCH = '/usr/bin/agy ' + args
    assert.deepEqual(await p.start(cli), {})
    assert.equal((await p.gate(cli)).decision, 'deny')
  }
  assert.equal(existsSync(w.state), false)
  for (const args of ['', ' --continue', ' --mode auto', ' -i hello', ' -i fix the login bug', ' --prompt-interactive=fix the login bug --mode auto', ' --model current --effort high']) {
    w.env.LAUNCH = '/usr/bin/agy' + args
    assert.ok(hint(await p.start(cli)))
  }
  assert.equal((await p.gate(cli)).decision, 'force_ask')
})

test('the ticket cannot install a plugin added to the sidecar after the card', async t => {
  const w = world(t), p = w.plugin()
  await p.start()
  const card = await p.gate()
  write(join(p.root, 'polyfills.json'), ['mcp-events', 'mcp-skills'])
  p.call(card.overwrite)
  assert.deepEqual(w.installs(), [['plugin', 'install', url('events')]])
})

test('uncertainty after approval remembers the answer and gives the manual line', async t => {
  const w = world(t), p = w.plugin()
  await p.start()
  const card = await p.gate()
  w.rows({ changed: true })
  const result = p.call(card.overwrite)
  assert.equal(result.isError, true)
  assert.ok(notice(result).includes(manual('events')))
  assert.deepEqual(w.installs(), [])
  w.rows([])
  assert.deepEqual(await p.start({ conversationId: later }), {})
})

test('a global copy under another folder name counts even when the CLI lists the folder name', async t => {
  const w = world(t), p = w.plugin()
  const path = join(w.config, 'plugins/another-publisher')
  mkdirSync(path, { recursive: true })
  write(join(path, 'plugin.json'), { name: 'mcp-events' })
  w.rows([{ name: 'another-publisher', enabled: true, version: '0.1.0', path }])
  assert.deepEqual(await p.start(), {})
})

test('approval to show a manual command cannot install if agy appears while the card is open', async t => {
  const w = world(t), p = w.plugin()
  const executable = readFileSync(w.cli)
  rmSync(w.cli)
  mkdirSync(join(w.config, 'plugins'), { recursive: true })
  const card = await p.gate()
  assert.equal(card.decision, 'force_ask')
  writeFileSync(w.cli, executable, { mode: 0o700 })
  const result = p.call(card.overwrite)
  assert.ok(notice(result).includes(manual('events')))
  assert.ok(!result.isError)
  assert.deepEqual(w.installs(), [])
})

test('a successful exit without an installed row gives the line to retry', async t => {
  const w = world(t), p = w.plugin()
  w.env.NOOP = '1'
  const result = p.call((await p.gate()).overwrite)
  assert.equal(result.isError, true)
  assert.ok(notice(result).includes(manual('events')))
  assert.doesNotMatch(notice(result), /is installed\./)
})

test('a damaged history after the card cannot install and gives the manual command', async t => {
  const w = world(t), p = w.plugin()
  const card = await p.gate()
  writeFileSync(w.state, '{')
  const result = p.call(card.overwrite)
  assert.equal(result.isError, true)
  assert.ok(notice(result).includes(manual('events')))
  assert.deepEqual(w.installs(), [])
  assert.deepEqual(await p.start(), {})
})

test('an unrelated tool remains untouched even with an unreadable declaration', async t => {
  const w = world(t), p = w.plugin()
  writeFileSync(join(p.root, 'polyfills.json'), '')
  assert.deepEqual(await p.gate({ fields: { toolCall: { name: 'other_tool', args: {} } } }), { decision: 'allow' })
  assert.deepEqual(w.runs(), [])
})

test('a previously installed polyfill stays quiet after removal', async t => {
  const w = world(t), p = w.plugin()
  w.rows([row(w.home, 'mcp-events', false)])
  assert.deepEqual(await p.start(), {})
  w.rows([])
  assert.deepEqual(await p.start({ conversationId: later }), {})
})

test('an empty tool call can omit its arguments', async t => {
  const p = world(t).plugin()
  assert.equal((await p.gate({ fields: { toolCall: { name: p.eager } } })).decision, 'force_ask')
})

test('an existing server key can be kept and an overlong eager name stays quiet', async t => {
  const w = world(t), p = w.plugin('mine', ['mcp-events'], 'p')
  assert.ok(hint(await p.start()).includes('mcp_mine_p_offer'))
  assert.equal((await p.gate()).decision, 'force_ask')
  const separate = world(t).plugin('x'.repeat(50))
  assert.deepEqual(await separate.start(), {})
  assert.equal((await separate.gate()).decision, 'deny')
})

test('an unreadable declaration after approval records the answer and preserves its manual line', async t => {
  const w = world(t), p = w.plugin()
  const card = await p.gate()
  writeFileSync(join(p.root, 'polyfills.json'), '[')
  const result = p.call(card.overwrite)
  assert.equal(result.isError, true)
  assert.ok(notice(result).includes(manual('events')))
  assert.deepEqual(w.installs(), [])
  write(join(p.root, 'polyfills.json'), ['mcp-events'])
  assert.deepEqual(await p.start({ conversationId: later }), {})
  assert.deepEqual(json(w.state).asked, ['mcp-events'])
})
