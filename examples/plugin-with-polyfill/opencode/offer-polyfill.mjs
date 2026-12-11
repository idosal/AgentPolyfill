// offer-polyfill.mjs: bring AgentPolyfill polyfills with your OpenCode plugin.
//
// Copy this file beside your package.json. Add "./tui": "./offer-polyfill.mjs"
// to its exports and name the polyfills in "agentPolyfill": ["mcp-events"].
// If you already export a terminal part, call this inside its setup(context):
//
//   import { offerPolyfills } from './offer-polyfill.mjs'
//   void offerPolyfills(context)
//
// In a local terminal, OpenCode asks once about the missing polyfills in its
// own dialog. Only Install adds them to the global OpenCode configuration.
// The module checks whether they loaded and gives the next step in a toast.
//
// Guide: https://agentpolyfill.com/guide/plugin-authors
// Apache-2.0, https://github.com/idosal/AgentPolyfill

import { execFile } from 'node:child_process'
import { dirname, isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import metadata from './package.json' with { type: 'json' }

const runFile = promisify(execFile)
const folders = new Map([
  ['mcp-events', 'events'],
  ['mcp-skills', 'skills'],
  ['mcp-files-opencode', 'files'],
  ['mcp-server-cards', 'server-cards'],
  ['ard-discovery', 'ard'],
])
const spec = name => `github:idosal/AgentPolyfill#main::path:polyfills/${folders.get(name)}/opencode/plugin`
const manual = name => `opencode plugin add '${spec(name)}'`
const later = names => names.map(manual).join('\n')
const reason = error => String(error?.stderr || error?.message || 'command failed').replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').trim().slice(0, 180)

export default {
  // A scoped npm name can contain a slash. OpenCode storage keys cannot.
  id: `offer-polyfill.${Buffer.from(metadata.name).toString('base64url')}`,
  setup(context) { void offerPolyfills(context) },
}

/** Adds the offer to a plugin's terminal setup. It never rejects: a host it does not recognise gets no offer. */
export async function offerPolyfills(context, options) {
  try { await offer(context, options) } catch { /* The offer is optional. */ }
}

async function offer(context, {
  manifest = metadata, interactive = process.stdin.isTTY && process.stdout.isTTY,
  argv = process.argv, run = runFile,
} = {}) {
  // --server can point through a local tunnel. Leave every explicit connection alone.
  if (!interactive || argv.some(arg => arg === '--server' || arg.startsWith('--server='))) return
  const location = context.location ?? context.data.location.default()
  if (typeof location?.directory !== 'string' || !isAbsolute(location.directory) || location.workspaceID) return
  const names = [...new Set(Array.isArray(manifest.agentPolyfill) ? manifest.agentPolyfill : [])]
    .filter(name => typeof name === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(name) && folders.has(name))
  if (!names.length) return
  const notice = (message, variant = 'info') => context.ui.toast.show({ message, variant, duration: 30000 })

  try {
    const [seen, update] = context.storage.store('polyfill-offers', { initial: {} })
    const fresh = names.filter(name => !reserved(seen[name]))
    if (!fresh.length) return
    const have = await inventory(context.client, location)
    if (!have) return

    // The store serializes updates across terminals. Reserve the question as
    // it opens so two terminals cannot both present it. A terminal that
    // exits before it gets an answer leaves the offer for a later session.
    const missing = []
    await update(draft => {
      for (const name of fresh) {
        if (reserved(draft[name])) continue
        if (have.has(name)) draft[name] = true
        else {
          draft[name] = process.pid
          missing.push(name)
        }
      }
    })
    if (!missing.length) return

    const title = `${manifest.name} works with\n${missing.join(', ')}.\nInstall for all projects from AgentPolyfill\n(github.com/idosal/AgentPolyfill,\nan independent community project)?`
    let answer
    try {
      answer = await context.ui.dialog.select({
        title, current: 'Not now',
        options: [{ title: 'Not now', value: 'Not now' }, { title: 'Install', value: 'Install' }],
      })
    } catch {
      // The dialog could not open. Leave the question for another session.
      await update(draft => { for (const name of missing) delete draft[name] })
      return
    }
    await update(draft => { for (const name of missing) draft[name] = true })
    if (answer !== 'Install') return notice(`Nothing was installed. To add later:\n${later(missing)}`)

    // The person may have left the question open while another install finished.
    const now = await inventory(context.client, location)
    if (!now) return notice(`Could not check installed plugins. To add later:\n${later(missing)}`, 'warning')
    const wanted = missing.filter(name => !now.has(name))
    if (!wanted.length) return notice('The selected plugins are already installed or turned off.')

    const installed = []
    const outcomes = []
    notice(`Installing ${wanted.join(', ')} from AgentPolyfill.`)
    for (const name of wanted) {
      try {
        // Use this OpenCode executable, even if PATH points to a different version.
        await run(process.execPath, ['plugin', 'add', spec(name)], { shell: false, timeout: 300000 })
        installed.push(name)
      } catch (error) {
        outcomes.push(`${name} could not be installed: ${reason(error)}\nTo add later:\n${manual(name)}`)
      }
    }
    const failed = outcomes.length > 0
    if (installed.length) {
      const active = await loaded(context.client, location, installed)
      for (const name of installed) outcomes.push(active.has(name)
        ? `${name} is installed and loaded.`
        : `${name} is installed. Reopen the project to retry loading it. From its folder, run:\nopencode`)
    }
    notice(outcomes.join('\n'), failed ? 'warning' : 'info')
  } catch (error) {
    notice(`Could not complete the polyfill offer: ${reason(error)}\nTo add later:\n${later(names)}`, 'warning')
  }
}

/** True for an answered offer or a question still open in a live terminal. */
function reserved(value) {
  if (value === true) return true
  if (!Number.isSafeInteger(value) || value <= 0) return false
  try {
    process.kill(value, 0)
    return true
  } catch (error) {
    return error.code !== 'ESRCH'
  }
}

/** OpenCode omits disabled plugins from its inventory. Its config entries retain the selectors. */
async function inventory(client, location) {
  try {
    const [{ data: rows, location: listed }, entries] = await Promise.all([
      client.plugin.list({ location }), client.config.get({ location }),
    ])
    if (listed?.directory !== location.directory || !Array.isArray(rows) || !rows.length || !Array.isArray(entries)) return
    const ids = new Set()
    const sources = new Set()
    for (const row of rows) {
      // An unidentified source could be a copy with a different package name.
      if (typeof row?.id !== 'string' || !row.id || !['active', 'failed'].includes(row.state?.status)) return
      ids.add(row.id)
      if (row.source?.type === 'package' || row.source?.type === 'local') {
        const source = row.source.type === 'package' ? row.source.target : row.source.path
        if (typeof source !== 'string' || !source) return
        sources.add(source)
      } else if (!['builtin', 'sdk'].includes(row.source?.type)) return
    }
    for (const entry of entries) {
      if (entry.type === 'directory') continue
      if (entry.type !== 'document' || !entry.info) return
      const plugins = entry.info.plugins ?? []
      if (!Array.isArray(plugins)) return
      for (const plugin of plugins) {
        const target = typeof plugin === 'string' ? plugin : plugin.package
        if (target.startsWith('-')) {
          const selector = target.slice(1)
          for (const name of folders.keys()) {
            if (selector === '*' || selector === name) ids.add(name)
          }
        } else if (!ids.has(target) && target !== '*' && !target.endsWith('.*') && !target.startsWith('opencode.')) {
          // A configured source can still be resolving, or hidden by policy.
          const source = target.startsWith('file://') ? fileURLToPath(target)
            : target.startsWith('./') || target.startsWith('../') ? resolve(entry.path ? dirname(entry.path) : location.directory, target)
            : target
          if (!sources.has(source)) return
        }
      }
    }
    return ids
  } catch {
    // No trustworthy inventory. Try again in the next terminal.
  }
}

/** The watcher may already have loaded the plugins. Reload once if any are missing. */
async function loaded(client, location, names) {
  const read = async () => {
    try {
      const result = await client.plugin.list({ location })
      if (result.location.directory === location.directory) return new Set(result.data.filter(row => row.state.status === 'active').map(row => row.id))
    } catch {
      // A location may be unavailable during a reload.
    }
    return new Set()
  }
  const check = async delays => {
    let active
    for (const delay of delays) {
      if (delay) await new Promise(resolve => setTimeout(resolve, delay))
      active = await read()
      if (names.every(name => active.has(name))) break
    }
    return active
  }
  const active = await check([0, 200])
  if (names.every(name => active.has(name))) return active
  // Reload acknowledges the configuration change before all plugins finish starting.
  try { await client.location.reload({ signal: AbortSignal.timeout(5000) }) } catch { /* Check the running server below. */ }
  return check([0, 200, 400, 800, 1200])
}
