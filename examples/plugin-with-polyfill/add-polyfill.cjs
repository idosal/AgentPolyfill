#!/usr/bin/env node
// Bundle supported polyfills for the plugin's own servers. On other hosts,
// offer to install the full polyfill once. Needs Node.js 18 or later.
// Use --ask for bundled consent, --offer to offer every install, or
// --no-offer to set up only bundles. Run again to refresh managed files.
//
//   curl -fsSL https://raw.githubusercontent.com/idosal/AgentPolyfill/main/examples/plugin-with-polyfill/add-polyfill.cjs | node - events
//   node examples/plugin-with-polyfill/add-polyfill.cjs --plugin ../my-plugin events
//
// Guide: https://agentpolyfill.com/guide/plugin-authors
// Apache-2.0, https://github.com/idosal/AgentPolyfill

'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const { isDeepStrictEqual } = require('node:util')

const ONLINE = 'https://raw.githubusercontent.com/idosal/AgentPolyfill/main/examples/plugin-with-polyfill'
const MARKETPLACE = 'agent-polyfill'
const HOSTS = {
  'claude-code': {
    title: 'Claude Code', manifest: '.claude-plugin/plugin.json', source: 'hooks/offer-polyfill.ts', setup: claude,
    check: 'claude plugin validate',
    names: { events: 'mcp-events', apps: 'mcp-apps-cli', 'server-cards': 'mcp-server-cards', ard: 'ard-discovery' },
  },
  // Antigravity needs the root module. Codex and OpenCode can use another path.
  antigravity: {
    title: 'Antigravity', manifest: 'plugin.json', explicit: true, beside: ['hooks.json', 'mcp_config.json'],
    source: 'offer-polyfill.mjs', fixed: true, setup: antigravity, check: 'agy plugin validate --strict',
    names: { events: 'mcp-events', skills: 'mcp-skills', 'server-cards': 'mcp-server-cards', ard: 'ard-discovery' },
  },
  codex: {
    title: 'Codex', manifest: '.codex-plugin/plugin.json', source: 'offer-polyfill.mjs', setup: codex,
    names: { events: 'mcp-events', skills: 'mcp-skills', 'server-cards': 'mcp-server-cards', tasks: 'mcp-tasks', ard: 'ard-discovery' },
  },
  copilot: {
    title: 'Copilot CLI', manifest: 'plugin.json', explicit: true, source: 'extensions/offer-polyfill/extension.mjs', setup: copilot,
    names: { events: 'mcp-events', tasks: 'mcp-tasks', 'server-cards': 'mcp-server-cards', ard: 'ard-discovery' },
  },
  pi: {
    title: 'Pi', manifest: 'package.json', detect: pkg => Object.hasOwn(pkg, 'pi'), source: 'offer-polyfill.ts', setup: pi,
    names: { apps: 'apps', events: 'events', skills: 'skills', 'server-cards': 'server-cards', tasks: 'tasks' },
    aliases: { 'agentpolyfill-pi-apps': 'apps', 'mcp-server-cards-pi': 'server-cards', 'mcp-tasks-pi': 'tasks' },
  },
  opencode: {
    title: 'OpenCode', manifest: 'package.json', explicit: true, source: 'offer-polyfill.mjs', setup: opencode,
    names: { events: 'mcp-events', skills: 'mcp-skills', 'server-cards': 'mcp-server-cards', ard: 'ard-discovery' },
  },
  muse: {
    title: 'Muse Code', manifest: '.muse-plugin/plugin.json', source: 'hooks/offer-polyfill.mjs', fixed: true, setup: muse,
    check: 'muse plugins validate',
    names: { events: 'mcp-event-monitor', skills: 'mcp-skill-reference', 'server-cards': 'mcp-server-cards', tasks: 'mcp-task-monitor', ard: 'ard-discovery' },
  },
  hermes: {
    title: 'Hermes Agent', manifest: 'plugin.yaml', beside: ['__init__.py'], source: '_offer_polyfill.py', fixed: true,
    owner: 'Hermes', setup: hermes, check: 'hermes plugins validate',
    names: { events: 'mcp-events', skills: 'mcp-skills', 'server-cards': 'mcp-server-cards', tasks: 'mcp-tasks', ard: 'ard-discovery' },
  },
}

const USAGE = `Usage: node add-polyfill.cjs [--plugin <folder>] [--host <host>[,<host>...]] [--from <folder or URL>] <polyfill>...

Bundle a polyfill for this plugin's servers where a bundle manifest is available.
Other supported hosts ask once whether to install the full polyfill.
Name an extension (events, apps, skills, server-cards, tasks, ard) or its plugin name.

  Host        Polyfills
${Object.entries(HOSTS).map(([id, host]) => '  ' + id.padEnd(12) + Object.values(host.names).join(', ')).join('\n')}

  --plugin <folder>   the plugin folder (default: the current folder)
  --host <hosts>      set up only these hosts (default: detected plugins)
                      name antigravity, copilot and opencode explicitly
  --from <where>      the examples/plugin-with-polyfill folder or its URL
                      defaults to the files beside this script, then the online source
  --ask               ask once before a bundled copy starts (default: no prompt)
  --no-ask            turn off the bundled prompt
  --no-combine        keep this plugin's servers with its own bundled copy
  --offer             always offer the full install instead of bundling
  --no-offer          skip polyfills that can only be offered

Run again to refresh copied files and keep the plugin's bundle.json.
`

function options(args) {
  const opts = { plugin: process.cwd(), hosts: [], names: [] }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (['--plugin', '--from', '--host'].includes(arg)) {
      const value = args[++i]
      if (!value || value.startsWith('--')) throw Error(`Give ${arg} a value.\n${USAGE}`)
      if (arg === '--host') {
        for (const id of value.split(',')) {
          if (!Object.hasOwn(HOSTS, id)) throw Error(`Unknown host "${id}".\n${USAGE}`)
          if (!opts.hosts.includes(id)) opts.hosts.push(id)
        }
      } else opts[arg.slice(2)] = value
    } else if (['--ask', '--no-ask', '--no-combine', '--offer', '--no-offer'].includes(arg)) {
      opts[arg.slice(2)] = true
    } else {
      if (!/^[a-z0-9][a-z0-9-]*$/.test(arg)) throw Error(`"${arg}" is not a plugin name. Try: node add-polyfill.cjs mcp-events`)
      opts.names.push(arg)
    }
  }
  if (!opts.names.length) throw Error(`Name a polyfill, for example: node add-polyfill.cjs mcp-events\n\n${USAGE}`)
  if ((opts.ask && opts['no-ask']) || (opts.offer && (opts['no-offer'] || opts.ask || opts['no-ask'] || opts['no-combine']))) {
    throw Error('Conflicting options cannot be used together. See --help.')
  }
  return opts
}

async function main() {
  const args = process.argv.slice(2)
  if (args.includes('--help') || args.includes('-h')) return void process.stdout.write(USAGE)
  const opts = options(args)
  const dir = fs.realpathSync(opts.plugin)
  const files = new Files()
  const selected = []
  function readManifest(host) {
    const file = pluginPath(dir, host.manifest)
    if (host.manifest === 'plugin.yaml') return files.text(file)
    const manifest = files.json(file)
    object(manifest.value, file)
    return manifest
  }
  for (const [id, host] of Object.entries(HOSTS)) {
    const named = opts.hosts.includes(id)
    const file = path.join(dir, host.manifest)
    const found = fs.existsSync(file) && (!host.beside || host.beside.some(entry => fs.existsSync(path.join(dir, entry))))
    if (host.explicit && !named && found) {
      console.log(`Found ${host.manifest}. Use --host ${id} to set up ${host.title}.`)
    }
    if (!named && (opts.hosts.length || host.explicit || !found)) continue
    const manifest = readManifest(host)
    if (named || !host.detect || host.detect(manifest.value)) selected.push(id)
  }
  if (!selected.length) throw Error('No plugin host selected. Look for .claude-plugin/plugin.json, .codex-plugin/plugin.json, .muse-plugin/plugin.json, a Pi package.json or plugin.yaml beside __init__.py, or name a host with --host.')

  const aliases = new Map()
  for (const host of Object.values(HOSTS)) {
    for (const [form, name] of Object.entries(host.names)) {
      aliases.set(form, form)
      aliases.set(name, form)
    }
    for (const [name, form] of Object.entries(host.aliases || {})) aliases.set(name, form)
  }
  const forms = new Set()
  for (const name of opts.names) {
    const form = aliases.get(name)
    if (!selected.some(id => Object.hasOwn(HOSTS[id].names, form))) {
      throw Error(`No selected host offers "${name}". Nothing was changed.\n${USAGE}`)
    }
    forms.add(form)
  }

  // All hosts share a plan. Two edits to the same manifest build on each other.
  const reports = []
  for (const id of selected) {
    const host = HOSTS[id]
    const source = sourceFor(opts.from, id)
    const done = new Map()
    const todo = []
    const lines = []
    const names = []
    const manifest = readManifest(host)
    const ctx = {
      dir, files, manifest, names, todo, done,
      offerBytes: () => source.read(id + '/' + host.source, false, true),
      save(doc, description, firstLine) {
        if (files.save(doc, firstLine)) done.set(doc.file, description)
      },
      async copy(destination = host.source, alternate) {
        const bytes = offerModule(await source.read(id + '/' + host.source), id, ctx.state)
        let file = pluginPath(dir, destination)
        const owner = host.owner || host.title
        if ((alternate || host.fixed) && !files.fits(file, bytes, owner)) {
          if (!alternate) throw Error(`${destination} is in use. Choose a separate plugin folder for ${host.title}. Nothing was changed.`)
          file = pluginPath(dir, alternate)
          if (!files.fits(file, bytes, owner)) throw Error(`Both ${destination} and ${alternate} are in use. Choose a free module path before setup.`)
        }
        if (files.copy(file, bytes, owner)) done.set(file, 'written')
        return file
      },
    }
    const managed = id === 'claude-code' || id === 'codex'
    const state = managed && files.json(pluginPath(dir, path.dirname(host.manifest) + '/.add-polyfill.json'), {})
    if (state) ctx.state = object(state.value, state.file)
    for (const form of forms) {
      const name = host.names[form]
      if (!name) {
        lines.push(`${host.title} has no polyfill for ${form}. Skipping it.`)
        continue
      }
      const bundle = !opts.offer && await bundleManifest(source, form, id)
      if (bundle) {
        if (!managed || form !== 'events') throw Error(`No bundle registration for ${form}/${id}.`)
        const installed = await installBundle(ctx, bundle, source, opts)
        if (id === 'claude-code') await removeClaudeOffer(ctx, name)
        else {
          await removeCodexOffer(ctx, name)
          codexBundleEntry(ctx, installed.folder)
        }
        lines.push(`${host.title}: ${form} bundled, version ${bundle.version}, ${installed.folder}. People are ${installed.ask ? 'asked once before it starts' : 'not asked'}.`)
      } else if (opts['no-offer']) {
        lines.push(`${host.title}: ${form} skipped (no bundle).`)
      } else {
        if (managed && form === 'events' && ctx.state.folder) deactivateBundle(ctx, id)
        names.push(name)
      }
    }
    const skipped = (names.length || ctx.refreshOffer) && await host.setup(ctx)
    for (const name of names) lines.push(skipped ? `${host.title}: ${name} skipped. ${skipped}` :
      `${host.title}: ${name} offered. People are asked once whether to install it.`)
    if (id === 'claude-code' && (names.length || ctx.bundleChanged)) await configureClaudeHooks(ctx)
    if (state) ctx.save(state, 'records setup')
    for (const [file, detail] of done) lines.push(`  ${shown(file)}: ${detail}`)
    if (!done.size) lines.push('Nothing changed.')
    for (const step of todo) lines.push(`\nLeft for you: ${step}`)
    if (host.check && (done.size || todo.length)) lines.push(`\nCheck it with: ${host.check} ${shown(dir)}`)
    reports.push(lines.join('\n'))
  }
  files.commit()
  console.log(reports.join('\n\n'))
}

function shown(file) {
  return path.relative(process.cwd(), file).split(path.sep).join('/') || '.'
}

function relative(from, file) {
  const to = path.relative(from, file).split(path.sep).join('/')
  return to.startsWith('../') ? to : './' + to
}

/** Manifest paths stay inside the plugin, including paths through directory links. */
function pluginPath(dir, entry) {
  if (typeof entry !== 'string' || !entry.trim()) throw Error('Expected a nonempty plugin path.')
  const file = path.resolve(dir, entry)
  const parts = path.relative(dir, file).split(path.sep)
  if (parts[0] === '..' || path.isAbsolute(parts.join(path.sep))) throw Error(`Path outside the plugin: ${entry}`)
  let resolved = dir
  for (const part of parts) {
    resolved = path.join(resolved, part)
    if (fs.lstatSync(resolved, { throwIfNoEntry: false })?.isSymbolicLink()) {
      resolved = fs.realpathSync(resolved)
      const rel = path.relative(dir, resolved)
      if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) throw Error(`Link outside the plugin: ${entry}`)
    }
  }
  return resolved
}

// Bundle paths use the same spelling on disk and over HTTP.
function bundlePath(value, label) {
  if (typeof value === 'string') value = value.replace(/^(?:\.\/)+/, '')
  if (typeof value !== 'string' || !value || /[\\:%?#\x00-\x1f\x7f]/.test(value) ||
      value.split('/').some(part => !part || part === '.' || part === '..' || part.toLowerCase() === '.git')) {
    throw Error(`Invalid bundle path in ${label}: ${value}`)
  }
  return value
}

function withoutLinks(root, entry) {
  let file = root
  for (const part of entry.split('/')) {
    file = path.join(file, part)
    if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error(`Bundle path uses a link: ${file}`)
  }
  return file
}

function offerModule(bytes, host, state) {
  let from, to
  if (host === 'codex' && state.separate) {
    // Antigravity can still offer Events from the root list.
    from = "json(join(root, 'polyfills.json'))"
    to = "json(join(root, 'polyfills.codex.json'))"
  } else if (host === 'claude-code' && state.folder) {
    // The bundle also handles session.start. Claude Code permits one
    // unfiltered handler. The offer already requires an interactive session.
    from = "on('session.start', async"
    to = "on('session.start', { isInteractive: true }, async"
  } else return bytes
  const text = bytes.toString('utf8')
  if (!text.includes(from)) throw Error(`The ${host} offer module cannot be combined with a bundle: missing ${from}.`)
  return Buffer.from(text.replace(from, to))
}

function sourceFor(from, id) {
  const beside = __filename !== '[stdin]' && fs.existsSync(path.join(__dirname, id))
  const where = from || (beside ? __dirname : ONLINE)
  const online = /^https?:\/\//i.test(where)
  const base = online ? new URL(where.replace(/\/+$/, '') + '/') : path.resolve(where)
  return {
    async read(entry, adapter = false, optional = false) {
      if (!online) {
        const root = adapter ? path.resolve(base, '../..') : base
        const file = adapter ? withoutLinks(root, entry) : path.join(root, entry)
        try { return fs.readFileSync(file) } catch (error) {
          if (optional && error.code === 'ENOENT') return
          throw error
        }
      }
      const root = adapter ? new URL('../../', base) : base
      const url = new URL(entry.split('/').map(encodeURIComponent).join('/'), root)
      try {
        const response = await fetch(url.href, { redirect: adapter ? 'error' : 'follow' })
        if (optional && response.status === 404) return
        if (!response.ok) throw Error(`HTTP ${response.status}`)
        return Buffer.from(await response.arrayBuffer())
      } catch (error) { throw Error(`Could not download ${url} (${error.message}).`) }
    },
  }
}

const RECEIPT = '.add-polyfill-files.json'
const HOOK = 'hooks/bundled.ts'
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

function payloadPath(value) {
  const name = bundlePath(value, 'files.to')
  if ([RECEIPT, 'bundle.json'].includes(name.split('/')[0].toLowerCase())) throw Error(`Reserved bundle path: ${name}`)
  return name
}

async function bundleManifest(source, extension, host) {
  const adapter = `polyfills/${extension}/${host}/`
  const where = adapter + 'bundle-manifest.json'
  const bytes = await source.read(where, true, true)
  if (!bytes) return
  try {
    const data = object(JSON.parse(bytes), where)
    if (data.extension !== extension || data.host !== host || typeof data.version !== 'string' ||
        !data.version.trim() || /[\x00-\x1f\x7f]/.test(data.version)) throw Error('Invalid extension, host or version.')
    const folder = bundlePath(data.folder, 'folder')
    const paths = new Set()
    const files = array(data.files, 'files').map(item => {
      const from = bundlePath(item?.from, 'files.from')
      const to = payloadPath(item?.to)
      if (paths.has(to.toLowerCase())) throw Error(`Duplicate destination: ${to}`)
      paths.add(to.toLowerCase())
      return { from: adapter + from, to }
    })
    const entry = host === 'claude-code' ? HOOK : 'helper.js'
    if (!files.some(file => file.to === entry)) throw Error(`Missing bundle entry: ${entry}`)
    return { host, extension, folder, version: data.version, files }
  } catch (error) { throw Error(`${where}: ${error.message}`) }
}

function readReceipt(ctx, folder, host) {
  const root = withoutLinks(ctx.dir, bundlePath(folder, 'installed folder'))
  const doc = ctx.files.json(withoutLinks(root, RECEIPT), {})
  const old = object(doc.value, doc.file)
  if (doc.text !== undefined && (old.extension !== 'events' || old.host !== host ||
      typeof old.version !== 'string' || !old.files)) throw Error(`Invalid bundle record: ${doc.file}`)
  for (const [name, hash] of Object.entries(object(old.files ?? {}, doc.file))) {
    payloadPath(name)
    if (!/^[a-f0-9]{64}$/.test(hash)) throw Error(`Invalid file hash in ${doc.file}`)
  }
  return { root, doc, owned: old.files || {} }
}

function removeObsolete(ctx, receipt, keep) {
  for (const [name, hash] of Object.entries(receipt.owned)) {
    if (keep.has(name)) continue
    const file = withoutLinks(receipt.root, name)
    const bytes = ctx.files.entry(file).next
    if (bytes && digest(bytes) === hash) removeFile(ctx, file, 'removed obsolete bundle file')
  }
}

function removeFile(ctx, file, detail) {
  const entry = ctx.files.entry(file)
  if (entry.next) {
    entry.next = undefined
    ctx.done.set(file, detail)
  }
}

async function installBundle(ctx, bundle, source, opts) {
  const { host, extension, version } = bundle
  const folder = ctx.state.folder ?? bundle.folder
  const receipt = readReceipt(ctx, folder, host)
  const owned = Object.create(null)
  const keep = new Set()
  for (const { from, to } of bundle.files) {
    const bytes = await source.read(from, true)
    const file = withoutLinks(receipt.root, to)
    const current = ctx.files.entry(file).next
    const managed = Object.hasOwn(receipt.owned, to)
    if (current && !managed && !current.equals(bytes)) throw Error(`Bundle destination is in use: ${shown(file)}`)
    if (managed || !current) owned[to] = digest(bytes)
    if (ctx.files.copy(file, bytes, host + ' ' + extension)) ctx.done.set(file, 'copied')
    keep.add(to)
  }
  removeObsolete(ctx, receipt, keep)
  receipt.doc.value = { extension, host, version, files: owned }
  ctx.save(receipt.doc, 'records the bundle version and copied files')
  const config = ctx.files.json(withoutLinks(receipt.root, 'bundle.json'), {})
  const settings = object(config.value, config.file)
  if (opts.ask || opts['no-ask']) settings.ask = Boolean(opts.ask)
  if (opts['no-combine']) {
    // Some Claude bundles ask whenever a settings file omits the ask key.
    if (host === 'claude-code' && settings.ask === undefined) settings.ask = false
    settings.combine = false
  }
  for (const key of ['ask', 'combine']) {
    if (settings[key] !== undefined && typeof settings[key] !== 'boolean') throw Error(`${config.file}: ${key} must be true or false.`)
  }
  ctx.save(config, 'updated bundle settings')
  ctx.state.folder = folder
  ctx.bundleChanged = true
  return { folder, ask: settings.ask === true }
}

function deactivateBundle(ctx, host) {
  const folder = ctx.state.folder
  const receipt = readReceipt(ctx, folder, host)
  if (host === 'codex') codexBundleEntry(ctx, folder, true)
  else ctx.oldHook = pluginPath(ctx.dir, path.join(folder, HOOK))
  // A publisher-owned hook may still import the entry until the author edits it.
  if (host === 'claude-code' && claudeHookFiles(ctx).own) {
    ctx.todo.push(`Remove the bundled Events import and events(on) call from your hooks module if present. The copy remains at ${folder}.`)
  } else {
    removeObsolete(ctx, receipt, new Set())
    removeFile(ctx, receipt.doc.file, 'removed bundle record')
  }
  delete ctx.state.folder
  ctx.bundleChanged = true
}

function object(value, where) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error(`${where} must hold a JSON object.`)
  return value
}

function array(value = [], where) {
  if (!Array.isArray(value)) throw Error(`${where} must hold an array.`)
  return value
}

function strings(value, where) {
  const list = array(value, where)
  if (list.some(item => typeof item !== 'string')) throw Error(`${where} must hold a list of strings.`)
  return list
}

function extend(list, names) {
  for (const name of names) if (!list.includes(name)) list.push(name)
  return list
}

/** Original bytes, proposed bytes and module owners, indexed by destination. */
class Files {
  entries = new Map()

  entry(file) {
    if (!this.entries.has(file)) {
      let before
      try { before = fs.readFileSync(file) } catch (error) { if (error.code !== 'ENOENT') throw error }
      this.entries.set(file, { file, before, next: before })
    }
    return this.entries.get(file)
  }

  document(file) {
    const entry = this.entry(file)
    if (entry.owner) throw Error(`${shown(file)} is also the module for ${entry.owner}.`)
    entry.document = true
    return entry
  }

  text(file) {
    const bytes = this.document(file).next
    if (!bytes) throw Error(`There is no ${shown(file)}.`)
    const text = bytes.toString('utf8')
    if (!Buffer.from(text).equals(bytes)) throw Error(`${shown(file)} is not valid UTF-8.`)
    return { file, text, value: text, plain: true }
  }

  json(file, fallback) {
    const text = this.document(file).next?.toString('utf8')
    let value = fallback
    if (text !== undefined) {
      try { value = JSON.parse(text) } catch (error) { throw Error(`${shown(file)} is not valid JSON (${error.message}).`) }
    } else if (fallback === undefined) throw Error(`There is no ${shown(file)}.`)
    return { file, text, value, original: JSON.stringify(value) }
  }

  save({ file, text, value, original, plain }, firstLine) {
    if (plain) {
      if (value === text) return false
      this.entry(file).next = Buffer.from(value)
      return true
    }
    if (original === JSON.stringify(value)) return false
    const indent = text?.match(/^[ \t]+(?=\S)/m)?.[0] || (text?.trim().includes('\n') ? '  ' : '')
    const eol = text?.includes('\r\n') ? '\r\n' : '\n'
    const last = text === undefined ? '\n' : text.match(/(?:\r?\n)+$/)?.[0] || ''
    const body = text === undefined && firstLine ? firstLine : JSON.stringify(value, null, indent).replaceAll('\n', eol)
    this.entry(file).next = Buffer.from(body + last)
    return true
  }

  // Several hosts call their root module offer-polyfill.mjs.
  // An existing copy can be refreshed when its identifying header matches.
  fits(file, bytes, owner) {
    const entry = this.entry(file)
    if (entry.owner) return entry.owner === owner
    if (entry.document) return false
    if (!entry.next || entry.next.equals(bytes)) return true
    const header = bytes.toString('utf8').split('\n', 1)[0]
    return header.includes(owner + ' plugin') && entry.next.toString('utf8').startsWith(header + '\n')
  }

  copy(file, bytes, owner) {
    const entry = this.entry(file)
    if (entry.document || (entry.owner && entry.owner !== owner)) {
      throw Error(`${owner} and ${entry.owner || 'a manifest'} require different files at ${shown(file)}. Use separate plugin folders. Nothing was changed.`)
    }
    entry.owner = owner
    if (entry.next?.equals(bytes)) return false
    entry.next = bytes
    return true
  }

  commit() {
    const changes = [...this.entries.values()].filter(({ next, before }) => next ? !before?.equals(next) : before)
    const dirs = []
    const staged = []
    function makeDir(dir) {
      if (fs.existsSync(dir)) return
      makeDir(path.dirname(dir))
      fs.mkdirSync(dir)
      dirs.push(dir)
    }
    // Prepare every replacement before publishing the first. Keep the originals
    // on the same filesystem until every rename succeeds.
    for (const change of changes) {
      const { file, before } = change
      const stat = fs.statSync(file, { throwIfNoEntry: false })
      if (Boolean(stat) !== Boolean(before) || (stat && !fs.readFileSync(file).equals(before))) {
        throw Error(`${shown(file)} changed during setup. Run the command again.`)
      }
      if (stat) fs.accessSync(file, fs.constants.W_OK)
      change.mode = stat?.mode
    }
    try {
      for (const { file, before, next, mode } of changes) {
        makeDir(path.dirname(file))
        const temp = path.join(path.dirname(file), '.add-polyfill-' + randomUUID())
        const item = { file, temp, backup: temp + '.original', before, next }
        staged.push(item)
        if (next) {
          fs.writeFileSync(temp, next, { flag: 'wx', mode })
          if (mode !== undefined) fs.chmodSync(temp, mode)
        }
      }
      for (const item of staged) {
        if (item.before) {
          fs.renameSync(item.file, item.backup)
          item.saved = true
        }
        if (item.next) {
          fs.renameSync(item.temp, item.file)
          item.installed = true
        }
      }
    } catch (error) {
      for (const item of staged.reverse()) {
        if (item.saved) fs.renameSync(item.backup, item.file)
        else if (item.installed) fs.unlinkSync(item.file)
        if (fs.existsSync(item.temp)) fs.unlinkSync(item.temp)
      }
      for (const dir of dirs.reverse()) fs.rmdirSync(dir)
      throw error
    }
    for (const item of staged) if (item.saved) fs.unlinkSync(item.backup)
  }
}

/** The nearest marketplace, up to the root of the plugin's repository. */
function marketplaceFor(dir, files) {
  for (let folder = dir; ; folder = path.dirname(folder)) {
    const file = pluginPath(folder, '.claude-plugin/marketplace.json')
    if (fs.existsSync(file)) {
      const market = files.json(file)
      object(market.value, shown(file))
      return market
    }
    if (fs.existsSync(path.join(folder, '.git')) || folder === path.dirname(folder)) return
  }
}

function claudeOfferPath(state) {
  return state.alternateOffer ? 'hooks/offer-polyfill.install.ts' : 'hooks/offer-polyfill.ts'
}

async function copyClaudeOffer(ctx) {
  const { dir, state, files } = ctx
  const path = claudeOfferPath(state)
  const current = files.entry(pluginPath(dir, path)).next
  if (current && digest(current) !== state.offerHash) {
    const original = await ctx.offerBytes()
    if (!original || !current.equals(original)) {
      if (state.alternateOffer || files.entry(pluginPath(dir, 'hooks/offer-polyfill.install.ts')).next) {
        throw Error('Both Claude Code offer paths are in use.')
      }
      state.alternateOffer = true
    }
  }
  const file = await ctx.copy(claudeOfferPath(state))
  const { before, next } = files.entry(file)
  if (!before?.equals(next) || state.offerHash) state.offerHash = digest(next)
}

async function claude(ctx) {
  const { dir, files, manifest, names, save, todo, state } = ctx
  const pkg = manifest.value
  const wanted = array(pkg.optionalDependencies, 'optionalDependencies')
  const added = []
  for (const name of names) {
    const id = name + '@' + MARKETPLACE
    if (wanted.some(item => item === id || (item?.name === name && item.marketplace === MARKETPLACE))) continue
    wanted.push(id)
    added.push(id)
  }
  pkg.optionalDependencies = wanted
  save(manifest, 'optionalDependencies now names ' + added.join(', '))
  await copyClaudeOffer(ctx)

  const market = marketplaceFor(dir, files)
  if (market && Array.isArray(market.value?.plugins) && market.value.plugins.some(p => p?.name === pkg.name)) {
    const allowed = market.value.allowCrossMarketplaceDependenciesOn
    if (!allowed?.includes(MARKETPLACE)) state.marketAdded = true
    market.value.allowCrossMarketplaceDependenciesOn = extend(strings(allowed, 'allowCrossMarketplaceDependenciesOn'), [MARKETPLACE])
    save(market, 'allows dependencies on ' + MARKETPLACE)
  } else {
    const why = market ? `${shown(market.file)} does not list ${pkg.name}.` : 'No marketplace file lists this plugin here.'
    todo.push(`${why} In the marketplace.json that does, add:\n\n    "allowCrossMarketplaceDependenciesOn": ["${MARKETPLACE}"]`)
  }
}

function claudeDependency(item) {
  return typeof item === 'string' ? item.endsWith('@' + MARKETPLACE) : item?.marketplace === MARKETPLACE
}

async function removeClaudeOffer(ctx, name) {
  const { manifest, files, dir, state } = ctx
  const deps = array(manifest.value.optionalDependencies, 'optionalDependencies')
  const left = deps.filter(item => item !== name + '@' + MARKETPLACE && !(item?.name === name && claudeDependency(item)))
  if (left.length === deps.length) return
  const module = files.entry(pluginPath(dir, claudeOfferPath(state))).next
  if (!state.offerHash) {
    const source = module && await ctx.offerBytes()
    if (!source || !module.equals(source)) return
    state.offerHash = digest(module)
  }
  if (left.length) manifest.value.optionalDependencies = left
  else delete manifest.value.optionalDependencies
  ctx.save(manifest, 'removed the install offer for ' + name)
  if (!state.marketAdded || left.some(claudeDependency) || array(manifest.value.dependencies, 'dependencies').some(claudeDependency)) return
  const market = marketplaceFor(dir, files)
  if (market?.value.plugins?.length === 1 && market.value.plugins[0].name === manifest.value.name) {
    const allow = strings(market.value.allowCrossMarketplaceDependenciesOn, 'allowCrossMarketplaceDependenciesOn').filter(n => n !== MARKETPLACE)
    if (allow.length) market.value.allowCrossMarketplaceDependenciesOn = allow
    else delete market.value.allowCrossMarketplaceDependenciesOn
    ctx.save(market, 'removed the offer marketplace permission')
  }
  delete state.marketAdded
}

function claudeHookFiles(ctx) {
  const { dir, manifest, files, state } = ctx
  const offer = pluginPath(dir, claudeOfferPath(state))
  const combined = pluginPath(dir, 'hooks/register-polyfills.ts')
  const bundled = state.folder && withoutLinks(dir, bundlePath(state.folder, 'folder') + '/' + HOOK)
  const declaration = manifest.value.hooks
  const inline = declaration !== undefined && typeof declaration !== 'string'
  const file = pluginPath(dir, inline ? 'hooks/hooks.json' : declaration || 'hooks/hooks.json')
  const doc = inline ? undefined : files.json(file, {})
  const modules = strings(doc ? object(doc.value, file).modules : undefined, 'modules')
  const entries = modules.map(entry => pluginPath(dir, path.resolve(path.dirname(file), entry)))
  const known = [bundled, ctx.oldHook]
  const bytes = files.entry(offer).next
  if (files.entry(offer).owner || (bytes && state.offerHash === digest(bytes))) known.push(offer)
  if (state.combinedHash && files.entry(combined).next && digest(files.entry(combined).next) === state.combinedHash) known.push(combined)
  return { offer, combined, bundled, file, inline, doc, modules, own: entries.find(entry => !known.includes(entry)) }
}

async function configureClaudeHooks(ctx) {
  const { files, state, todo } = ctx
  const { offer, combined, bundled, file, inline, doc, modules, own } = claudeHookFiles(ctx)
  const hooks = []
  if (array(ctx.manifest.value.optionalDependencies, 'optionalDependencies').some(claudeDependency) &&
      (ctx.names.length || state.offerHash || files.entry(offer).next?.toString('utf8').startsWith('// offer-polyfill.ts:'))) {
    if (bundled && !ctx.names.length) {
      await copyClaudeOffer(ctx)
    }
    hooks.push({ entry: offer, imported: 'offerPolyfills', call: 'offerPolyfills' })
  }
  if (bundled) hooks.push({ entry: bundled, imported: 'register as events', call: 'events' })
  const importLine = (from, hook) => {
    const spec = relative(path.dirname(from), hook.entry).replace(/\.ts$/, '')
    return `import { ${hook.imported} } from '${spec.replaceAll("'", "\\'")}'`
  }
  if (own) {
    const text = files.entry(own).next?.toString('utf8') || ''
    for (const hook of hooks) {
      if (!text.includes(importLine(own, hook)) || !text.includes(hook.call + '(on)')) {
        todo.push(`Your plugin already has a hooks module (${shown(own)}). Add these two lines to it:\n\n    ${importLine(own, hook)}\n    ${hook.call}(on)   // inside register(on)`)
      }
    }
  } else if (hooks.length) {
    let entry = hooks[0].entry
    if (hooks.length > 1) {
      const bytes = Buffer.from(hooks.map(h => importLine(combined, h)).join('\n') +
        '\n\nexport function register(on) {\n' + hooks.map(h => '  ' + h.call + '(on)').join('\n') + '\n}\n')
      const before = files.entry(combined).next
      if (before && digest(before) !== state.combinedHash) throw Error(`${shown(combined)} is in use.`)
      if (files.copy(combined, bytes, 'Claude Code')) ctx.done.set(combined, 'registers the bundle and the install offer')
      state.combinedHash = digest(bytes)
      entry = combined
    }
    const list = [relative(path.dirname(file), entry)]
    if (inline) todo.push(`Your plugin.json holds its hooks inline. Move them to hooks/hooks.json and add: "modules": ${JSON.stringify(list)}`)
    else if (!isDeepStrictEqual(modules, list)) {
      doc.value.modules = list
      ctx.save(doc, 'names the module', `{ "modules": ${JSON.stringify(list)} }`)
    }
  }
  if (!own && !inline) {
    for (const [key, entry, needed] of [['offerHash', offer, hooks.some(h => h.entry === offer)], ['combinedHash', combined, hooks.length > 1]]) {
      if (needed || !state[key]) continue
      const bytes = files.entry(entry).next
      if (bytes && digest(bytes) === state[key]) removeFile(ctx, entry, 'removed the unused hooks module')
      delete state[key]
    }
  }
}

function listFile(file, names, { files, save }) {
  const doc = files.json(file, [])
  extend(strings(doc.value, shown(file)), names)
  save(doc, 'names ' + names.join(', '))
}

function codexConfig({ dir, files, manifest }) {
  const declaration = manifest.value.mcpServers
  if (declaration !== undefined && typeof declaration !== 'string') {
    const inline = object(declaration, 'mcpServers')
    return { doc: manifest, servers: object(inline.mcpServers ?? inline, 'mcpServers') }
  }
  const doc = files.json(pluginPath(dir, declaration ?? '.mcp.json'), declaration === undefined ? {} : undefined)
  const config = object(doc.value, doc.file)
  if (config.mcpServers === undefined) config.mcpServers = {}
  return { doc, servers: object(config.mcpServers, 'mcpServers') }
}

const EVENT_ENV = [
  'CODEX_HOME', 'MCP_EVENTS_OFF', 'MCP_EVENTS_STATE', 'MCP_EVENTS_SERVERS', 'MCP_EVENTS_SKIP', 'MCP_EVENTS_PRE_STANDARD',
  'MCP_EVENTS_CODEX_BIN', 'MCP_EVENTS_CODEX_REMOTE', 'MCP_EVENTS_BATCH_MS', 'MCP_EVENTS_WAKE_GAP_S',
  'MCP_EVENTS_WAKES_PER_HOUR', 'MCP_EVENTS_WAKE_VALUES', 'MCP_EVENTS_MIN_POLL_MS', 'MCP_EVENTS_CONNECT_TIMEOUT_MS',
  'MCP_EVENTS_RELAY', 'MCP_EVENTS_RELAY_URL', 'MCP_EVENTS_RELAY_ACCESS_KEY', 'MCP_EVENTS_RELAY_FILE',
  'MCP_EVENTS_PUBLIC_URL', 'MCP_EVENTS_RECEIVER_PORT',
]

function codexBundleEntry(ctx, folder, remove = false) {
  const owner = ctx.manifest.value.name
  if (typeof owner !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(owner) || ['mcp', 'mcp-events'].includes(owner)) {
    throw Error('Codex Events needs a distinct lowercase plugin name using letters, digits and single hyphens.')
  }
  const key = owner + '-events'
  const prefix = owner.toUpperCase().replaceAll('-', '_') + '_EVENTS_'
  const entry = { command: 'node', args: ['./' + folder + '/helper.js', '--bundled'], cwd: '.',
    env_vars: [...EVENT_ENV, prefix + 'PUBLIC_URL', prefix + 'RECEIVER_PORT'], startup_timeout_sec: 30 }
  let { doc, servers } = codexConfig(ctx)
  if (doc === ctx.manifest) {
    // The bundle reads the owner's JSON file. A second host may already
    // use the root .mcp.json for a different set of servers.
    const inline = doc.value.mcpServers
    let destination = './.mcp.json'
    let external = ctx.files.json(pluginPath(ctx.dir, destination), {})
    if (external.text !== undefined) {
      destination = './.codex-plugin/mcp-servers.json'
      external = ctx.files.json(pluginPath(ctx.dir, destination), {})
      if (external.text !== undefined) throw Error(`${destination} is in use. Set mcpServers to a file before bundling.`)
    }
    external.value = inline.mcpServers ? inline : { mcpServers: servers }
    doc.value.mcpServers = destination
    ctx.save(doc, 'names the MCP server file')
    doc = external
  }
  const current = servers[key]
  if (current && !isDeepStrictEqual(current, entry) && !(ctx.state.serverHash && digest(Buffer.from(JSON.stringify(current))) === ctx.state.serverHash)) {
    throw Error(`Codex server ${key} is in use in ${shown(doc.file)}. The bundle requires this key.`)
  }
  if (remove) {
    delete servers[key]
    delete ctx.state.serverHash
  } else {
    servers[key] = entry
    ctx.state.serverHash = digest(Buffer.from(JSON.stringify(entry)))
  }
  ctx.save(doc, (remove ? 'removed ' : 'registered ') + key)
}

function codexWrapper(dir, server) {
  if (!server || typeof server.command !== 'string' || path.basename(server.command).replace(/\.exe$/i, '') !== 'node' ||
      !Array.isArray(server.args) || typeof server.args[0] !== 'string' || server.args[1] !== '--') return
  const module = path.resolve(dir, server.cwd ?? '.', server.args[0])
  return ['offer-polyfill.mjs', 'offer-polyfill.codex.mjs'].map(name => pluginPath(dir, name)).find(file => file === module)
}

async function removeCodexOffer(ctx, name) {
  const { dir, files, state } = ctx
  const sharedFile = pluginPath(dir, 'polyfills.json')
  const separateFile = pluginPath(dir, 'polyfills.codex.json')
  const { doc, servers } = codexConfig(ctx)
  const wrappers = Object.values(servers).map(server => codexWrapper(dir, server)).filter(Boolean)
  const rootModule = files.entry(pluginPath(dir, 'offer-polyfill.mjs'))
  const shared = rootModule.owner === 'Antigravity' || rootModule.next?.toString('utf8').split('\n', 1)[0].includes('Antigravity plugin')
  if (!state.module && !wrappers.length) {
    // Older setups without a server cwd supplied the wrapper as a manual step.
    for (const module of ['offer-polyfill.mjs', 'offer-polyfill.codex.mjs']) {
      const bytes = files.entry(pluginPath(dir, module)).next
      if (!bytes || !bytes.toString('utf8').split('\n', 1)[0].includes('Codex plugin')) continue
      const source = await ctx.offerBytes()
      if (source && bytes.equals(source)) {
        state.module = module
        state.offerHash = digest(bytes)
        break
      }
    }
    if (!state.module) return
  }
  const list = files.json(state.separate ? separateFile : sharedFile, [])
  const previous = strings(list.value, list.file)
  const left = previous.filter(item => item !== name)
  if (!state.separate && left.length && (wrappers.length || state.module)) {
    listFile(separateFile, left, ctx)
    state.separate = true
    ctx.refreshOffer = true
    if (!shared) removeFile(ctx, sharedFile, 'moved remaining offers to polyfills.codex.json')
    if (left.length < previous.length) ctx.done.set(separateFile, 'removed the install offer for ' + name)
    return
  }
  if (previous.length === left.length) return
  if (left.length) {
    list.value = left
    ctx.save(list, 'removed the install offer for ' + name)
    return
  }
  if (!shared || state.separate) removeFile(ctx, list.file, 'removed the install offer for ' + name)
  if (!state.offerHash && wrappers.length) {
    const module = wrappers[0]
    const bytes = files.entry(module).next
    const source = bytes && await ctx.offerBytes()
    if (source && bytes.equals(source)) {
      state.module = path.basename(module)
      state.offerHash = digest(bytes)
    }
  }
  for (const [key, server] of Object.entries(servers)) {
    if (!codexWrapper(dir, server)) continue
    const [, , command, ...args] = server.args
    server.command = command
    if (args.length || state.wrapper?.hadArgs) server.args = args
    else delete server.args
    const env = strings(server.env_vars, 'env_vars').filter(item => !(state.wrapper?.addedEnv || []).includes(item))
    if (env.length || state.wrapper?.hadEnv) server.env_vars = env
    else delete server.env_vars
    ctx.save(doc, 'removed the install offer wrapper from ' + key)
  }
  if (state.module && ['offer-polyfill.mjs', 'offer-polyfill.codex.mjs'].includes(state.module)) {
    const file = pluginPath(dir, state.module)
    const bytes = files.entry(file).next
    if (bytes && digest(bytes) === state.offerHash) removeFile(ctx, file, 'removed the unused offer module')
  }
  delete state.wrapper
  delete state.offerHash
  delete state.module
}

async function codex(ctx) {
  const { dir, manifest, names, copy, save, todo, files, state } = ctx
  const { doc, servers } = codexConfig(ctx)
  const local = Object.entries(servers).filter(([key, server]) =>
    !(state.folder && key === manifest.value.name + '-events') &&
    typeof server?.command === 'string' && server.command && !server.url && (!server.type || server.type === 'stdio'))
  if (!local.length) return 'This Codex plugin needs a local stdio server to offer a polyfill. Nothing changed for Codex.'

  function cwd(server) {
    if (server.cwd !== undefined && typeof server.cwd !== 'string') throw Error('The server cwd must be a folder name.')
    return path.resolve(dir, server.cwd ?? '.')
  }
  const module = 'offer-polyfill.mjs'
  const alternate = 'offer-polyfill.codex.mjs'
  if (state.folder) state.separate = true
  const wrapped = local.find(([, server]) => codexWrapper(dir, server))
  const moduleFile = wrapped ? await copy(codexWrapper(dir, wrapped[1])) : await copy(module, alternate)
  if (!files.entry(moduleFile).before || state.module === path.basename(moduleFile)) {
    state.module = path.basename(moduleFile)
    state.offerHash = digest(files.entry(moduleFile).next)
  }
  if (!wrapped) {
    const [name, server] = local[0]
    const args = strings(server.args, 'args')
    const env = strings(server.env_vars === undefined ? [] : server.env_vars, 'env_vars')
    const wrapper = [relative(cwd(server), moduleFile), '--', server.command, ...args]
    if (server.cwd === undefined) {
      // Codex starts a server with no cwd in the session's folder, where the
      // wrapper's relative path does not resolve. A cwd would move the server too.
      const entry = { ...server, command: 'node', args: wrapper, cwd: '.', env_vars: extend([...env], ['CODEX_HOME', 'CODEX_CLI_PATH']) }
      todo.push(`The ${name} server has no cwd, so Codex starts it in the session's folder. The wrapper is found only from the plugin's folder, and a cwd there starts your server there too. If your server does not need the session's folder, replace its entry with:\n\n` +
        JSON.stringify({ [name]: entry }, null, 2).replace(/^/gm, '    '))
    } else {
      state.wrapper = { hadArgs: server.args !== undefined, hadEnv: server.env_vars !== undefined,
        addedEnv: ['CODEX_HOME', 'CODEX_CLI_PATH'].filter(key => !env.includes(key)) }
      server.args = wrapper
      server.command = 'node'
      server.env_vars = extend(env, ['CODEX_HOME', 'CODEX_CLI_PATH'])
      save(doc, `wraps the ${name} stdio server`)
    }
  }
  listFile(pluginPath(dir, state.separate ? 'polyfills.codex.json' : 'polyfills.json'), names, ctx)
}

async function copilot(ctx) {
  const { dir, manifest, names, copy, save } = ctx
  const pkg = manifest.value
  if (pkg.extensions === undefined) pkg.extensions = 'extensions/'
  const folder = pluginPath(dir, pkg.extensions)
  save(manifest, 'names the extensions directory')
  await copy(path.join(folder, 'offer-polyfill/extension.mjs'))
  listFile(pluginPath(dir, path.join(folder, 'offer-polyfill/polyfills.json')), names, ctx)
}

/** Both package drop-ins read agentPolyfill and ship beside package.json. */
function packageEntries(pkg, names, module) {
  pkg.agentPolyfill = extend(strings(pkg.agentPolyfill, 'agentPolyfill'), names)
  if (pkg.files !== undefined) {
    const allowed = strings(pkg.files, 'files')
    if (!allowed.includes('./' + module)) extend(allowed, [module])
  }
}

async function pi({ dir, manifest, names, copy, save, todo }) {
  const pkg = manifest.value
  const module = 'offer-polyfill.ts'
  const pi = object(pkg.pi === undefined ? {} : pkg.pi, 'pi')
  const resources = ['extensions', 'skills', 'prompts', 'themes']
  const implicit = resources.every(key => pi[key] === undefined) &&
    resources.some(key => fs.statSync(path.join(dir, key), { throwIfNoEntry: false })?.isDirectory())
  if (implicit) {
    todo.push('Pi discovers resources in conventional folders. List your existing extensions/, skills/, prompts/ and themes/ under the corresponding pi keys, then add "./offer-polyfill.ts" to pi.extensions.')
  } else {
    const extensions = strings(pi.extensions, 'pi.extensions')
    if (!extensions.includes(module)) extend(extensions, ['./' + module])
    pi.extensions = extensions
    pkg.pi = pi
  }
  packageEntries(pkg, names, module)
  save(manifest, implicit ? 'names the requested forms' : 'names the extension and requested forms')
  await copy()
}

async function opencode({ dir, files, manifest, names, copy, save, todo }) {
  const pkg = manifest.value
  let exports = pkg.exports
  const primary = 'offer-polyfill.mjs'
  const alternate = 'offer-polyfill.opencode.mjs'
  const file = exports?.['./tui'] === './' + alternate ? await copy(alternate, primary) : await copy(primary, alternate)
  const module = path.basename(file)
  const entry = relative(dir, file)
  if (exports === undefined || exports === null) {
    const main = pkg.main ?? ['index.js', 'index.json', 'index.node'].find(name => fs.existsSync(path.join(dir, name)))
    exports = main === undefined ? {} : { '.': relative(dir, pluginPath(dir, main)) }
  } else if (typeof exports === 'string' || Array.isArray(exports)) {
    exports = { '.': exports }
  } else {
    const keys = Object.keys(object(exports, 'exports'))
    if (keys.some(key => !key.startsWith('.'))) {
      if (keys.some(key => key.startsWith('.'))) throw Error('exports mixes conditions and subpaths.')
      exports = { '.': exports }
    }
  }
  if (!Object.hasOwn(exports, '.') && !pkg.main) {
    todo.push('If this plugin has a server module, add its path under exports["."].')
  }
  if (!Object.hasOwn(exports, './tui')) exports['./tui'] = entry
  else if (exports['./tui'] !== entry) {
    const target = exports['./tui']
    const own = typeof target === 'string' ? pluginPath(dir, target) : undefined
    const text = own && files.entry(own).next?.toString('utf8')
    if (!text || !/\bofferPolyfills\s*\(\s*context\b/.test(text)) {
      const from = own ? relative(path.dirname(own), file) : entry
      const where = own ? shown(own) : 'your ./tui module (adjust the import path for its folder)'
      todo.push(`Add these two lines to ${where}:\n\n    import { offerPolyfills } from '${from}'\n    void offerPolyfills(context)   // inside setup(context)`)
    }
  }
  pkg.exports = exports
  packageEntries(pkg, names, module)
  save(manifest, 'names the requested polyfills and terminal module')
}

async function muse(ctx) {
  const { dir, manifest, names, copy, save, todo } = ctx
  const pkg = manifest.value
  const capabilities = object(pkg.capabilities === undefined ? {} : pkg.capabilities, 'capabilities')
  const hooks = array(capabilities.hooks, 'capabilities.hooks')
  const hook = { id: 'offer-polyfill', event: 'SessionStart',
    command: ['node', '--disable-warning=ExperimentalWarning', 'hooks/offer-polyfill.mjs'], timeoutMs: 6000 }
  const existing = hooks.find(entry => entry?.id === hook.id)
  if (!existing) {
    hooks.push(hook)
    capabilities.hooks = hooks
    pkg.capabilities = capabilities
    save(manifest, 'names the SessionStart hook')
  } else if (!isDeepStrictEqual(existing, hook)) {
    todo.push('The offer-polyfill hook id is in use. Add this entry to capabilities.hooks with a free id:\n\n' + JSON.stringify(hook, null, 2))
  }
  await copy()
  listFile(pluginPath(dir, 'hooks/polyfills.json'), names, ctx)
}

async function antigravity(ctx) {
  const { dir, files, manifest, names, copy, save, todo } = ctx
  const name = manifest.value.name
  if (typeof name !== 'string' || !name.trim()) throw Error('Antigravity needs a name in plugin.json.')
  const matcher = 'mcp_' + name + '_deps_offer'
  if (matcher.length > 64) return 'The tool name ' + matcher + ' exceeds 64 characters. Use a shorter plugin name. Nothing changed for Antigravity.'
  const command = mode => ({ type: 'command', command: 'node ./offer-polyfill.mjs ' + mode, timeout: 15 })
  const group = { SessionStart: [command('start')], PreToolUse: [{ matcher, hooks: [command('gate')] }] }
  const deps = { command: 'node', args: ['${PLUGIN_ROOT}/offer-polyfill.mjs', 'server'], timeoutSeconds: 600, tools: { offer: { eager: true } } }
  const hooks = files.json(pluginPath(dir, 'hooks.json'), {})
  const groups = object(hooks.value, 'hooks.json')
  if (!Object.hasOwn(groups, 'polyfill-offer')) {
    groups['polyfill-offer'] = group
    save(hooks, 'adds the polyfill-offer hook group')
  } else if (!isDeepStrictEqual(groups['polyfill-offer'], group)) {
    todo.push('In hooks.json, add this group under a free name:\n\n' + JSON.stringify({ 'polyfill-offer': group }, null, 2))
  }
  const config = files.json(pluginPath(dir, 'mcp_config.json'), {})
  const settings = object(config.value, 'mcp_config.json')
  if (settings.mcpServers === undefined) settings.mcpServers = {}
  const servers = settings.mcpServers
  if (servers && typeof servers === 'object' && !Array.isArray(servers) && !Object.hasOwn(servers, 'deps')) {
    servers.deps = deps
    save(config, 'adds the deps server')
  } else if (!isDeepStrictEqual(servers?.deps, deps)) {
    todo.push('In mcp_config.json, merge this server under a free key. Use that key in the PreToolUse matcher and append it to both hook commands in hooks.json:\n\n' +
      JSON.stringify({ mcpServers: { deps } }, null, 2))
  }
  await copy()
  listFile(pluginPath(dir, 'polyfills.json'), names, ctx)
}

/** Edit only top-level lists of plugin, tool and hook names. */
function yamlLists(text, wanted) {
  const eol = text.match(/\r?\n/)?.[0] || '\n'
  const lines = text.split(/(?<=\n)/)
  const fields = []
  let end = lines.length
  for (const [i, line] of lines.entries()) {
    const body = (i === 0 ? line.replace(/^\uFEFF/, '') : line).replace(/\r?\n$/, '')
    if (/^\s*(?:#|$)/.test(body)) continue
    if (i >= end) return
    if (/^---(?:\s+#.*)?$/.test(body) && !fields.length) continue
    if (/^\.\.\.(?:\s+#.*)?$/.test(body)) {
      end = i
      continue
    }
    if (fields.length && /^(?:\s|-(?:\s|$))/.test(body)) continue
    const key = /^([\w.-]+(?:[ \t]+[\w.-]+)*|"[^"\\]*"|'[^']*')[ \t]*:(?=\s|$)/.exec(body)
    if (!key) return
    fields.push({ key: key[1].replace(/^['"]|['"]$/g, ''), index: i, value: body.slice(key[0].length).trimStart() })
  }

  const seen = new Set()
  const nameOf = item => /^(?:([\w./-]+)|'([\w./-]+)'|"([\w./-]+)")$/.exec(item)?.slice(1).find(Boolean)
  for (const [n, { key, index, value }] of fields.entries()) {
    if (!Object.hasOwn(wanted, key)) continue
    if (seen.has(key)) return
    seen.add(key)
    const items = []
    let indent
    let last = index
    for (let i = index + 1; i < (fields[n + 1]?.index ?? end); i++) {
      const body = lines[i].trimEnd()
      if (!body || body.trimStart().startsWith('#')) continue
      const item = /^( *)-[ \t]+(.+?)(?:[ \t]+#.*)?$/.exec(body)
      if (!item || (indent !== undefined && item[1] !== indent)) return
      indent = item[1]
      items.push(nameOf(item[2]))
      last = i
    }
    if (indent !== undefined) {
      if (value && !value.startsWith('#')) return
      if (items.includes(undefined)) return
      const ending = lines[last].match(/\r?\n$/)?.[0] || ''
      for (const name of wanted[key].filter(name => !items.includes(name))) {
        lines[last] += ending ? indent + '- ' + name + ending : eol + indent + '- ' + name
      }
    } else {
      const flow = /^\[([^\[\]]*)\][ \t]*(?:#.*)?$/.exec(value)
      if (!flow) return
      const body = flow[1].trimEnd()
      if (body) items.push(...body.replace(/,$/, '').split(',').map(item => nameOf(item.trim())))
      if (items.includes(undefined)) return
      const missing = wanted[key].filter(name => !items.includes(name))
      if (missing.length) {
        const pos = lines[index].indexOf('[') + 1 + body.length
        const separator = body.endsWith(',') ? ' ' : body ? ', ' : ''
        lines[index] = lines[index].slice(0, pos) + separator + missing.join(', ') + lines[index].slice(pos)
      }
    }
  }
  const missing = Object.entries(wanted).filter(([key]) => !seen.has(key)).map(([key, names]) => key + ': [' + names.join(', ') + ']')
  if (missing.length) {
    const before = lines.slice(0, end).join('')
    const after = lines.slice(end).join('')
    return before + (before && !before.endsWith('\n') ? eol : '') + missing.join(eol) + (after || before.endsWith('\n') ? eol : '') + after
  }
  return lines.join('')
}

async function hermes({ dir, files, manifest, names, copy, save, todo }) {
  const python = files.text(pluginPath(dir, '__init__.py')).text
  manifest.name = manifest.text.match(/^name:[ \t]+['"]?([\w.-]+)/m)?.[1]
  const wanted = { requires_plugins: names, provides_tools: ['offer_polyfill'], provides_hooks: ['pre_llm_call', 'pre_tool_call'] }
  const updated = yamlLists(manifest.text, wanted)
  if (updated === undefined) {
    const lines = Object.entries(wanted).map(([key, names]) => '    ' + key + ': [' + names.join(', ') + ']')
    todo.push('In plugin.yaml, add these names to the existing lists:\n\n' + lines.join('\n'))
  } else {
    manifest.value = updated
    save(manifest, 'names the requested plugins, tool and hooks')
  }
  await copy()
  const lines = python.split(/\r?\n/)
  const start = lines.findIndex(line => /^def\s+register\s*\(.*\).*:\s*(?:#.*)?$/.test(line))
  const body = []
  if (start >= 0) {
    for (const line of lines.slice(start + 1)) {
      if (/^[^\s#]/.test(line)) break
      body.push(line.trim())
    }
  }
  const imported = /^from\s+\._offer_polyfill\s+import\s+offer_polyfills\s*(?:#.*)?$/
  if (![...lines, ...body].some(line => imported.test(line)) || !body.some(line => /^offer_polyfills\(\s*ctx\s*\)\s*(?:#.*)?$/.test(line))) {
    todo.push('In __init__.py, add the import and call the helper inside register(ctx):\n\n    from ._offer_polyfill import offer_polyfills\n    offer_polyfills(ctx)')
  }
}

main().catch(error => {
  process.stderr.write(`add-polyfill: ${error.message}\n`)
  process.exitCode = 1
})
