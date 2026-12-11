// Bring AgentPolyfill polyfills with your GitHub Copilot CLI plugin.
//
// Copy this folder into the extensions directory named in your plugin.json.
// Name the polyfills your plugin uses in polyfills.json beside this file.
// In an experimental session with a person at the terminal, Copilot asks once
// whether to install the missing plugins. Install adds the marketplace, installs
// those plugins and requests a reload. Other answers leave them uninstalled.
//
// Guide: https://agentpolyfill.com/guide/plugin-authors
// Apache-2.0, https://github.com/idosal/AgentPolyfill

import { joinSession } from '@github/copilot-sdk/extension'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { accessSync, constants, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const repository = 'idosal/AgentPolyfill'
const marketplace = 'agent-polyfill'
const sources = [
  `GitHub: ${repository}`,
  `URL: https://github.com/${repository}`,
  `URL: git@github.com:${repository}`,
  `URL: ssh://git@github.com/${repository}`,
].map(source => source.toLowerCase())
const run = promisify(execFile)
const home = process.env.COPILOT_HOME?.trim() || join(process.env.HOME || homedir(), '.copilot')
const folder = join(home, 'agent-polyfill')
const record = join(folder, 'offered.json')
const read = file => JSON.parse(readFileSync(file, 'utf8'))
const validName = name => typeof name === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(name)
const series = names => names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names.at(-1)
const add = ['plugin', 'marketplace', 'add', repository]
const install = name => ['plugin', 'install', name + '@' + marketplace]
const manual = (names, needMarket = true) => [...(needMarket ? [add] : []), ...names.map(install)].map(args => 'copilot ' + args.join(' ')).join('\n')

/** A marketplace added from a clone counts when the clone's origin is this project's repository. */
function cloneOfProject(dir) {
  try {
    let section = ''
    for (const line of readFileSync(join(dir, '.git', 'config'), 'utf8').split(/\r?\n/)) {
      const header = /^\s*\[(.+)\]\s*$/.exec(line)
      if (header) section = header[1]
      const url = section === 'remote "origin"' && /^\s*url\s*=\s*(\S+)\s*$/.exec(line)?.[1]
      if (url) return /^(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)idosal\/AgentPolyfill(?:\.git)?\/?$/i.test(url)
    }
  } catch { /* Not a clone this file can read. */ }
  return false
}

// Prompt mode also advertises elicitation. The terminal registers its open
// session and holds a per-process lock. Ignore an entry left by an older run.
function terminalOpen(sessionId) {
  if (typeof sessionId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(sessionId)) return false
  try {
    const entry = read(join(home, 'open-sessions-state.json'))[sessionId]
    const lock = join(home, 'session-state', sessionId, 'inuse.' + process.ppid + '.lock')
    const created = statSync(lock).birthtimeMs
    return entry?.schemaVersion === 1 && created > 0 && Date.parse(entry.openedAt) >= Math.floor(created) &&
      readFileSync(lock, 'utf8').trim() === String(process.ppid)
  } catch {
    return false
  }
}

/** Use the host's CLI or an absolute executable path. Ignore relative PATH entries. */
function copilot() {
  const env = process.env
  const binary = process.platform === 'win32' ? 'copilot.exe' : 'copilot'
  const paths = (env.PATH || '').split(delimiter).filter(isAbsolute).map(dir => join(dir, binary))
  for (const path of [env.COPILOT_CLI_PATH, ...paths, join(homedir(), '.local/bin', binary), '/opt/homebrew/bin/copilot', '/usr/local/bin/copilot']) {
    if (!path || !isAbsolute(path)) continue
    try {
      accessSync(path, constants.X_OK)
      if (statSync(path).isFile()) return args => run(path, args, { timeout: 300000, maxBuffer: 4 * 1024 * 1024, windowsHide: true })
    } catch { /* Try the next executable. */ }
  }
}

/** A failed or partial listing cannot establish that a plugin is missing. */
async function installed(cli, session) {
  const { stdout, stderr } = await cli(['plugin', 'list', '--json'])
  const result = JSON.parse(stdout)
  const rows = Array.isArray(result) ? result : result.plugins
  const partial = !Array.isArray(result) && (!Array.isArray(result.errors) || result.errors.length > 0)
  if (stderr.trim() || partial || !complete(rows)) {
    throw new Error('Copilot could not list all installed plugins.')
  }
  // A separate CLI process does not inherit the terminal's --plugin-dir mounts.
  const live = await session.rpc.plugins.list()
  if (!complete(live.plugins)) {
    throw new Error('Copilot could not list the session plugins.')
  }
  return new Set([...rows, ...live.plugins].map(row => row.name))
}

const complete = rows => Array.isArray(rows) && rows.every(row => typeof row?.name === 'string' && row.name.length > 0)

/** A claim is visible before its owner checks for any others. Two live owners cannot both proceed. */
async function withClaim(fn) {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const mine = 'asking-' + process.pid + '-' + randomUUID()
  const file = join(folder, mine)
  // Another terminal can leave its question open for hours. Leave the offer for a later session.
  for (const giveUp = Date.now() + 5 * 60_000; Date.now() < giveUp;) {
    writeFileSync(file, '', { mode: 0o600 })
    try {
      const busy = readdirSync(folder).some(entry => {
        const pid = /^asking-(\d+)-[a-f0-9-]+$/.exec(entry)?.[1]
        if (!pid || entry === mine) return false
        try { process.kill(Number(pid), 0) } catch (e) {
          if (e.code === 'ESRCH') {
            rmSync(join(folder, entry), { force: true })
            return false
          }
        }
        return true
      })
      if (!busy) return await fn()
    } finally {
      rmSync(file, { force: true })
    }
    await delay(100 + Math.random() * 150)
  }
}

function remembered() {
  try {
    const names = read(record)
    if (!Array.isArray(names) || !names.every(validName)) throw new Error('Cannot read offered.json.')
    return names
  } catch (e) {
    if (e.code === 'ENOENT') return []
    throw e
  }
}

function remember(names) {
  const temp = record + '.' + process.pid
  try {
    writeFileSync(temp, JSON.stringify(names) + '\n', { mode: 0o600 })
    renameSync(temp, record)
  } finally {
    rmSync(temp, { force: true })
  }
}

async function offer(session) {
  const names = read(new URL('polyfills.json', import.meta.url))
  if (!Array.isArray(names)) return
  const wanted = [...new Set(names.filter(validName))]
  const root = process.env.COPILOT_PLUGIN_ROOT || fileURLToPath(new URL('../../', import.meta.url))
  const plugin = read(join(root, 'plugin.json')).name
  if (!wanted.length || typeof plugin !== 'string' || !plugin.trim() || /[\u0000-\u001f\u007f-\u009f]/.test(plugin)) return
  const cli = copilot()
  if (!cli) return
  const notice = message => session.log(message, { ephemeral: true })

  await withClaim(async () => {
    const previous = remembered()
    const fresh = wanted.filter(name => !previous.includes(name))
    if (!fresh.length) return
    const have = await installed(cli, session)
    const missing = fresh.filter(name => !have.has(name))
    const seen = [...previous, ...fresh]
    if (!missing.length) return remember(seen)

    const many = missing.length > 1
    const question = `${plugin} works with the ${series(missing)} plugin${many ? 's' : ''} from AgentPolyfill (github.com/idosal/AgentPolyfill, an independent community project), which ${many ? 'are' : 'is'} not installed. Install ${many ? 'them' : 'it'}?`
    // A thrown dialog had no one to ask. A null answer is the person's dismissal.
    const answer = await session.ui.select(question, ['Not now', 'Install'])
    try {
      remember(seen)
    } catch {
      return notice('Could not save your answer. Nothing was installed. To install later, run:\n' + manual(missing))
    }
    if (answer !== 'Install') return notice('Nothing was installed. To install later, run:\n' + manual(missing))

    let remaining = missing
    let needMarket = true
    const added = []
    try {
      // Someone may have installed a copy while the question was open.
      const now = await installed(cli, session)
      remaining = missing.filter(name => !now.has(name))
      if (!remaining.length) return notice('Already installed: ' + series(missing) + '.')
      const { stdout, stderr } = await cli(['plugin', 'marketplace', 'list', '--json'])
      const rows = JSON.parse(stdout)
      if (stderr.trim() || !Array.isArray(rows) || !rows.every(row => typeof row?.name === 'string' && typeof row.source === 'string')) {
        throw new Error('Copilot could not list the marketplaces.')
      }
      const registered = rows.filter(row => row.name === marketplace)
      needMarket = !registered.length
      const ours = row => sources.includes(row.source.toLowerCase().replace(/\/$/, '').replace(/\.git$/, '')) ||
        (/^local:\s*/i.test(row.source) && cloneOfProject(row.source.replace(/^local:\s*/i, '')))
      if (!registered.every(ours)) {
        throw new Error('A marketplace named ' + marketplace + ' is registered from another source. Check it with copilot plugin marketplace list --json.')
      }
      if (needMarket) await cli(add)
      for (const name of remaining) {
        await cli(install(name))
        added.push(name)
      }
    } catch (e) {
      const why = String(e.stderr || e.message).replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').trim().slice(0, 200)
      const failed = remaining.filter(name => !added.includes(name))
      await notice(`Could not install ${series(failed)}. ${why}\nTo install later, run:\n${manual(failed, needMarket)}`)
    }
    if (!added.length) return
    // Reload can restart this extension before the call returns.
    await notice('Installed ' + series(added) + '. Reloading plugins.')
    try {
      await session.rpc.plugins.reload()
    } catch {
      await notice('Installed ' + series(added) + '. To load in the next session, run:\ncopilot --experimental')
    }
  })
}

const session = await joinSession({})
if (session.capabilities.ui?.elicitation) {
  const ask = () => offer(session).catch(() => {})
  if (terminalOpen(session.sessionId)) {
    void ask()
  } else {
    // A newly opened terminal may finish registering after the extension joins.
    const off = session.on('user.message', ({ data, agentId }) => {
      if (!data || agentId != null || data.agentId != null || (data.source != null && data.source !== 'user')) return
      off()
      if (terminalOpen(session.sessionId)) void ask()
    })
  }
}
