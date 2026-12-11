// The real CLI installs and inventories the plugin. Its installed commands speak MCP over stdio.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ardClient, choice, client, discover, hooks, json, owner, search, setup, shellWord } from './bundle-fixture.mjs'

const installed = join(homedir(), '.gemini')
const builtin = join(installed, 'antigravity-cli/builtin')
const agy = process.env.AGY_BIN ?? join(homedir(), '.local/bin/agy')
if (![agy, join(builtin, '.checksum'), '/usr/bin/sandbox-exec'].every(path => existsSync(path))) {
  console.error('SKIP: requires macOS sandbox-exec and the installed Antigravity CLI with its extracted runtime.')
  process.exit(77)
}
const home = realpathSync(mkdtempSync(join(tmpdir(), 'agy-ard-real-')))
try {
  const cli = join(home, '.gemini/antigravity-cli'), config = join(home, '.gemini/config')
  const plugins = join(config, 'plugins'), bin = join(home, 'bin')
  for (const dir of [plugins, bin, join(cli, 'log'), join(home, 'tmp')]) mkdirSync(dir, { recursive: true, mode: 0o700 })
  symlinkSync(builtin, join(cli, 'builtin'))
  const sdk = join(installed, 'config/node_modules/sidecar_sdk')
  if (existsSync(sdk)) {
    mkdirSync(join(config, 'node_modules'))
    symlinkSync(sdk, join(config, 'node_modules/sidecar_sdk'))
  }
  const profile = join(home, 'agy.sb')
  writeFileSync(profile, [
    '(version 1)', '(allow default)', '(deny network*)', '(deny file-write*)',
    '(allow file-write* (literal "/dev/null") (subpath ' + JSON.stringify(plugins) + ') (subpath ' + JSON.stringify(join(cli, 'log')) + ')',
    '(require-all (subpath ' + JSON.stringify(config) + ') (regex #"/mcp_config[.]json[.][a-f0-9-]+[.]tmp$"))',
    ...['config.json', '.migrated', 'import_manifest.json', 'mcp_config.json'].map(file => '(literal ' + JSON.stringify(join(config, file)) + ')'),
    '(literal ' + JSON.stringify(join(cli, 'cli.log')) + '))',
  ].join('\n'))
  const wrapped = join(bin, 'agy')
  writeFileSync(wrapped, '#!/bin/sh\nexec /usr/bin/sandbox-exec -f ' + shellWord(profile) + ' ' + shellWord(realpathSync(agy)) + ' "$@"\n', { mode: 0o700 })
  const env = { HOME: home, TMPDIR: join(home, 'tmp'), PATH: [bin, dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter), LANG: 'C' }
  const run = (...args) => execFileSync(wrapped, args, { cwd: home, env, timeout: 15000, killSignal: 'SIGKILL', encoding: 'utf8' })
  console.log('agy ' + run('--version').trim())
  const fixture = join(home, 'source')
  owner(fixture, 'docs-kit')
  setup(fixture, 'events')
  setup(fixture, 'ard', '--origin', 'http://127.0.0.1', '--registry', 'http://127.0.0.1/registry')
  run('plugin', 'validate', '--strict', fixture)
  run('plugin', 'install', fixture)
  rmSync(fixture, { recursive: true })
  const row = JSON.parse(run('plugin', 'list', '--json')).find(p => p.name === 'docs-kit' && p.enabled)
  assert.equal(row?.path, join(plugins, 'docs-kit'))
  assert.deepEqual(row.mcpServers.sort(), ['ar', 'ev'])
  const eager = json(join(row.path, 'mcp_config.json')).mcpServers.ar.tools
  assert.deepEqual(eager, { [discover]: { eager: true }, [search]: { eager: true }, enable: { eager: true } })
  assert.deepEqual(Object.keys(json(join(row.path, 'hooks.json'))).sort(), ['docs-kit-ard', 'docs-kit-events'])
  console.log('Validated and installed one plugin with both ARD and Events registrations.')

  const toolsOf = async (key, surface) => {
    const c = await client(row, env, key, surface)
    try { return await c.tools() } finally { await c.close() }
  }
  assert.deepEqual(await toolsOf('ar', 'cli'), [])
  const app = hooks(row, env)
  assert.match(JSON.stringify(app.hook('SessionStart')), /--choice on/)
  assert.deepEqual(app.hook('SessionStart'), {})
  choice(row, env, 'on')
  assert.deepEqual(await toolsOf('ar', 'cli'), [])
  const ard = await ardClient(row, env)
  try {
    assert.deepEqual(await ard.tools(), [discover, search])
    const denied = await ard.lookup('http://127.0.0.1:4317')
    assert.equal(denied.isError, true)
    assert.match(denied.content[0].text, /does not list/)
    const args = { query: 'find docs' }
    const card = ard.gate(search, args)
    assert.equal(card.decision, 'force_ask')
    assert.match(card.reason, /http:\/\/127[.]0[.]0[.]1\/registry\/search/)
    assert.ok(card.reason.includes(args.query))
    ard.hook('Stop')
    assert.equal((await ard.send(search, { ...args, ...card.overwrite })).isError, true)
  } finally { await ard.close() }
  const events = await toolsOf('ev', 'cli')
  assert.ok(events.includes('list_event_types') && !events.includes(discover) && !events.includes(search))
  console.log('Installed launchers listed both scoped ARD tools and the separate Events tools. The ARD gate asked for the exact search.')

  const full = fileURLToPath(new URL('../plugin', import.meta.url))
  run('plugin', 'install', full)
  assert.deepEqual(await toolsOf('ar', 'app'), [])
  console.log('The ARD copy withdrew after full-plugin installation.')
} finally { rmSync(home, { recursive: true, force: true }) }
