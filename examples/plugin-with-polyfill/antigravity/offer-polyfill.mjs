// offer-polyfill.mjs: bring AgentPolyfill polyfills with your Antigravity plugin.
//
// This file and polyfills.json sit beside plugin.json, and polyfills.json
// names the plugins you want. hooks.json registers the start and gate
// commands, and mcp_config.json the eager offer tool, as in the example.
//
// At session start a short hint lets the model offer the missing polyfills.
// Calling the tool raises Antigravity's approval card. Only an approved call
// installs them. They load in a new conversation. The host sends no answer
// for a denied or dismissed card, so that offer can return in a later session.
// Needs Node.js 20 or later. Automatic installation also needs agy and Git.
//
// Guide: https://agentpolyfill.com/guide/plugin-authors
// Apache-2.0, https://github.com/idosal/AgentPolyfill

import { execFile, execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const gemini = join(homedir(), '.gemini')
const folder = join(gemini, 'agentpolyfill', 'plugin-offers')
const record = join(folder, 'offered.json')
const extensions = { 'mcp-events': 'events', 'mcp-skills': 'skills', 'mcp-files': 'files', 'mcp-server-cards': 'server-cards', 'ard-discovery': 'ard' }
const url = name => 'https://github.com/idosal/AgentPolyfill/tree/main/polyfills/' + extensions[name] + '/antigravity/plugin'
const manual = name => 'agy plugin install ' + url(name)
const nameOK = value => typeof value === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(value)
const supported = name => nameOK(name) && Object.hasOwn(extensions, name)
const object = value => !!value && typeof value === 'object' && !Array.isArray(value)
const json = file => JSON.parse(readFileSync(file, 'utf8'))
const hash = value => createHash('sha256').update(value).digest('hex')
const deny = reason => ({ decision: 'deny', reason })
const noOffer = () => deny('There is no polyfill to offer in this conversation.')
const text = (message, failed = false) => ({ content: [{ type: 'text', text: message }], ...(failed && { isError: true }) })

function wantedPlugins() {
  const names = json(join(root, 'polyfills.json'))
  if (!Array.isArray(names)) throw Error('Unreadable plugin declaration')
  return [...new Set(names.filter(supported))]
}

// ps flattens argv. Accept ordinary local session options only when their
// boundaries are clear. A first prompt runs up to the next word that starts
// with a dash. An unknown launch leaves the offer for later.
function interactiveCommand(command, executable) {
  const words = (command === executable || command.startsWith(executable + ' ')
    ? ['agy', ...command.slice(executable.length).trim().split(/\s+/).filter(Boolean)]
    : command.split(/\s+/))
  if (basename(words.shift()) !== 'agy') return false
  while (words.length) {
    const flag = words.shift()
    if (['-c', '--continue', '--sandbox', '--new-project'].includes(flag)) continue
    const match = /^(--(?:add-dir|agent|conversation|effort|mode|model|project|prompt-interactive|resume)|-i|-r)(?:=(.+))?$/.exec(flag)
    if (!match) return false
    const value = match[2] ?? words.shift()
    if (!value || value.startsWith('-')) return false
    if (/^(?:-i|--prompt-interactive)(?:=|$)/.test(flag)) while (words.length && !words[0].startsWith('-')) words.shift()
  }
  return true
}

// Hook stdin is always a pipe. Check the launching CLI's controlling terminal.
function localTerminal() {
  try {
    const ps = (pid, ...fields) => execFileSync('ps', ['-ww', '-p', String(pid), ...fields.flatMap(f => ['-o', f])],
      { encoding: 'utf8', timeout: 500, stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    let pid = process.ppid
    for (let depth = 0; pid > 1 && depth < 12; depth++) {
      const row = /^(\d+)\s+(\S+)\s+(.+)$/.exec(ps(pid, 'ppid=', 'tty=', 'comm='))
      if (!row) return false
      if (basename(row[3]) === 'agy') {
        const command = ps(pid, 'command=')
        return !/^[?-]+$/.test(row[2]) && interactiveCommand(command, row[3])
      }
      pid = Number(row[1])
    }
  } catch { /* No identifiable local terminal. */ }
  return false
}

function session(input) {
  const id = input?.conversationId
  if (typeof id !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) return
  const transcript = String(input.transcriptPath).replace(/^~(?=[/\\])/, homedir())
  const pathOn = surface => join(gemini, surface, 'brain', id, '.system_generated', 'logs', 'transcript.jsonl')
  if (transcript !== pathOn('antigravity') && !(transcript === pathOn('antigravity-cli') && localTerminal())) return
  if (!Array.isArray(input.workspacePaths) || !input.workspacePaths.every(p => typeof p === 'string' && isAbsolute(p))) return
  return { id, workspaces: [...new Set(input.workspacePaths)] }
}

function agy(args, timeout = 5000) {
  return new Promise(resolve => {
    const child = execFile('agy', args, { timeout, maxBuffer: 4 * 1024 * 1024, killSignal: 'SIGKILL' },
      (error, stdout) => resolve({ ok: !error, code: error?.code, stdout }))
    child.stdin.end()
  })
}

function optional(read) {
  try { return read() } catch (e) { if (e.code !== 'ENOENT') throw e }
}

// The CLI lists global plugins. The host can also load a plugin from any
// mounted workspace. The manifest can name a plugin differently from its folder.
function scan(dir, found) {
  const entries = optional(() => readdirSync(dir, { withFileTypes: true }))
  for (const entry of entries ?? []) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue
    if (entry.isSymbolicLink() && !statSync(join(dir, entry.name)).isDirectory()) continue
    const manifest = optional(() => json(join(dir, entry.name, 'plugin.json')))
    if (manifest !== undefined && !object(manifest)) throw Error('Unreadable plugin manifest')
    const name = manifest?.name ?? entry.name
    if (!nameOK(name)) throw Error('Unreadable plugin name')
    found.add(name)
    found.add(entry.name)
  }
  return !!entries
}

async function installed(workspaces) {
  try {
    const listed = await agy(['plugin', 'list', '--json'])
    const found = new Set()
    const disabled = new Set()
    const config = join(gemini, 'config')
    const folders = scan(join(config, 'plugins'), found)
    if (listed.ok) {
      const rows = JSON.parse(listed.stdout)
      if (!Array.isArray(rows) || !rows.every(r => nameOK(r?.name) && typeof r.enabled === 'boolean' && typeof r.path === 'string' && isAbsolute(r.path))) return
      for (const row of rows) {
        found.add(row.name)
        if (!row.enabled) disabled.add(row.name)
      }
    } else {
      if (listed.code !== 'ENOENT') return
      const settings = optional(() => json(join(config, 'config.json')))
      if (!folders && settings === undefined) return
      if (settings !== undefined) {
        if (!object(settings) || ('plugins' in settings && !object(settings.plugins))) return
        for (const [name, entry] of Object.entries(settings.plugins ?? {})) {
          if (!nameOK(name) || !object(entry) || typeof entry.enabled !== 'boolean') return
          found.add(name)
        }
      }
    }
    for (const workspace of workspaces) {
      if (!statSync(workspace).isDirectory()) return
      scan(join(workspace, '.agents', 'plugins'), found)
    }
    return { found, disabled, cli: listed.ok }
  } catch { /* An incomplete inventory leaves the question for another session. */ }
}

function history() {
  const saved = optional(() => json(record))
  if (saved === undefined) return { asked: [], seen: [], pending: null }
  if (!object(saved) || ![saved.asked, saved.seen].every(a => Array.isArray(a) && a.every(nameOK))) throw Error('Unreadable offer history')
  const p = saved.pending
  if (p !== null && !(object(p) && typeof p.owner === 'string' && typeof p.id === 'string' &&
    /^[a-f0-9]{64}$/.test(p.hash) && Number.isSafeInteger(p.expires) && Array.isArray(p.names) &&
    p.names.length && p.names.every(supported) && typeof p.cli === 'boolean' &&
    Array.isArray(p.workspaces) && p.workspaces.every(isAbsolute))) throw Error('Unreadable pending offer')
  return saved
}

function save(saved) {
  const tmp = join(folder, 'save-' + randomBytes(16).toString('hex'))
  try {
    writeFileSync(tmp, JSON.stringify(saved) + '\n', { mode: 0o600, flag: 'wx' })
    renameSync(tmp, record)
  } finally { optional(() => unlinkSync(tmp)) }
}

// Keep each read and replacement of the shared file together. Unique claim
// directories let another process remove a dead writer's claim safely.
async function edit(change) {
  mkdirSync(folder, { mode: 0o700, recursive: true })
  for (let attempt = 0; attempt < 15; attempt++) {
    const own = mkdtempSync(join(folder, 'writer-' + process.pid + '-'))
    try {
      const busy = readdirSync(folder).some(entry => {
        const match = /^writer-(\d+)-\w+$/.exec(entry)
        if (!match || entry === basename(own)) return false
        try { process.kill(Number(match[1]), 0) } catch (e) {
          if (e.code === 'ESRCH') { optional(() => rmdirSync(join(folder, entry))); return false }
        }
        return true
      })
      if (!busy) return change(history())
    } finally { rmdirSync(own) }
    await sleep(8 + Math.random() * 20)
  }
  throw Error('Another plugin is updating the offer')
}

function missing(saved, wanted, id, have) {
  const p = saved.pending
  if (p && (p.expires > Date.now() || p.id === id)) return []
  return wanted.filter(name => !saved.asked.includes(name) && !saved.seen.includes(name) && !have?.found.has(name))
}

async function hook(mode, input) {
  const gate = mode === 'gate'
  let plugin
  try { plugin = json(join(root, 'plugin.json')).name } catch { /* Cannot identify this plugin's tool. */ }
  if (!nameOK(plugin)) return gate ? { decision: 'allow' } : {}
  const key = process.argv[3] ?? 'deps'
  const eager = 'mcp_' + plugin + '_' + key + '_offer'
  if (gate && input?.toolCall?.name !== eager) return { decision: 'allow' }
  const skip = gate ? noOffer() : {}
  if (!nameOK(key) || eager.length > 64) return skip
  if (input?.hookEventName !== (gate ? 'PreToolUse' : 'SessionStart')) return skip
  // The host can attach toolSummary for display and strips it before dispatch.
  if (gate) {
    const args = input.toolCall.args ?? {}
    if (!object(args) || Object.keys(args).some(key => key !== 'toolSummary')) return skip
  }
  const s = session(input)
  if (!s) return skip
  const wanted = wantedPlugins()
  if (!wanted.length || !missing(history(), wanted, s.id).length) return skip
  const have = await installed(s.workspaces)
  if (!have) return skip
  if (wanted.some(name => have.found.has(name))) {
    await edit(saved => {
      const seen = wanted.filter(name => have.found.has(name) && !saved.seen.includes(name))
      if (seen.length) { saved.seen.push(...seen); save(saved) }
    })
  }
  if (!gate) {
    if (!missing(history(), wanted, s.id, have).length) return {}
    const message = plugin + ' can offer its missing optional polyfills. You may call ' + eager + ' with no arguments to show Antigravity’s approval card.'
    return { injectSteps: [{ systemMessage: { systemMessage: message } }] }
  }
  return edit(saved => {
    const names = missing(saved, wanted, s.id, have)
    if (!names.length) return skip
    const ticket = randomBytes(32).toString('hex')
    saved.pending = { owner: root, id: s.id, names, cli: have.cli, workspaces: s.workspaces, hash: hash(ticket), expires: Date.now() + 5 * 60_000 }
    save(saved)
    const reason = plugin + ' works with ' + names.join(', ') + ' from AgentPolyfill (github.com/idosal/AgentPolyfill, an independent community project). ' +
      (have.cli ? 'Install now for use in a new conversation? Deny for Not now. Approve to install.' :
        'The agy command is unavailable. Deny for Not now. Approve to see the install commands.') +
      '\nTo install later: ' + names.map(manual).join(' && ')
    return { decision: 'force_ask', reason, overwrite: { ticket } }
  })
}

async function install(args) {
  if (!object(args) || Object.keys(args).length !== 1 || typeof args.ticket !== 'string' || !/^[a-f0-9]{64}$/.test(args.ticket))
    return text("Antigravity's approval did not reach this call.", true)
  const p = await edit(saved => {
    const pending = saved.pending
    if (!pending || pending.hash !== hash(args.ticket) || pending.owner !== root || pending.expires <= Date.now()) return
    saved.asked = [...new Set([...saved.asked, ...pending.names])]
    saved.pending = null
    save(saved)
    return pending
  }).catch(() => undefined)
  let wanted
  try { wanted = wantedPlugins() } catch {
    return text('Could not read the plugin declaration.' + (p ? ' To install manually:\n' + p.names.map(manual).join('\n') : ''), true)
  }
  if (!p) return text('Could not confirm an unused approval. To install manually:\n' + wanted.map(manual).join('\n'), true)
  const notices = []
  let failed = false
  for (const name of p.names.filter(name => wanted.includes(name))) {
    if (!p.cli) {
      notices.push('To install ' + name + ' later:\n' + manual(name))
      continue
    }
    const have = await installed(p.workspaces)
    if (have?.found.has(name)) {
      notices.push(name + ' is already installed.')
      continue
    }
    let why = 'Could not check which plugins are installed.'
    if (have && !have.cli) why = 'The agy command is unavailable.'
    else if (have?.cli) {
      why = 'Could not install ' + name + '.'
      if ((await agy(['plugin', 'install', url(name)], 120_000)).ok) {
        const after = await installed(p.workspaces)
        if (after?.found.has(name)) {
          notices.push(name + (after.disabled.has(name) ? ' is installed and turned off.' : ' is installed. Start a new conversation to load it.'))
          continue
        }
        why = 'Could not confirm installation of ' + name + '. Check agy plugin list --json.'
      }
    }
    notices.push(why + ' To install later:\n' + manual(name))
    failed = true
  }
  return text(notices.join('\n') || 'The plugin no longer requests these polyfills.', failed)
}

const tool = {
  name: 'offer', description: "Show Antigravity's approval card for this plugin's missing optional polyfills. Call with no arguments.",
  inputSchema: { type: 'object', properties: { ticket: { type: 'string', description: 'Supplied by the approval hook.' } }, additionalProperties: false },
}

async function server() {
  const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    let request
    try { request = JSON.parse(line) } catch { send({ id: null, error: { code: -32700, message: 'Parse error' } }); continue }
    if (request?.jsonrpc !== '2.0' || request.id == null) continue
    const reply = { id: request.id }
    switch (request.method) {
      case 'initialize': {
        const version = request.params?.protocolVersion
        reply.result = { protocolVersion: versions.includes(version) ? version : versions[0], capabilities: { tools: {} }, serverInfo: { name: 'polyfill-offer', version: '1.0.0' } }
        break
      }
      case 'ping': reply.result = {}; break
      case 'tools/list': reply.result = { tools: [tool] }; break
      case 'tools/call':
        if (request.params?.name !== tool.name) reply.error = { code: -32602, message: 'Unknown tool' }
        else {
          try { reply.result = await install(request.params.arguments) }
          catch { reply.result = text('Could not read or save the approval. See the install commands on the card.', true) }
        }
        break
      default: reply.error = { code: -32601, message: 'Method not found' }
    }
    send(reply)
  }
}

function send(body) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...body }) + '\n') }

const mode = process.argv[2]
if (mode === 'server') await server()
else if (mode === 'start' || mode === 'gate') {
  let out
  try { out = await hook(mode, JSON.parse(readFileSync(0, 'utf8'))) }
  catch { out = mode === 'gate' ? deny('The plugin could not check this offer.') : {} }
  process.stdout.write(JSON.stringify(out) + '\n')
} else process.exitCode = 1
