// Bring AgentPolyfill polyfills with your Muse Code plugin.
//
// Copy this file and polyfills.json into your plugin's hooks/ folder. In
// .muse-plugin/plugin.json, add a SessionStart hook under capabilities.hooks
// with command ["node", "--disable-warning=ExperimentalWarning", "hooks/offer-polyfill.mjs"].
// Name the polyfills your plugin uses in the JSON array beside this file.
//
// On the first prompt in a terminal session, Muse shows one status notice
// for missing polyfills with the commands to install and approve them.
// The person runs those commands. Approvals take effect in a new session.
//
// Guide: https://agentpolyfill.com/guide/plugin-authors
// Apache-2.0, https://github.com/idosal/AgentPolyfill

import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { basename, delimiter, dirname, isAbsolute, join } from 'node:path'

const validName = name => typeof name === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(name)

async function offer() {
  // Older Node.js has no node:sqlite. Without it there is nowhere to record
  // the notice, so say nothing.
  const { DatabaseSync } = await import('node:sqlite')
  const input = JSON.parse(readFileSync(0, 'utf8'))
  const { MUSE_PLUGIN_ID: plugin, MUSE_PLUGIN_DATA_DIR: data, MUSE_SESSION_ID: session, MUSE_THREAD_ID: thread } = process.env
  if (input.hook_event_name !== 'SessionStart' || !session || input.session_id !== session || thread !== session) return
  if (!plugin || !data || !isAbsolute(data) || basename(data) !== plugin) return
  const museDir = dirname(dirname(dirname(data)))
  if (data !== join(museDir, 'plugins', 'data', plugin) || basename(museDir) !== 'muse') return

  const names = JSON.parse(readFileSync(new URL('polyfills.json', import.meta.url), 'utf8'))
  if (!Array.isArray(names)) return
  const wanted = [...new Set(names.filter(validName))]
  if (!wanted.length) return

  // Muse clears XDG_DATA_HOME in hooks. Its per-plugin directory identifies
  // the data home of this session, including a profile outside the default.
  const env = { ...process.env, XDG_DATA_HOME: dirname(museDir) }
  env.PATH = (env.PATH || '').split(delimiter).filter(isAbsolute).join(delimiter)
  if (!env.PATH) return
  function muse(args) {
    const result = spawnSync('muse', args, { env, encoding: 'utf8', timeout: 2000, maxBuffer: 4 * 1024 * 1024 })
    if (result.error || result.status !== 0 || result.stderr.trim()) return
    return JSON.parse(result.stdout)
  }

  // Exec and SDK sessions can run this same hook. Only the terminal's own
  // session id counts, even if another terminal is open in this workspace.
  const sessions = muse(['sessions', '--json'])?.sessions
  if (!Array.isArray(sessions) || !sessions.some(row => row?.sessionId === session && row.openedBy === 'tui')) return
  const rows = muse(['plugins', 'list', '--json'])?.plugins
  if (!Array.isArray(rows) || rows.some(row => typeof row?.record?.id !== 'string' || !row.record.id.trim())) return
  // A running session can outlive its plugin. An empty or different store
  // also cannot establish what is missing from the asking plugin's profile.
  if (!rows.some(row => row.record.id === plugin && row.record.enabled === true)) return
  const installed = new Set(rows.map(row => row.record.id))
  const missing = remember(DatabaseSync, join(museDir, 'agent-polyfill'), wanted, installed)
  if (!missing.length) return

  // Muse clips its status line to fit the terminal. Put the guide first.
  const message = [
    'agentpolyfill.com/guide/plugin-authors | ' + plugin + ' works with ' + missing.join(', ') +
      ' from AgentPolyfill (github.com/idosal/AgentPolyfill, an independent community project).',
    'To add ' + (missing.length === 1 ? 'it' : 'them') + ', run these in a shell and start a new Muse session.',
    'git clone https://github.com/idosal/AgentPolyfill',
    'muse plugins marketplace add agent-polyfill "$PWD/AgentPolyfill/muse-marketplace.json"',
    ...missing.flatMap(name => ['muse plugins install ' + name + '@agent-polyfill', 'muse plugins approve ' + name]),
  ]
  process.stdout.write(JSON.stringify({ systemMessage: message.join('\n') }))
}

// A transaction shares the record across plugins and concurrent sessions.
// Remember installed copies too, so removing a plugin does not offer it again.
function remember(DatabaseSync, dir, wanted, installed) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(dir, 'offered.sqlite'))
  try {
    db.exec('PRAGMA busy_timeout = 500')
    db.exec('BEGIN IMMEDIATE')
    db.exec('CREATE TABLE IF NOT EXISTS offered (name TEXT PRIMARY KEY)')
    const claim = db.prepare('INSERT OR IGNORE INTO offered (name) VALUES (?)')
    const missing = wanted.filter(name => claim.run(name).changes === 1 && !installed.has(name))
    db.exec('COMMIT')
    return missing
  } finally {
    db.close()
  }
}

// A listing or record we cannot read leaves the notice for another session.
try { await offer() } catch {}
