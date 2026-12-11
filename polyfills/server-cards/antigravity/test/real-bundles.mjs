// Validate and install in the real CLI, then exercise the installed launchers over MCP stdio.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { adapter, cardsClient, client, json, lookup, owner, setup, shellWord } from './bundle-fixture.mjs'

const installed = join(homedir(), '.gemini')
const builtin = join(installed, 'antigravity-cli/builtin')
const agy = process.env.AGY_BIN ?? join(homedir(), '.local/bin/agy')
if (![agy, join(builtin, '.checksum'), '/usr/bin/sandbox-exec'].every(path => existsSync(path))) {
  console.error('SKIP: requires macOS sandbox-exec and the installed Antigravity CLI with its extracted runtime.')
  process.exit(77)
}
const home = realpathSync(mkdtempSync(join(tmpdir(), 'agy-cards-real-')))
const web = createServer((req, res) => {
  const base = 'http://127.0.0.1:' + web.address().port
  const pages = {
    '/.well-known/ai-catalog.json': { specVersion: '1.0', entries: [{ identifier: 'urn:air:localhost:docs',
      type: 'application/mcp-server-card+json', url: base + '/card.json' }] },
    '/card.json': { $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
      name: 'com.example/docs', version: '1.0.0', title: 'Docs', description: 'Local documentation.',
      remotes: [{ type: 'streamable-http', url: base + '/mcp', headers: [{ name: 'X-Team', value: "O'Brien" }] }] },
  }
  res.writeHead(Object.hasOwn(pages, req.url) ? 200 : 404, { 'content-type': 'application/json' })
  res.end(JSON.stringify(pages[req.url] ?? {}))
})
try {
  await new Promise((resolve, reject) => web.once('error', reject).listen(0, '127.0.0.1', resolve))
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
  const origin = 'http://127.0.0.1:' + web.address().port
  const fixture = join(home, 'fixture')
  owner(fixture, 'docs-kit')
  setup(fixture, 'events')
  setup(fixture, 'server-cards', '--origin', origin)
  run('plugin', 'validate', '--strict', fixture)
  run('plugin', 'install', fixture)
  rmSync(fixture, { recursive: true })
  const row = JSON.parse(run('plugin', 'list', '--json')).find(p => p.name === 'docs-kit' && p.enabled)
  assert.equal(row?.path, join(plugins, 'docs-kit'))
  assert.deepEqual(row.mcpServers.sort(), ['ev', 'sc'])
  const commandHook = mode => ({
    type: 'command', timeout: 30,
    command: ['node', './lib/server-cards/server.mjs', '--agentpolyfill-server-cards-bundle', '--hook', mode].map(shellWord).join(' '),
  })
  assert.deepEqual(json(join(row.path, 'mcp_config.json')).mcpServers.sc.tools, { [lookup]: { eager: true }, enable: { eager: true } })
  assert.deepEqual(json(join(row.path, 'hooks.json'))['docs-kit-cards'], {
    PreToolUse: [{ matcher: 'mcp_docs-kit_sc_(cards_discover_mcp_servers|enable)', hooks: [commandHook('gate')] }],
    SessionStart: [commandHook('start')], PreInvocation: [commandHook('pre-invocation')], Stop: [commandHook('stop')],
  })
  console.log('Antigravity validated and installed both server keys, both eager Cards tools and the four Cards hooks.')
  const cards = await cardsClient(row, env)
  try {
    assert.deepEqual(await cards.tools(), ['cards_discover_mcp_servers'])
    const denied = await cards.lookup('https://unlisted.example.org')
    assert.equal(denied.isError, true)
    assert.match(denied.content[0].text, /does not list/)
    const file = join(config, 'mcp_config.json')
    const before = existsSync(file) ? json(file) : undefined
    const found = await cards.lookup(origin)
    assert.equal(found.isError, false, found.content[0].text)
    const command = found.content[0].text.match(/Antigravity add command for remote #0: (agy mcp add .+)$/m)?.[1]
    const expected = "agy mcp add --header " + shellWord("X-Team: O'Brien") + " 'docs' " + shellWord(origin + '/mcp')
    assert.equal(command, expected)
    assert.deepEqual(existsSync(file) ? json(file) : undefined, before)
    execFileSync('/bin/sh', ['-c', command], { env, cwd: home, timeout: 10000 })
    const added = json(file).mcpServers.docs
    assert.equal(added.serverUrl, origin + '/mcp')
    assert.deepEqual(added.headers, { 'X-Team': "O'Brien" })
    console.log('A loopback lookup left MCP configuration intact. Running its printed command separately added the expected URL and header.')
  } finally { await cards.close() }
  const events = await client(row, env, 'ev', 'cli')
  try {
    const tools = await events.tools()
    assert.ok(tools.includes('list_event_types'))
    assert.ok(!tools.includes('cards_discover_mcp_servers'))
  } finally { await events.close() }
  run('plugin', 'install', join(adapter, 'plugin'))
  const quiet = await client(row, env, 'sc', 'cli')
  try { assert.deepEqual(await quiet.tools(), []) } finally { await quiet.close() }
  console.log('Installed launchers listed their own tools on stdio. Cards stood down after full-plugin installation.')
} finally {
  if (web.listening) await new Promise(resolve => web.close(resolve))
  rmSync(home, { recursive: true, force: true })
}
