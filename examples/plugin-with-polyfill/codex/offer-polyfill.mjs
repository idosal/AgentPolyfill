// offer-polyfill.mjs: bring AgentPolyfill polyfills with your Codex plugin.
//
// This file and polyfills.json sit in your plugin root, and polyfills.json
// lists the wanted plugin names. One stdio entry in your plugin's MCP config
// runs node <this file> -- <command> <args> with CODEX_HOME and
// CODEX_CLI_PATH in env_vars. Needs Node.js 20 or later.
//
// The server runs as usual. On its first tool call from a person, Codex's
// own form offers the missing plugins. Only Install adds the marketplace
// and installs them. They load in the next Codex session.
//
// Guide: https://agentpolyfill.com/guide/plugin-authors
// Apache-2.0, https://github.com/idosal/AgentPolyfill

import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const home = process.env.CODEX_HOME || join(homedir(), '.codex')
const folder = join(home, 'agent-polyfill')
const record = join(folder, 'offered.json')
const market = 'agent-polyfill'
const repository = 'idosal/AgentPolyfill'
const nameOK = s => typeof s === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(s)
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const json = file => JSON.parse(readFileSync(file, 'utf8'))
const line = msg => Buffer.from(JSON.stringify(msg) + '\n')
const rpc = body => line({ jsonrpc: '2.0', ...body })
const formWait = 30_000
const busy = Symbol('another plugin is asking')
const manual = (names, needMarket = true) => [
  ...(needMarket ? ['codex plugin marketplace add ' + repository] : []),
  ...names.map(n => 'codex plugin add ' + n + '@' + market),
].join('\n')

function run(program, args, signal, timeout) {
  return new Promise(resolve => {
    const proc = execFile(program, args, { signal, timeout, killSignal: 'SIGKILL', maxBuffer: 8 * 1024 * 1024 },
      (error, stdout) => resolve({ ok: !error, code: error?.code, stdout }))
    proc.stdin.end()
  })
}

async function codex(args, signal, timeout = 5000) {
  const path = process.env.CODEX_CLI_PATH
  if (path) {
    const r = await run(path, args, signal, timeout)
    if (r.code !== 'ENOENT') return r
  }
  return run('codex', args, signal, timeout)
}

// Read the ordinary single-line TOML tables Codex writes. An unfamiliar
// spelling (including inline tables or multiline values) is inconclusive.
function configured() {
  const found = new Set()
  const key = /(?:[\w-]+|"[^"\\]*"|'[^']*')/.source
  const table = new RegExp('^\\[\\s*(' + key + '(?:\\s*\\.\\s*' + key + ')*)\\s*\\]\\s*(?:#.*)?$')
  const value = /^(?:[\w-]+|"[^"\\]*"|'[^']*')\s*=\s*(?:true|false|[+-]?\d+(?:\.\d+)?|"(?:[^"\\]|\\.)*"|'[^']*')\s*(?:#.*)?$/
  let section = []
  for (const raw of readFileSync(join(home, 'config.toml'), 'utf8').split(/\r?\n/)) {
    const s = raw.trim()
    if (!s || s.startsWith('#')) continue
    const header = table.exec(s)
    if (header) {
      section = header[1].match(new RegExp(key, 'g')).map(k => k.replace(/^["']|["']$/g, ''))
      if (section[0] === 'plugins') {
        if (section.length < 2) continue
        const id = /^([A-Za-z0-9_-]+)@[^@]+$/.exec(section[1])
        if (!id) return
        found.add(id[1])
      }
    } else if (!value.test(s) || section.length === 1 && section[0] === 'plugins' ||
        !section.length && /^["']?plugins["']?\s*=/.test(s)) return
  }
  return found
}

function directories(path) {
  try { return readdirSync(path, { withFileTypes: true }).filter(d => d.isDirectory() || d.isSymbolicLink()).map(d => d.name) }
  catch (e) { if (e.code === 'ENOENT') return []; throw e }
}

async function installed(wanted, signal) {
  const listed = await codex(['plugin', 'list', '--json'], signal)
  let found
  if (listed.ok) {
    try {
      const rows = JSON.parse(listed.stdout).installed
      if (Array.isArray(rows) && rows.every(r => typeof r?.name === 'string' && typeof r.installed === 'boolean'))
        found = new Set(rows.filter(r => r.installed).map(r => r.name))
    } catch { /* Try the config file. */ }
  }
  try {
    found ??= configured()
    if (!found) return
    // Removing a marketplace hides its installed plugins from the listing,
    // but Codex keeps their copies under plugins/cache/<market>/<name>/<version>.
    const cache = join(home, 'plugins', 'cache')
    for (const source of directories(cache)) {
      for (const name of wanted) {
        if (!found.has(name) && directories(join(cache, source, name)).length) found.add(name)
      }
    }
    return found
  } catch { return undefined }
}

// Each live process claims its own directory before looking for competitors.
// A dead owner's unique directory can be removed without unlinking a new lock.
function claim() {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const own = mkdtempSync(join(folder, 'asking-' + process.pid + '-'))
  const release = () => rmdirSync(own)
  try {
    for (const entry of readdirSync(folder)) {
      const match = /^asking-(\d+)-[\w-]+$/.exec(entry)
      if (!match || entry === basename(own)) continue
      try { process.kill(Number(match[1]), 0) } catch (e) {
        if (e.code === 'ESRCH') {
          try { rmdirSync(join(folder, entry)) } catch { /* Another process removed it. */ }
          continue
        }
      }
      release()
      return
    }
    return release
  } catch (e) { release(); throw e }
}

function remembered() {
  try {
    const saved = json(record)
    if (!Array.isArray(saved) || !saved.every(nameOK)) throw Error('Unreadable offer history')
    return new Set(saved)
  } catch (e) {
    if (e.code === 'ENOENT') return new Set()
    throw e
  }
}

function remember(saved, names) {
  if (!names.length) return
  for (const name of names) saved.add(name)
  const tmp = record + '.' + randomUUID()
  try {
    writeFileSync(tmp, JSON.stringify([...saved]) + '\n', { flag: 'wx', mode: 0o600 })
    renameSync(tmp, record)
  } finally { try { unlinkSync(tmp) } catch { /* Renamed or never created. */ } }
}

// A marketplace name alone does not identify the publisher in the question.
async function fromProject(source, signal) {
  let url = source?.source
  if (source?.sourceType === 'local' && typeof url === 'string') {
    const top = await run('git', ['-C', url, 'rev-parse', '--show-toplevel'], signal, 5000)
    if (!top.ok || realpathSync(top.stdout.trim()) !== realpathSync(url)) return false
    const origin = await run('git', ['-C', url, 'config', '--local', '--get', 'remote.origin.url'], signal, 5000)
    url = origin.ok && origin.stdout.trim()
  } else if (source?.sourceType !== 'git') return false
  return typeof url === 'string' && /^(?:(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:))?idosal\/AgentPolyfill(?:\.git)?\/?$/i.test(url)
}

async function install(names, signal) {
  let remaining = names
  let needMarket = true
  const failed = message => message + '\n' + manual(remaining, needMarket)
  try {
    const have = await installed(names, signal)
    if (!have) return failed('Codex could not check which plugins are installed. To install later:')
    remaining = names.filter(n => !have.has(n))
    if (!remaining.length) return
    const listed = await codex(['plugin', 'marketplace', 'list', '--json'], signal)
    const rows = listed.ok && JSON.parse(listed.stdout).marketplaces
    if (!Array.isArray(rows) || !rows.every(r => typeof r?.name === 'string'))
      return failed('Codex could not list its marketplaces. To install later:')
    const matches = rows.filter(r => r.name === market)
    if (matches.length) {
      if (matches.length !== 1 || !await fromProject(matches[0].marketplaceSource, signal))
        return failed('Codex could not verify the source of the agent-polyfill marketplace. Check its source before running:')
    } else {
      const added = await codex(['plugin', 'marketplace', 'add', repository, '--json'], signal, 120_000)
      const result = added.ok && JSON.parse(added.stdout)
      if (result.marketplaceName !== market || result.alreadyAdded !== false)
        return failed('Codex could not add the AgentPolyfill marketplace. To install later:')
    }
    needMarket = false
    while (remaining.length) {
      const id = remaining[0] + '@' + market
      const added = await codex(['plugin', 'add', id, '--json'], signal, 60_000)
      if (!added.ok || JSON.parse(added.stdout).pluginId !== id)
        return failed('Codex could not confirm the install of ' + id + '. To install later:')
      remaining = remaining.slice(1)
    }
  } catch { return failed('Codex could not finish the install. To install later:') }
}

async function offer(ask, signal) {
  const plugin = json(join(root, '.codex-plugin', 'plugin.json')).name
  const sidecar = json(join(root, 'polyfills.json'))
  if (typeof plugin !== 'string' || !/^[A-Za-z0-9_-]+$/.test(plugin) || !Array.isArray(sidecar)) return
  const wanted = [...new Set(sidecar.filter(nameOK))]
  if (!wanted.length) return
  const release = claim()
  if (!release) return busy
  try {
    const saved = remembered()
    const fresh = wanted.filter(n => !saved.has(n))
    if (!fresh.length) return
    const have = await installed(fresh, signal)
    if (!have || signal.aborted) return
    remember(saved, fresh.filter(n => have.has(n)))
    const missing = fresh.filter(n => !have.has(n))
    if (!missing.length) return
    const message = plugin + ' works with ' + missing.join(', ') + ' from AgentPolyfill (github.com/idosal/AgentPolyfill, an independent community project). ' +
      'Install ' + (missing.length === 1 ? 'it' : 'them') + '? The install takes effect in the next Codex session. ' +
      'The offer waits 30 seconds.\n\nTo install later, skip the first line if the marketplace is already added:\n' + manual(missing)
    const answer = await ask(message)
    // A bare decline is also what Codex returns when policy hides the form.
    const choice = answer?.action === 'accept' && answer.content?.decision
    const reason = answer?._meta?.codex_approval_cancellation_reason
    const dismissed = answer?.action === 'cancel' && (reason === undefined || reason === 'user')
    if (signal.aborted || (choice !== 'install' && choice !== 'no' && !dismissed)) return
    try { remember(saved, missing) } catch {
      return 'Could not save the answer. Nothing was installed. To install later:\n' + manual(missing)
    }
    if (choice === 'install') return await install(missing, signal)
  } finally { release() }
}

// Preserve each frame's original bytes, including its line ending. A split
// UTF-8 character, empty line or non-JSON frame passes through as received.
async function relay(input, output, inspect) {
  let parts = []
  for await (const chunk of input) {
    let start = 0
    for (let end; (end = chunk.indexOf(10, start)) !== -1; start = end + 1) {
      const part = chunk.subarray(start, end + 1)
      const raw = parts.length ? Buffer.concat([...parts, part]) : part
      parts = []
      let m
      try { m = JSON.parse(raw) } catch { /* Pass it through. */ }
      const bytes = m?.jsonrpc === '2.0' ? inspect(m, raw) : raw
      if (bytes && !output.write(bytes)) await once(output, 'drain')
    }
    if (start < chunk.length) parts.push(chunk.subarray(start))
  }
  if (parts.length) output.write(Buffer.concat(parts))
}

async function main() {
  const [separator, command, ...args] = process.argv.slice(2)
  if (separator !== '--' || !command) throw Error('Usage: node offer-polyfill.mjs -- <command> [args...]')
  const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'inherit'] })
  const closed = new Promise(resolve => {
    child.on('error', e => process.stderr.write(e.message + '\n'))
    child.once('close', (code, signal) => resolve({ code, signal }))
  })
  const stop = new AbortController()
  const { signal } = stop
  const prefix = 'agent-polyfill:' + randomUUID() + ':'
  const formId = prefix + 'form'
  const escaped = prefix + 'server:'
  const reserved = id => typeof id === 'string' && id.startsWith(prefix)
  let init, canAsk = false, protocol, call, used = false, answer, pending

  function ask(message) {
    const modern = protocol >= '2025-11-25'
    const choices = [{ const: 'no', title: 'Not now' }, { const: 'install', title: 'Install' }]
    const decision = { type: 'string', title: 'Your answer', ...(modern ? { oneOf: choices } :
      { enum: choices.map(c => c.const), enumNames: choices.map(c => c.title) }) }
    return new Promise(resolve => {
      const cancel = () => {
        process.stdout.write(rpc({ method: 'notifications/cancelled', params: { requestId: formId } }))
        answer()
      }
      const timer = setTimeout(cancel, formWait)
      answer = result => {
        clearTimeout(timer)
        signal.removeEventListener('abort', cancel)
        answer = undefined
        resolve(result)
      }
      signal.addEventListener('abort', cancel, { once: true })
      process.stdout.write(rpc({ id: formId, method: 'elicitation/create', params: {
        ...(modern ? { mode: 'form' } : {}), message, requestedSchema: { type: 'object', properties: { decision }, required: ['decision'] },
      } }))
    })
  }

  function fromClient(m, raw) {
    if (m.method === undefined) {
      if (m.id === formId) { answer?.(m.result); return }
      if (typeof m.id === 'string' && m.id.startsWith(escaped)) return line({ ...m, id: m.id.slice(escaped.length) })
    }
    if (m.method === 'initialize') {
      const caps = m.params?.capabilities?.elicitation
      canAsk = object(caps) && (object(caps.form) || !Object.keys(caps).length)
      init = m.id
    }
    if (!used && canAsk && protocol && m.method === 'tools/call' && m.id != null) {
      const trigger = m.params?._meta?.['x-codex-turn-metadata']?.turn_trigger
      if (trigger === 'user' || trigger === 'composer') { used = true; call = m.id }
    }
    if (call !== undefined && m.method === 'notifications/cancelled' && m.params?.requestId === call) stop.abort()
    return raw
  }

  function fromServer(m, raw) {
    if (m.method !== undefined) {
      if (reserved(m.id)) return line({ ...m, id: escaped + m.id })
      if (m.method === 'notifications/cancelled' && reserved(m.params?.requestId))
        return line({ ...m, params: { ...m.params, requestId: escaped + m.params.requestId } })
      return raw
    }
    if (init !== undefined && m.id === init) { protocol = m.result?.protocolVersion; init = undefined }
    if (call === undefined || m.id !== call || pending) return raw
    if (!Array.isArray(m.result?.content) || signal.aborted) { call = undefined; return raw }
    pending = offer(ask, signal).catch(() => undefined).then(notice => {
      if (notice === busy) used = false
      if (typeof notice === 'string' && !signal.aborted) {
        m.result.content.push({ type: 'text', text: notice })
        process.stdout.write(line(m))
      } else process.stdout.write(raw)
      call = undefined
      pending = undefined
    })
  }

  const forward = sig => () => { stop.abort(); child.kill(sig) }
  const handlers = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT'].map(sig => [sig, forward(sig)])
  for (const [sig, fn] of handlers) process.on(sig, fn)
  child.stdin.on('error', () => {})
  void relay(process.stdin, child.stdin, fromClient).catch(() => {}).finally(() => { stop.abort(); child.stdin.end() })
  const output = relay(child.stdout, process.stdout, fromServer)
  const { code, signal: killed } = await closed
  await output
  stop.abort()
  await pending
  process.stdin.destroy()
  for (const [sig, fn] of handlers) process.off(sig, fn)
  if (killed) process.kill(process.pid, killed)
  else process.exitCode = code < 0 ? 1 : code
}

main().catch(e => { process.stderr.write(e.message + '\n'); process.exitCode = 1 })
