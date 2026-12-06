#!/usr/bin/env node
// Bundle supported polyfills for the plugin's own servers. On other hosts,
// offer to install the full polyfill once. Needs Node.js 18 or later.
// Use --ask for bundled consent, --offer to offer every install, or
// --no-offer to set up only bundles. A missing manifest keeps an installed copy.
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
                      remote sources require HTTPS except on loopback
  --ask               ask once before a bundled copy starts (default: no prompt)
  --no-ask            turn off the bundled prompt
  --no-combine        keep this plugin's servers with its own bundled copy
  --offer             always offer the full install instead of bundling
  --no-offer          skip polyfills that can only be offered

Run again to refresh copied files and keep the plugin's bundle.json.
A missing manifest keeps an installed bundle. Use --offer to replace it.
The bundled prompt and combine options require at least one available bundle.
`

function options(args) {
  const opts = { hosts: [], names: [] }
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
      } else {
        if (arg === '--plugin' && opts.plugin) throw Error('Use --plugin only once.')
        opts[arg.slice(2)] = value
      }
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
  const dir = fs.realpathSync(opts.plugin ?? process.cwd())
  const files = new Files()
  const selected = []
  const collection = !fs.existsSync(path.join(dir, 'plugin.yaml')) &&
    ['mcp/plugin.json', 'runtime/plugin.yaml'].some(file => fs.existsSync(path.join(dir, file)))
  function readManifest(host) {
    if (host === HOSTS.hermes && collection) {
      const file = withoutLinks(dir, 'runtime/plugin.yaml')
      if (files.entry(file).next) return files.text(file)
      return { file, plain: true, value: '', text: '' }
    }
    const file = pluginPath(dir, host.manifest)
    if (host.manifest === 'plugin.yaml') return files.text(file)
    const manifest = files.json(file)
    object(manifest.value, file)
    return manifest
  }
  for (const [id, host] of Object.entries(HOSTS)) {
    const named = opts.hosts.includes(id)
    const file = path.join(dir, host.manifest)
    const found = (id === 'hermes' && collection) || fs.existsSync(file) && (!host.beside || host.beside.some(entry => fs.existsSync(path.join(dir, entry))))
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
  const forms = new Set(opts.names.map(name => safeKey(aliases.get(name) || name)))
  const sources = new Map(selected.map(id => [id, sourceFor(opts.from, id)]))
  const manifests = new Map()
  const statePath = id => withoutLinks(dir, ['claude-code', 'codex'].includes(id)
    ? path.dirname(HOSTS[id].manifest) + '/.add-polyfill.json' : '.add-polyfill-' + id + '.json')
  for (const form of forms) {
    let supported = false
    for (const id of selected) {
      const bundle = !opts.offer && await bundleManifest(sources.get(id), form, id)
      if (bundle) manifests.set(id + '/' + form, bundle)
      if (bundle || Object.hasOwn(HOSTS[id].names, form) ||
          (!opts.offer && Object.hasOwn(files.json(statePath(id), {}).value.bundles || {}, form))) supported = true
    }
    if (!supported) throw Error(`No selected host offers "${form}". Nothing was changed.\n${USAGE}`)
  }
  if (!manifests.size && (opts.ask || opts['no-ask'] || opts['no-combine'])) {
    throw Error('--ask, --no-ask and --no-combine require an available bundle. Nothing was changed.')
  }

  // All hosts share a plan. Two edits to the same manifest build on each other.
  const reports = []
  for (const id of selected) {
    const host = HOSTS[id]
    const source = sources.get(id)
    const done = new Map()
    const todo = []
    const lines = []
    const names = []
    const manifest = readManifest(host)
    const ctx = {
      dir, files, manifest, names, todo, done, id, collection,
      offerBytes: () => source.read(id + '/' + host.source, false, true),
      save(doc, description, firstLine) {
        if (files.save(doc, firstLine)) {
          done.set(doc.file, description)
          doc.text = files.entry(doc.file).next.toString('utf8')
          if (!doc.plain) doc.original = JSON.stringify(doc.value)
        }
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
        if (!['codex', 'claude-code'].includes(id)) ctx.state.offerHash = digest(lfBytes(bytes))
        return file
      },
    }
    const state = files.json(statePath(id), {})
    ctx.state = object(state.value, state.file)
    migrateBundle(ctx)
    const wrappers = new Map(Object.entries(ctx.state.bundles || {}).filter(([, record]) => record.wrapperEntry))
    const previousLists = new Map()
    const prepareWrappers = [...forms].some(form => manifests.has(id + '/' + form) ||
      (Object.hasOwn(host.names, form) && !opts['no-offer'] && (opts.offer || !Object.hasOwn(ctx.state.bundles || {}, form))))
    // Unwind outer wrappers first. Compose them in the same order after the offers.
    if (prepareWrappers) {
      for (const record of [...wrappers.values()].reverse()) undoEntry(ctx, record, previousLists)
    }
    for (const form of forms) {
      const name = Object.hasOwn(host.names, form) && host.names[form]
      const bundle = manifests.get(id + '/' + form)
      if (bundle) {
        const record = ctx.state.bundles?.[form] || {}
        if (name) await removeOffer(ctx, name)
        const installed = await installBundle(ctx, bundle, source, opts, record)
        if (!ctx.state.bundles) ctx.state.bundles = {}
        ctx.state.bundles[form] = record
        if (Object.hasOwn(bundle.entry, 'modules')) {
          record.wrapperEntry = bundle.entry
          wrappers.set(form, record)
        } else {
          wrappers.delete(form)
          delete record.wrapperEntry
          applyBundleEntry(ctx, bundle.entry, record, previousLists)
        }
        lines.push(`${host.title}: ${form} bundled, version ${bundle.version}, ${installed.folder}. People are ${installed.ask ? 'asked once before it starts' : 'not asked'}.`)
      } else if (!opts.offer && Object.hasOwn(ctx.state.bundles || {}, form)) {
        lines.push(`${host.title}: kept the installed ${form} bundle. The source has no manifest.`)
      } else if (!name) {
        lines.push(`${host.title} has no polyfill for ${form}. Skipping it.`)
      } else if (opts['no-offer']) {
        lines.push(`${host.title}: ${form} skipped (no bundle).`)
      } else {
        if (Object.hasOwn(ctx.state.bundles || {}, form)) {
          if (id === 'codex' && !codexOfferServers(ctx.state, codexConfig(ctx).servers).length) {
            lines.push(`Codex: kept the installed ${form} bundle. An install offer needs a local stdio server.`)
            continue
          }
          deactivateBundle(ctx, form)
        }
        wrappers.delete(form)
        names.push(name)
      }
    }
    const skipped = (names.length || ctx.refreshOffer) && await host.setup(ctx)
    if (prepareWrappers) {
      for (const record of wrappers.values()) applyBundleEntry(ctx, record.wrapperEntry, record, previousLists)
    }
    for (const name of names) lines.push(skipped ? `${host.title}: ${name} skipped. ${skipped}` :
      `${host.title}: ${name} offered. People are asked once whether to install it.`)
    if (id === 'claude-code' && (names.length || ctx.bundleChanged)) await configureClaudeHooks(ctx)
    ctx.save(state, 'records setup')
    for (const file of done.keys()) {
      const { before, next, renameFrom } = files.entry(file)
      if (!renameFrom && (before === next || (before && next && before.equals(next)))) done.delete(file)
    }
    for (const [file, detail] of done) lines.push(`  ${shown(file)}: ${detail}`)
    if (!done.size) lines.push('Nothing changed.')
    for (const step of todo) lines.push(`\nLeft for you: ${step}`)
    const checkDir = id === 'hermes' && ctx.bundleChanged ? path.join(dir, 'runtime') : dir
    if (host.check && (done.size || todo.length)) lines.push(`\nCheck it with: ${host.check} ${shown(checkDir)}`)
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
  } else if (host === 'antigravity' && state.separate) {
    from = "json(join(root, 'polyfills.json'))"
    to = "json(join(root, 'polyfills.antigravity.json'))"
  } else if (host === 'claude-code' && activeHooks(state).length) {
    // The bundle also handles session.start. Claude Code permits one
    // unfiltered handler. The offer already requires an interactive session.
    from = "on('session.start', async"
    to = "on('session.start', { isInteractive: true }, async"
  } else return bytes
  const text = bytes.toString('utf8')
  if (!text.includes(from)) throw Error(`The ${host} offer module cannot be combined with a bundle: missing ${from}.`)
  return Buffer.from(text.replace(from, to))
}

function checkSourceUrl(url) {
  if (url.protocol === 'https:') return
  if (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '[::1]' ||
      /^127\.\d+\.\d+\.\d+$/.test(url.hostname))) return
  throw Error('Use HTTPS for remote sources. HTTP is only supported on loopback.')
}

function sourceFor(from, id) {
  const beside = __filename !== '[stdin]' && fs.existsSync(path.join(__dirname, id))
  const where = from || (beside ? __dirname : ONLINE)
  const online = /^https?:\/\//i.test(where)
  const base = online ? new URL(where.replace(/\/+$/, '') + '/') : path.resolve(where)
  if (online) checkSourceUrl(base)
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
      let url = new URL(entry.split('/').map(encodeURIComponent).join('/'), root)
      try {
        const signal = AbortSignal.timeout(30000)
        for (let redirects = 0; ; redirects++) {
          const response = await fetch(url.href, { redirect: adapter ? 'error' : 'manual', signal })
          if (response.ok) return Buffer.from(await response.arrayBuffer())
          await response.body?.cancel()
          if (optional && response.status === 404) return
          const location = response.headers.get('location')
          if (adapter || !location || redirects >= 20 || ![301, 302, 303, 307, 308].includes(response.status)) {
            throw Error(`HTTP ${response.status}`)
          }
          url = new URL(location, url)
          checkSourceUrl(url)
        }
      } catch (error) { throw Error(`Could not download ${url} (${error.message}).`) }
    },
  }
}

const RECEIPT = '.add-polyfill-files.json'
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

function lfBytes(bytes) {
  if (!bytes.includes('\r\n') || bytes.includes(0)) return bytes
  const text = bytes.toString('utf8')
  return Buffer.from(text).equals(bytes) ? Buffer.from(text.replaceAll('\r\n', '\n')) : bytes
}

function sameText(a, b) {
  return a && b && (a.equals(b) || lfBytes(a).equals(lfBytes(b)))
}

function matchesHash(bytes, hash) {
  if (!bytes || !hash) return false
  if (digest(bytes) === hash) return true
  const lf = lfBytes(bytes)
  return lf !== bytes && digest(lf) === hash
}

const parseJson = text => JSON.parse(text.toString().replace(/^\uFEFF/, ''))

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
    const data = object(parseJson(bytes), where)
    if (data.extension !== extension || data.host !== host || typeof data.version !== 'string' ||
        !data.version.trim() || /[\x00-\x1f\x7f]/.test(data.version)) throw Error('Invalid extension, host or version.')
    const folder = bundlePath(data.folder, 'folder')
    const paths = new Set()
    const files = array(data.files, 'files').map(item => {
      const from = bundlePath(item?.from, 'files.from')
      const to = payloadPath(item?.to)
      if (paths.has(to.toLowerCase())) throw Error(`Duplicate destination: ${to}`)
      paths.add(to.toLowerCase())
      if (item.sha256 !== undefined && (typeof item.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(item.sha256))) {
        throw Error('Invalid sha256 for ' + from)
      }
      return { from: adapter + from, to, sha256: item.sha256?.toLowerCase() }
    })
    if (!files.length) throw Error('Expected at least one bundle file.')
    return { host, extension, folder, version: data.version, files, entry: object(data.entry, 'bundle entry') }
  } catch (error) { throw Error(`${where}: ${error.message}`) }
}

function readReceipt(ctx, folder, host, extension) {
  const root = withoutLinks(ctx.dir, bundlePath(folder, 'installed folder'))
  const doc = ctx.files.json(withoutLinks(root, RECEIPT), {})
  const old = object(doc.value, doc.file)
  if (doc.text !== undefined && (old.extension !== extension || old.host !== host ||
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
    if (matchesHash(bytes, hash)) removeFile(ctx, file, 'removed obsolete bundle file')
  }
}

function removeFile(ctx, file, detail) {
  const entry = ctx.files.entry(file)
  if (entry.next) {
    entry.next = undefined
    ctx.done.set(file, detail)
  }
}

async function installBundle(ctx, bundle, source, opts, record) {
  const { host, extension, version } = bundle
  let folder = record.folder ?? bundle.folder
  if (!record.folder) {
    const other = ctx.files.json(withoutLinks(ctx.dir, folder + '/' + RECEIPT), {}).value
    if (other.host && (other.host !== host || other.extension !== extension)) folder += '-' + host
  }
  const receipt = readReceipt(ctx, folder, host, extension)
  const owned = Object.create(null)
  const keep = new Set()
  const priorNames = new Map(Object.keys(receipt.owned).map(name => [name.toLowerCase(), name]))
  for (const { from, to, sha256 } of bundle.files) {
    const bytes = await source.read(from, true)
    if (sha256 && digest(bytes) !== sha256) throw Error('SHA256 mismatch for ' + from)
    const file = withoutLinks(receipt.root, to)
    const planned = ctx.files.entry(file)
    const current = planned.next
    const prior = priorNames.get(to.toLowerCase())
    let previousHash = Object.hasOwn(receipt.owned, to) && receipt.owned[to]
    if (current && prior && prior !== to) {
      const previous = withoutLinks(receipt.root, prior)
      if (fs.existsSync(previous) && fs.realpathSync.native(previous) === fs.realpathSync.native(file)) {
        planned.renameFrom = previous
        previousHash = receipt.owned[prior]
        keep.add(prior)
      }
    }
    if (current && !previousHash && !current.equals(bytes)) {
      throw Error(`Bundle destination is in use: ${shown(file)}. Move this file aside or restore ${shown(receipt.doc.file)}, then run setup again.`)
    }
    if (previousHash || !current || (record.folder && receipt.doc.text === undefined)) owned[to] = digest(lfBytes(bytes))
    if (ctx.files.copy(file, bytes, host + ' ' + extension, !sha256 && Boolean(previousHash)) || planned.renameFrom) {
      ctx.done.set(file, current && previousHash && !matchesHash(current, previousHash) ? 'replaced locally changed file' : 'copied')
    }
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
  record.folder = folder
  ctx.bundleChanged = true
  return { folder, ask: settings.ask === true }
}

function safeKey(key) {
  if (typeof key !== 'string' || !key || ['__proto__', 'constructor', 'prototype'].includes(key)) {
    throw Error('Invalid bundle entry key: ' + key)
  }
  return key
}

function shape(value, required, optional = []) {
  object(value, 'bundle entry')
  for (const key of Object.keys(value)) {
    if (![...required, ...optional].includes(key)) throw Error('Unknown bundle entry operation: ' + key)
  }
  for (const key of required) if (!Object.hasOwn(value, key)) throw Error('Missing bundle entry field: ' + key)
}

function destination(ctx, name) {
  name = bundlePath(name, 'entry')
  if (name.split('/').some(part => /^\.add-polyfill(?:[-.]|$)|^bundle\.json$/i.test(part))) {
    throw Error('Reserved bundle entry path: ' + name)
  }
  return withoutLinks(ctx.dir, name)
}

function registrationDoc(ctx, file) {
  return file === ctx.manifest.file ? ctx.manifest : ctx.files.json(file, {})
}

function jsonEdit(ctx, edits, file, keys, value, mode = 'merge', previousLists) {
  if (!Array.isArray(keys) || !keys.length) throw Error('Expected an entry path with object keys.')
  keys.forEach(safeKey)
  const doc = registrationDoc(ctx, destination(ctx, file))
  let node = object(doc.value, file)
  if (doc.text === undefined && !ctx.files.entry(doc.file).next) edits.push({ file, path: [], value: {} })
  for (const [i, key] of keys.slice(0, -1).entries()) {
    if (!Object.hasOwn(node, key)) {
      node[key] = {}
      edits.push({ file, path: keys.slice(0, i + 1), value: {} })
    }
    node = object(node[key], file + ' ' + key)
  }
  const key = keys.at(-1)
  if (mode === 'append') {
    if (!Object.hasOwn(node, key)) {
      node[key] = []
      edits.push({ file, path: keys, value: [] })
    }
    const list = array(node[key], file + ' ' + key)
    for (const item of Array.isArray(value) ? value : [value]) {
      if (list.some(old => isDeepStrictEqual(old, item))) continue
      if (item?.id && list.some(old => old?.id === item.id)) throw Error(`${file}: entry id ${item.id} is in use.`)
      const previous = previousLists?.get(JSON.stringify([file, ...keys]))
      const sameItem = (a, b) => isDeepStrictEqual(a, b) || (a?.id && a.id === b?.id)
      const index = previous?.findIndex(old => sameItem(old, item)) ?? -1
      const following = index < 0 ? [] : previous.slice(index + 1)
      const next = list.findIndex(other => following.some(old => sameItem(old, other)))
      list.splice(next < 0 ? list.length : next, 0, item)
      edits.push({ file, path: keys, append: item })
    }
  } else if (!isDeepStrictEqual(node[key], value)) {
    if (Object.hasOwn(node, key) && mode !== 'set') {
      throw Error(`${file}: ${keys.join('.')} is in use.\nLeft for you: Resolve the conflict before setup. The bundle requires ${JSON.stringify(value)} at this key.`)
    }
    edits.push({ file, path: keys, value: structuredClone(value), before: structuredClone(node[key]) })
    node[key] = value
  }
  ctx.save(doc, 'registered ' + keys.join('.'))
}

function writeEntry(ctx, edits, name, text) {
  const file = destination(ctx, name)
  const bytes = Buffer.from(text)
  const current = ctx.files.entry(file).next
  if (sameText(current, bytes)) return
  if (current) throw Error(`${name} is in use.\nLeft for you: Reserve this file for the following bundle entry, then run setup again:\n\n${text}`)
  const entry = ctx.files.document(file)
  entry.next = sameText(entry.before, bytes) ? entry.before : bytes
  ctx.done.set(file, 'wrote bundle entry')
  edits.push({ file: name, hash: digest(bytes) })
}

// Reverse only owned values. Other keys, list members and author edits survive.
function undoEntry(ctx, record, previousLists) {
  if (record.legacyServer) {
    const { doc, servers } = codexConfig(ctx)
    const current = servers[safeKey(record.legacyServer)]
    if (current && digest(Buffer.from(JSON.stringify(current))) !== record.serverHash) throw Error('Codex bundle server is in use.')
    delete servers[record.legacyServer]
    ctx.save(doc, 'removed previous server registration')
    delete record.legacyServer
    delete record.serverHash
  }
  for (const edit of [...array(record.edits, 'bundle entry record')].reverse()) {
    const file = destination(ctx, edit.file)
    if (edit.hash) {
      const current = ctx.files.entry(file).next
      if (matchesHash(current, edit.hash)) removeFile(ctx, file, 'removed previous bundle entry')
      continue
    }
    const doc = registrationDoc(ctx, file)
    if (!Array.isArray(edit.path)) throw Error('Invalid recorded entry path.')
    edit.path.forEach(safeKey)
    if (!edit.path.length) {
      if (!Object.keys(doc.value).length && file !== ctx.manifest.file) removeFile(ctx, file, 'removed empty bundle entry')
      continue
    }
    let node = doc.value
    for (const key of edit.path.slice(0, -1)) node = node?.[key]
    const key = edit.path.at(-1)
    if (!node || !Object.hasOwn(node, key)) continue
    if (Object.hasOwn(edit, 'append')) {
      const list = node[key]
      const i = Array.isArray(list) ? list.findIndex(item => isDeepStrictEqual(item, edit.append)) : -1
      if (i >= 0) {
        const key = JSON.stringify([edit.file, ...edit.path])
        if (previousLists && !previousLists.has(key)) previousLists.set(key, list.slice())
        list.splice(i, 1)
      }
    } else if (isDeepStrictEqual(node[key], edit.value)) {
      if (Object.hasOwn(edit, 'before') && edit.before !== undefined) node[key] = edit.before
      else delete node[key]
    }
    ctx.save(doc, 'removed previous bundle entry')
  }
  record.edits = []
}

function yamlOwner(text) {
  const match = /^name:[ \t]+("(?:[^"\\\r\n]|\\.)*"|'(?:[^'\r\n]|'')*'|[\w.-]+)[ \t]*(?:#.*)?\r?$/m.exec(text)
  if (!match) return
  const scalar = match[1]
  if (scalar.startsWith('"')) return JSON.parse(scalar)
  return scalar.startsWith("'") ? scalar.slice(1, -1).replaceAll("''", "'") : scalar
}

function applyBundleEntry(ctx, entry, record, previousLists) {
  undoEntry(ctx, record, previousLists)
  if (record.hook) {
    ctx.oldHooks = [...(ctx.oldHooks || []), destination(ctx, record.hook.file)]
    delete record.hook
  }
  delete record.manual
  delete record.serverKeys
  const edits = record.edits
  const folder = record.folder
  const portable = ctx.id === 'hermes' && ctx.files.json(withoutLinks(ctx.dir, 'mcp/plugin.json'), {}).value
  const owner = portable ? portable.name || yamlOwner(ctx.manifest.value) : ctx.manifest.value.name
  if (typeof owner !== 'string' || !owner || /[\x00-\x1f\x7f]/.test(owner)) throw Error('The bundle needs a plugin name.')
  const expand = (s, python = false) => {
    if (typeof s !== 'string') throw Error('Expected a string in the bundle entry.')
    return s.replace(/\{(owner|folder|ownerEnv)\}/g, (_, key) => {
      const value = key === 'folder' ? folder : key === 'owner' ? owner : owner.toUpperCase().replace(/[^A-Z0-9]/g, '_')
      return python ? JSON.stringify(value) : value
    })
  }
  function render(v) {
    if (typeof v === 'string') return expand(v)
    if (Array.isArray(v)) return v.map(render)
    if (!v || typeof v !== 'object') return v
    if (Object.hasOwn(v, '$shell')) {
      shape(v, ['$shell'])
      return strings(v.$shell, '$shell').map(word => "'" + expand(word).replaceAll("'", "'\\''") + "'").join(' ')
    }
    return Object.fromEntries(Object.entries(v).map(([k, val]) => [safeKey(expand(k)), render(val)]))
  }
  const merge = (name, additions, prefix = []) => {
    for (const [key, value] of Object.entries(object(additions, name))) {
      const keys = [...prefix, safeKey(key)]
      if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length) merge(name, value, keys)
      else jsonEdit(ctx, edits, name, keys, value)
    }
  }
  const lines = (items, python = false) => strings(items, 'entry lines').map(line => expand(line, python)).join('\n') + '\n'
  function setValues(name, items) {
    for (const op of array(items, 'jsonSet')) {
      shape(op, ['path', 'value'])
      jsonEdit(ctx, edits, name, render(op.path), render(op.value), 'set')
    }
  }
  function createLines(name, items) {
    const expected = strings(items, 'entry lines').map(line => {
      if (name.endsWith('.yaml') && /^name:\s*["']?\{owner\}["']?$/.test(line)) return 'name: ' + JSON.stringify(owner)
      return expand(line)
    }).join('\n') + '\n'
    const current = ctx.files.entry(destination(ctx, name)).next
    const content = current?.toString() ?? expected
    if (!current) writeEntry(ctx, edits, name, expected)
    else if (name.endsWith('.yaml') && yamlOwner(content) !== owner) throw Error(name + ' must name ' + owner)
    if (portable && name.endsWith('plugin.yaml')) {
      // Older generated offer manifests contain only the owner and the three lists.
      const offers = /^requires_plugins: \[([\w-]+(?:, [\w-]+)*)?\]\r?$/m.exec(content)
      if (ctx.state.offerHash && offers) {
        const wanted = hermesOfferLists(offers[1]?.split(', ') ?? [])
        const eol = content.includes('\r\n') ? '\r\n' : '\n'
        if (content === yamlLists('name: ' + JSON.stringify(owner) + eol, wanted)) {
          const doc = ctx.files.text(destination(ctx, name))
          doc.value = yamlLists(expected.replaceAll('\n', eol), wanted)
          ctx.save(doc, 'restored the bundle requirements')
        }
      }
      const fields = { version: portable.version || '1.0.0', description: portable.description || owner + ' plugin' }
      const missing = Object.entries(fields).filter(([key]) => !new RegExp('^' + key + ':', 'm').test(content))
      if (missing.length) ctx.todo.push('Supply your plugin version and description in ' + name + ', for example:\n\n' +
        missing.map(([key, value]) => key + ': ' + JSON.stringify(value)).join('\n'))
    }
  }
  function pythonRegister(name, items) {
    const body = lines(items, true).trimEnd().split('\n').map(line => '    ' + line).join('\n')
    const current = ctx.files.entry(destination(ctx, name)).next
    if (!current) writeEntry(ctx, edits, name, 'def register(ctx):\n' + body + '\n')
    else {
      record.manual = true
      const register = current.toString().replaceAll('\r\n', '\n').match(/^def register\(ctx\):\s*?\n((?:[ \t].*\n|\n)*)/m)
      if (!register?.[1].includes(body)) ctx.todo.push(`Inside register(ctx) in ${name}, before any return, include these lines:\n\n${body}`)
    }
  }
  function appendValues(ops) {
    for (const op of ops) {
      shape(op, ['file', 'path', 'append'])
      if (ctx.id === 'pi' && op.file === 'package.json' && isDeepStrictEqual(op.path, ['pi', 'extensions'])) {
        preservePiResources(ctx, edits, previousLists)
      }
      jsonEdit(ctx, edits, expand(op.file), render(op.path), render(op.append), 'append', previousLists)
    }
  }
  function mergeFile(name, values) {
    const data = render(object(values, name))
    if (ctx.id === 'copilot' && name === 'plugin.json') {
      const extensions = ctx.manifest.value.extensions
      if (extensions && data.extensions && extensions !== data.extensions) {
        destination(ctx, extensions.replace(/\/$/, ''))
        if (path.resolve(ctx.dir, extensions) !== path.resolve(ctx.dir, data.extensions)) {
          ctx.todo.push(`Move the existing extensions from ${extensions} into ${data.extensions}, then set "extensions": ${JSON.stringify(data.extensions)} in plugin.json.`)
        }
        delete data.extensions
      }
    }
    if (ctx.id === 'antigravity' && name === 'mcp_config.json') {
      for (const [server, declaration] of Object.entries(data.mcpServers || {})) {
        for (const tool of Object.keys(declaration.tools || {})) {
          if ((`mcp_${owner}_${server}_${tool}`).length > 64) throw Error('Bundled tool name exceeds 64 characters. Use a shorter plugin name.')
        }
      }
    }
    merge(name, data)
  }
  const operations = { jsonSet: setValues, createLines, pythonRegister }

  if (!Object.keys(entry).length) throw Error('Empty bundle entry.')
  if (['pi', 'opencode'].includes(ctx.id) && ctx.manifest.value.files !== undefined) {
    const published = strings(ctx.manifest.value.files, 'package files')
    if (!published.includes('./' + folder)) jsonEdit(ctx, edits, 'package.json', ['files'], folder, 'append', previousLists)
  }
  if (ctx.id === 'hermes' && !ctx.collection) {
    ctx.todo.push('Hermes loads this layout as a collection. Move the root plugin.yaml and your native Python package into runtime/, merging the generated fields and register(ctx) body. Put your portable MCP declarations in mcp/mcp.json. Keep the collection root free of plugin manifests.')
  }
  if (Object.hasOwn(entry, 'modules')) {
    shape(entry, ['package', 'argument', 'modules'])
    wrapModules(ctx, edits, render(entry))
  } else if (Object.hasOwn(entry, 'claudeHook')) {
    shape(entry, ['claudeHook'])
    if (ctx.id !== 'claude-code') throw Error('claudeHook requires Claude Code.')
    const hook = render(entry.claudeHook)
    shape(hook, ['file', 'export', 'as'])
    identifier(hook.export)
    identifier(hook.as)
    if (!ctx.files.entry(destination(ctx, hook.file)).next) throw Error('Missing bundle hook: ' + hook.file)
    record.hook = hook
  } else if (Object.hasOwn(entry, 'codexServers')) {
    shape(entry, ['codexServers'], ['reservedOwners'])
    if (ctx.id !== 'codex' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(owner) || strings(entry.reservedOwners, 'reserved owners').includes(owner)) {
      throw Error('The Codex bundle needs a distinct lowercase plugin name using letters, digits and single hyphens.')
    }
    const { doc } = codexServerFile(ctx)
    const servers = render(entry.codexServers)
    record.serverKeys = Object.keys(object(servers, 'codexServers'))
    const name = path.relative(ctx.dir, doc.file).split(path.sep).join('/')
    // Publish the inline map before editing the selected file.
    ctx.save(doc, 'names the owner servers')
    for (const [key, server] of Object.entries(servers)) jsonEdit(ctx, edits, name, ['mcpServers', key], server)
  } else {
    for (const [kind, ops] of Object.entries(entry)) {
      if (kind === 'json' && Array.isArray(ops)) {
        appendValues(ops)
      } else if (kind === 'json' || kind === 'lines') {
        for (const [template, value] of Object.entries(object(ops, kind))) {
          if (template.includes('{owner}') && !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(owner)) throw Error('Invalid owner in bundle entry filename.')
          const name = expand(template)
          destination(ctx, name)
          if (kind === 'lines') writeEntry(ctx, edits, name, lines(value))
          else mergeFile(name, value)
        }
      } else {
        const name = expand(kind)
        destination(ctx, name)
        const keys = Object.keys(object(ops, name))
        // The Antigravity manifest declares these three JSON objects directly.
        const fields = ctx.id === 'antigravity' && {
          'mcp_config.json': ['mcpServers'], 'hooks.json': ['{owner}-events'],
          'sidecars/events-wake/sidecar.json': ['command', 'args', 'restart_policy', 'display_name', 'description'],
        }[name]
        if (Array.isArray(fields) && keys.every(key => fields.includes(key))) mergeFile(name, ops)
        else {
          if (!keys.length) throw Error('Unknown bundle entry operation or file: ' + name)
          for (const key of keys) {
            if (!Object.hasOwn(operations, key)) throw Error(`Unknown bundle entry operation: ${key}. Use entry.json to merge JSON fields.`)
            operations[key](name, ops[key])
          }
        }
      }
    }
  }
}

function preservePiResources(ctx, edits, previousLists) {
  const resources = ['extensions', 'skills', 'prompts', 'themes']
  const implicit = resources.every(key => ctx.manifest.value.pi?.[key] === undefined)
  for (const key of resources) {
    const previous = previousLists.get(JSON.stringify(['package.json', 'pi', key]))
    if (!implicit && !previous?.includes('./' + key)) continue
    if (fs.statSync(path.join(ctx.dir, key), { throwIfNoEntry: false })?.isDirectory()) {
      jsonEdit(ctx, edits, 'package.json', ['pi', key], './' + key, 'append', previousLists)
    }
  }
}

function identifier(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z_$][\w$]*$/.test(value)) throw Error('Invalid module identifier: ' + value)
  return value
}

function wrapModules(ctx, edits, entry) {
  const name = entry.package
  const file = destination(ctx, name)
  const pkg = registrationDoc(ctx, file).value
  const declare = (keys, value) => jsonEdit(ctx, edits, name, keys, value, 'set')
  const previous = pkg.exports
  if (typeof previous === 'string' || (previous && !Object.keys(previous).some(key => key.startsWith('.')))) {
    declare(['exports'], { '.': previous })
  }
  for (const item of array(entry.modules, 'entry.modules')) {
    shape(item, ['file', 'module', 'factory', 'export'], ['fallback'])
    const target = destination(ctx, item.file)
    const factory = identifier(item.factory)
    const module = destination(ctx, item.module)
    const key = safeKey(item.export)
    const original = registrationDoc(ctx, file).value.exports?.[key] ?? (item.fallback && pkg[safeKey(item.fallback)])
    const spec = file => JSON.stringify(relative(path.dirname(target), file))
    if (original && typeof original !== 'string') {
      function candidates(branch) {
        if (typeof branch === 'string') return [branch]
        return branch && typeof branch === 'object' ? Object.values(branch).flatMap(candidates) : []
      }
      const paths = [...new Set(candidates(original))]
      if (!paths.length) throw Error(`No module path in ${name} export ${key}.`)
      for (const candidate of paths) {
        const ownerFile = destination(ctx, candidate)
        const from = JSON.stringify(relative(path.dirname(ownerFile), module))
        ctx.todo.push(`If OpenCode loads ${candidate} for export ${key}, name its previous default export original and use these lines:\n\n    import { ${factory} as wrap } from ${from}\n    export default wrap(original, ${JSON.stringify(entry.argument)})`)
      }
      continue
    }
    if (item.fallback && !original) {
      ctx.todo.push(`Set ${name} export ${key} or its ${item.fallback} field to the path of your original server module, then run setup again.`)
      continue
    }
    const prior = original && destination(ctx, original)
    if (prior === target) throw Error(`Bundle wrapper would import itself: ${item.file}. Restore .add-polyfill-opencode.json or restore the original ${name} exports[${JSON.stringify(key)}] before running setup again.`)
    if (target === module) throw Error('Bundle wrapper would import itself: ' + item.file)
    const body = (prior ? 'import original from ' + spec(prior) + '\n' : '') +
      `import { ${factory} } from ${spec(module)}\nexport default ${factory}(${prior ? 'original' : 'undefined'}, ${JSON.stringify(entry.argument)})\n`
    writeEntry(ctx, edits, item.file, body)
    declare(['exports', key], './' + item.file)
  }
}

function migrateBundle(ctx) {
  const { state, dir, files, id } = ctx
  if (!state.folder) return
  const folder = bundlePath(state.folder, 'installed folder')
  const receipt = files.json(withoutLinks(dir, folder + '/' + RECEIPT)).value
  if (receipt.host !== id || !/^[a-z0-9][a-z0-9-]*$/.test(receipt.extension)) throw Error('Invalid installed bundle record.')
  const record = { folder }
  if (id === 'claude-code') record.hook = { file: folder + '/hooks/bundled.ts', export: 'register', as: receipt.extension }
  if (id === 'codex') {
    record.legacyServer = ctx.manifest.value.name + '-' + receipt.extension
    record.serverHash = state.serverHash
    delete state.serverHash
  }
  state.bundles = { [receipt.extension]: record }
  delete state.folder
}

function deactivateBundle(ctx, extension) {
  const record = ctx.state.bundles[extension]
  const receipt = readReceipt(ctx, record.folder, ctx.id, extension)
  const manualHook = record.hook && claudeHookFiles(ctx).own
  if (record.hook) ctx.oldHooks = [...(ctx.oldHooks || []), withoutLinks(ctx.dir, bundlePath(record.hook.file, 'hook'))]
  undoEntry(ctx, record)
  if (manualHook || record.manual) {
    ctx.todo.push(`Remove the manual registration for ${extension} from your module. Its copy remains at ${record.folder}.`)
  } else {
    removeObsolete(ctx, receipt, new Set())
    removeFile(ctx, receipt.doc.file, 'removed bundle record')
  }
  delete ctx.state.bundles[extension]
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
      try { value = parseJson(text) } catch (error) { throw Error(`${shown(file)} is not valid JSON (${error.message}).`) }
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
    text ??= this.entry(file).before?.toString('utf8')
    const indent = text?.match(/^[ \t]+(?=\S)/m)?.[0] || (text?.trim().includes('\n') ? '  ' : '')
    const eol = text?.includes('\r\n') ? '\r\n' : '\n'
    const last = text === undefined ? '\n' : text.match(/(?:\r?\n)+$/)?.[0] || ''
    const body = text === undefined && firstLine ? firstLine : JSON.stringify(value, null, indent).replaceAll('\n', eol)
    this.entry(file).next = Buffer.from((text?.startsWith('\uFEFF') ? '\uFEFF' : '') + body + last)
    return true
  }

  // Several hosts call their root module offer-polyfill.mjs.
  // An existing copy can be refreshed when its identifying header matches.
  fits(file, bytes, owner) {
    const entry = this.entry(file)
    if (entry.owner) return entry.owner === owner
    if (entry.document) return false
    if (!entry.next || sameText(entry.next, bytes)) return true
    const header = bytes.toString('utf8').split(/\r?\n/, 1)[0]
    return header.includes(owner + ' plugin') && entry.next.toString('utf8').match(/^([^\r\n]*)\r?\n/)?.[1] === header
  }

  copy(file, bytes, owner, allowTextEol = true) {
    const entry = this.entry(file)
    if (entry.document || (entry.owner && entry.owner !== owner)) {
      throw Error(`${owner} and ${entry.owner || 'a manifest'} require different files at ${shown(file)}. Use separate plugin folders. Nothing was changed.`)
    }
    entry.owner = owner
    if (allowTextEol ? sameText(entry.next, bytes) : entry.next?.equals(bytes)) return false
    entry.next = bytes
    return true
  }

  commit() {
    const changes = [...this.entries.values()].filter(({ next, before, renameFrom }) => renameFrom || (next ? !before?.equals(next) : before))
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
      for (const { file, before, next, mode, renameFrom } of changes) {
        makeDir(path.dirname(file))
        const temp = path.join(path.dirname(file), '.add-polyfill-' + randomUUID())
        const item = { file, original: renameFrom ?? file, temp, backup: temp + '.original', before, next }
        staged.push(item)
        if (next) {
          fs.writeFileSync(temp, next, { flag: 'wx', mode })
          if (mode !== undefined) fs.chmodSync(temp, mode)
        }
      }
      for (const item of staged) {
        if (item.before) {
          fs.renameSync(item.original, item.backup)
          item.saved = true
        }
        if (item.next) {
          fs.renameSync(item.temp, item.file)
          item.installed = true
        }
      }
    } catch (error) {
      for (const item of staged.reverse()) {
        if (item.saved) {
          if (item.installed && item.original !== item.file) fs.unlinkSync(item.file)
          fs.renameSync(item.backup, item.original)
        } else if (item.installed) fs.unlinkSync(item.file)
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
  if (current && !matchesHash(current, state.offerHash)) {
    const original = await ctx.offerBytes()
    if (!original || !sameText(current, original)) {
      if (state.alternateOffer || files.entry(pluginPath(dir, 'hooks/offer-polyfill.install.ts')).next) {
        throw Error('Both Claude Code offer paths are in use.')
      }
      state.alternateOffer = true
    }
  }
  const file = await ctx.copy(claudeOfferPath(state))
  const { before, next } = files.entry(file)
  if (!before?.equals(next) || state.offerHash) state.offerHash = digest(lfBytes(next))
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

async function removeOffer(ctx, name) {
  const { id, dir, files, manifest, state } = ctx
  if (id === 'claude-code') return removeClaudeOffer(ctx, name)
  if (id === 'codex') return removeCodexOffer(ctx, name)
  const modulePath = id === 'hermes' ? path.join(path.dirname(manifest.file), '_offer_polyfill.py')
    : id === 'copilot' ? path.join(manifest.value.extensions || 'extensions', 'offer-polyfill/extension.mjs') : HOSTS[id].source
  let module = pluginPath(dir, modulePath)
  if (id === 'opencode' && !files.entry(module).next?.toString().split('\n', 1)[0].includes('OpenCode plugin')) {
    const alternate = pluginPath(dir, 'offer-polyfill.opencode.mjs')
    if (files.entry(alternate).next) module = alternate
  }
  const bytes = files.entry(module).next
  if (!bytes) return
  if (!matchesHash(bytes, state.offerHash)) {
    const source = await ctx.offerBytes()
    if (!source || !sameText(bytes, source)) return
  }
  const detail = 'removed the install offer for ' + name
  if (id === 'hermes') {
    const updated = yamlLists(manifest.value, { requires_plugins: [] }, { requires_plugins: [name] })
    if (updated === undefined) {
      ctx.todo.push(`Remove ${name} from requires_plugins in ${path.relative(dir, manifest.file)}.`)
    } else if (updated !== manifest.value) {
      manifest.value = updated
      ctx.save(manifest, detail)
    }
    return
  }
  if (id === 'pi' || id === 'opencode') {
    const pkg = manifest.value
    const list = strings(pkg.agentPolyfill, 'agentPolyfill')
    if (!list.includes(name)) return
    pkg.agentPolyfill = list.filter(value => value !== name)
    if (!pkg.agentPolyfill.length) {
      delete pkg.agentPolyfill
      const entry = relative(dir, module)
      if (id === 'pi' && Array.isArray(pkg.pi?.extensions)) {
        pkg.pi.extensions = pkg.pi.extensions.filter(value => value !== entry && value !== path.basename(module))
      }
      if (id === 'opencode' && pkg.exports?.['./tui'] === entry) delete pkg.exports['./tui']
      // A publisher's TUI can still import the offer helper.
      if (id === 'pi' || !pkg.exports?.['./tui']) {
        removeFile(ctx, module, 'removed the unused offer module')
        if (Array.isArray(pkg.files)) pkg.files = pkg.files.filter(value => value !== path.basename(module) && value !== entry)
      }
    }
    ctx.save(manifest, detail)
    return
  }
  const filename = id === 'antigravity' && state.separate ? 'polyfills.antigravity.json' : 'polyfills.json'
  const list = files.json(pluginPath(dir, path.join(path.dirname(module), filename)), [])
  const previous = strings(list.value, list.file)
  if (!previous.includes(name)) return
  list.value = previous.filter(item => item !== name)
  const codexSharesList = id === 'antigravity' && !state.separate && usesCodexOfferList(ctx)
  if (codexSharesList && list.value.length) {
    state.separate = true
    listFile(pluginPath(dir, 'polyfills.antigravity.json'), list.value, ctx)
    await ctx.copy()
  } else if (!codexSharesList) ctx.save(list, detail)
  if (list.value.length) return
  if (id === 'muse') {
    const caps = manifest.value.capabilities
    if (Array.isArray(caps?.hooks)) {
      caps.hooks = caps.hooks.filter(h => !isDeepStrictEqual(h, museOfferHook()))
      ctx.save(manifest, detail)
    }
  }
  if (id === 'antigravity') {
    const { group, deps } = antigravityOffer(manifest.value.name)
    const hooks = files.json(pluginPath(dir, 'hooks.json'), {})
    const config = files.json(pluginPath(dir, 'mcp_config.json'), {})
    if (isDeepStrictEqual(hooks.value['polyfill-offer'], group)) delete hooks.value['polyfill-offer']
    if (isDeepStrictEqual(config.value.mcpServers?.deps, deps)) delete config.value.mcpServers.deps
    ctx.save(hooks, detail)
    ctx.save(config, detail)
  }
  removeFile(ctx, module, 'removed the unused offer module')
  if (!codexSharesList) removeFile(ctx, list.file, detail)
}

async function removeClaudeOffer(ctx, name) {
  const { manifest, files, dir, state } = ctx
  const deps = array(manifest.value.optionalDependencies, 'optionalDependencies')
  const left = deps.filter(item => item !== name + '@' + MARKETPLACE && !(item?.name === name && claudeDependency(item)))
  if (left.length === deps.length) return
  const module = files.entry(pluginPath(dir, claudeOfferPath(state))).next
  if (!state.offerHash) {
    const source = module && await ctx.offerBytes()
    if (!source || !sameText(module, source)) return
    state.offerHash = digest(lfBytes(module))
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
  const bundled = activeHooks(state).map(hook => withoutLinks(dir, bundlePath(hook.file, 'hook')))
  const declaration = manifest.value.hooks
  const inline = declaration !== undefined && typeof declaration !== 'string'
  const file = pluginPath(dir, inline ? 'hooks/hooks.json' : declaration || 'hooks/hooks.json')
  const doc = inline ? undefined : files.json(file, {})
  const modules = strings(doc ? object(doc.value, file).modules : undefined, 'modules')
  const entries = modules.map(entry => pluginPath(dir, path.resolve(path.dirname(file), entry)))
  const known = [...bundled, ...(ctx.oldHooks || [])]
  const bytes = files.entry(offer).next
  if (files.entry(offer).owner || matchesHash(bytes, state.offerHash)) known.push(offer)
  if (state.combinedHash && matchesHash(files.entry(combined).next, state.combinedHash)) known.push(combined)
  return { offer, combined, bundled, file, inline, doc, modules, own: entries.find(entry => !known.includes(entry)) }
}

function activeHooks(state) {
  return Object.values(state.bundles || {}).map(record => record.hook).filter(Boolean)
}

async function configureClaudeHooks(ctx) {
  const { files, state, todo } = ctx
  if (files.entry(pluginPath(ctx.dir, HOSTS.codex.manifest)).next) {
    const current = claudeHookFiles(ctx)
    const shared = pluginPath(ctx.dir, 'hooks/hooks.json')
    if (!current.inline && current.file === shared) {
      const name = './hooks/claude-polyfills.json'
      const privateDoc = files.json(pluginPath(ctx.dir, name), {})
      if (privateDoc.text !== undefined) throw Error(`${name} is in use. Set hooks in the Claude Code manifest to a separate hook file.`)
      if (current.modules.length) {
        privateDoc.value.modules = current.modules
        delete current.doc.value.modules
        ctx.save(privateDoc, 'names the Claude Code modules')
        ctx.save(current.doc, 'moved the Claude Code modules')
      }
      ctx.manifest.value.hooks = name
      ctx.save(ctx.manifest, 'names the Claude Code hook file')
    }
  }
  const { offer, combined, bundled, file, inline, doc, modules, own } = claudeHookFiles(ctx)
  const hooks = []
  if (array(ctx.manifest.value.optionalDependencies, 'optionalDependencies').some(claudeDependency) &&
      (ctx.names.length || state.offerHash || files.entry(offer).next?.toString('utf8').startsWith('// offer-polyfill.ts:'))) {
    if (bundled.length && !ctx.names.length) {
      await copyClaudeOffer(ctx)
    }
    hooks.push({ entry: offer, imported: 'offerPolyfills', call: 'offerPolyfills' })
  }
  for (const [i, hook] of activeHooks(state).entries()) {
    hooks.push({ entry: bundled[i], imported: hook.export + ' as ' + hook.as, call: hook.as })
  }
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
      if (before && !matchesHash(before, state.combinedHash)) throw Error(`${shown(combined)} is in use.`)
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
    if (!hooks.length && modules.length && ctx.oldHooks?.length) {
      delete doc.value.modules
      ctx.save(doc, 'removed the previous hooks module')
    }
    for (const [key, entry, needed] of [['offerHash', offer, hooks.some(h => h.entry === offer)], ['combinedHash', combined, hooks.length > 1]]) {
      if (needed || !state[key]) continue
      const bytes = files.entry(entry).next
      if (bytes && matchesHash(bytes, state[key])) removeFile(ctx, entry, 'removed the unused hooks module')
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

function codexServerFile(ctx, { doc, servers } = codexConfig(ctx)) {
  const claudeFile = pluginPath(ctx.dir, HOSTS['claude-code'].manifest)
  const dual = Boolean(ctx.files.entry(claudeFile).next)
  const shared = pluginPath(ctx.dir, '.mcp.json')
  const claudeSources = dual ? [ctx.files.json(claudeFile).value.mcpServers].flat() : []
  const usedByClaude = dual && (doc.file === shared || claudeSources.some(s => typeof s === 'string' && pluginPath(ctx.dir, s) === doc.file))
  if (doc === ctx.manifest || usedByClaude) {
    const inline = doc === ctx.manifest && doc.value.mcpServers
    const destination = dual || ctx.files.entry(shared).next ? './.codex-plugin/mcp-servers.json' : './.mcp.json'
    if (claudeSources.some(s => typeof s === 'string' && pluginPath(ctx.dir, s) === pluginPath(ctx.dir, destination))) {
      throw Error('Use a separate mcpServers file for Codex and Claude Code before bundling.')
    }
    const external = ctx.files.json(pluginPath(ctx.dir, destination), {})
    if (external.text !== undefined) throw Error(`${destination} is in use. Set mcpServers to a separate file before bundling.`)
    external.value = inline ? (inline.mcpServers ? inline : { mcpServers: servers }) : doc.value
    if (usedByClaude && ctx.state.wrapper) {
      doc.value = structuredClone(doc.value)
      for (const server of Object.values(doc.value.mcpServers)) {
        if (path.basename(codexWrapper(ctx.dir, server) || '') === ctx.state.module) unwrapCodexServer(server, ctx.state)
      }
      ctx.save(doc, 'restored the shared server command')
    }
    ctx.manifest.value.mcpServers = destination
    ctx.save(ctx.manifest, 'reads Codex servers from ' + destination)
    doc = external
  }
  return { doc, servers }
}

function codexWrapper(dir, server) {
  if (!server || typeof server.command !== 'string' || path.basename(server.command).replace(/\.exe$/i, '') !== 'node' ||
      !Array.isArray(server.args) || typeof server.args[0] !== 'string' || server.args[1] !== '--') return
  const module = path.resolve(dir, server.cwd ?? '.', server.args[0])
  return ['offer-polyfill.mjs', 'offer-polyfill.codex.mjs'].map(name => pluginPath(dir, name)).find(file => file === module)
}

function unwrapCodexServer(server, state) {
  const [, , command, ...args] = server.args
  server.command = command
  if (args.length || state.wrapper?.hadArgs) server.args = args
  else delete server.args
  const env = strings(server.env_vars, 'env_vars').filter(item => !(state.wrapper?.addedEnv || []).includes(item))
  if (env.length || state.wrapper?.hadEnv) server.env_vars = env
  else delete server.env_vars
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
      if (source && sameText(bytes, source)) {
        state.module = module
        state.offerHash = digest(lfBytes(bytes))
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
    if (source && sameText(bytes, source)) {
      state.module = path.basename(module)
      state.offerHash = digest(lfBytes(bytes))
    }
  }
  for (const [key, server] of Object.entries(servers)) {
    if (!codexWrapper(dir, server)) continue
    unwrapCodexServer(server, state)
    ctx.save(doc, 'removed the install offer wrapper from ' + key)
  }
  if (state.module && ['offer-polyfill.mjs', 'offer-polyfill.codex.mjs'].includes(state.module)) {
    const file = pluginPath(dir, state.module)
    const bytes = files.entry(file).next
    if (bytes && matchesHash(bytes, state.offerHash)) removeFile(ctx, file, 'removed the unused offer module')
  }
  delete state.wrapper
  delete state.offerHash
  delete state.module
}

function codexOfferServers(state, servers) {
  return Object.entries(servers).filter(([key, server]) =>
    !Object.values(state.bundles || {}).some(record => record.serverKeys?.includes(key)) &&
    typeof server?.command === 'string' && server.command && !server.url && (!server.type || server.type === 'stdio'))
}

async function codex(ctx) {
  const { dir, manifest, names, copy, save, todo, files, state } = ctx
  let { doc, servers } = codexConfig(ctx)
  const local = codexOfferServers(state, servers)
  if (!local.length) return 'This Codex plugin needs a local stdio server to offer a polyfill. Nothing changed for Codex.'
  if (doc !== manifest && files.entry(pluginPath(dir, HOSTS['claude-code'].manifest)).next) {
    doc = codexServerFile(ctx, { doc, servers }).doc
    save(doc, 'names the owner servers')
  }

  function cwd(server) {
    if (server.cwd !== undefined && typeof server.cwd !== 'string') throw Error('The server cwd must be a folder name.')
    return path.resolve(dir, server.cwd ?? '.')
  }
  const module = 'offer-polyfill.mjs'
  const alternate = 'offer-polyfill.codex.mjs'
  if (Object.keys(state.bundles || {}).length) state.separate = true
  const wrapped = local.find(([, server]) => codexWrapper(dir, server))
  const moduleFile = wrapped ? await copy(codexWrapper(dir, wrapped[1])) : await copy(module, alternate)
  if (!files.entry(moduleFile).before || state.module === path.basename(moduleFile)) {
    state.module = path.basename(moduleFile)
    state.offerHash = digest(lfBytes(files.entry(moduleFile).next))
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

function museOfferHook() {
  return { id: 'offer-polyfill', event: 'SessionStart',
    command: ['node', '--disable-warning=ExperimentalWarning', 'hooks/offer-polyfill.mjs'], timeoutMs: 6000 }
}

async function muse(ctx) {
  const { dir, manifest, names, copy, save, todo } = ctx
  const pkg = manifest.value
  const capabilities = object(pkg.capabilities === undefined ? {} : pkg.capabilities, 'capabilities')
  const hooks = array(capabilities.hooks, 'capabilities.hooks')
  const hook = museOfferHook()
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

function usesCodexOfferList(ctx) {
  const state = ctx.files.json(withoutLinks(ctx.dir, '.codex-plugin/.add-polyfill.json'), {}).value
  if (state.separate) return false
  if (state.module) return true
  const file = pluginPath(ctx.dir, HOSTS.codex.manifest)
  if (!ctx.files.entry(file).next) return false
  const { servers } = codexConfig({ ...ctx, manifest: ctx.files.json(file) })
  return Object.values(servers).some(server => codexWrapper(ctx.dir, server))
}

function antigravityOffer(name) {
  const matcher = 'mcp_' + name + '_deps_offer'
  const command = mode => ({ type: 'command', command: 'node ./offer-polyfill.mjs ' + mode, timeout: 15 })
  const group = { SessionStart: [command('start')], PreToolUse: [{ matcher, hooks: [command('gate')] }] }
  const deps = { command: 'node', args: ['${PLUGIN_ROOT}/offer-polyfill.mjs', 'server'], timeoutSeconds: 600, tools: { offer: { eager: true } } }
  return { group, deps }
}

async function antigravity(ctx) {
  const { dir, files, manifest, names, copy, save, todo } = ctx
  const name = manifest.value.name
  if (typeof name !== 'string' || !name.trim()) throw Error('Antigravity needs a name in plugin.json.')
  const matcher = 'mcp_' + name + '_deps_offer'
  if (matcher.length > 64) return 'The tool name ' + matcher + ' exceeds 64 characters. Use a shorter plugin name. Nothing changed for Antigravity.'
  const { group, deps } = antigravityOffer(name)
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
  listFile(pluginPath(dir, ctx.state.separate ? 'polyfills.antigravity.json' : 'polyfills.json'), names, ctx)
}

/** Edit only top-level lists of plugin, tool and hook names. */
function yamlLists(text, wanted, remove = {}) {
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
      const name = nameOf(item[2])
      if (remove[key]?.includes(name)) lines[i] = ''
      items.push(name)
      last = i
    }
    if (indent !== undefined) {
      if (value && !value.startsWith('#')) return
      if (items.includes(undefined)) return
      if (items.length && items.every(name => remove[key]?.includes(name))) {
        lines[index] = lines[index].replace(/:(?=\s|$)/, ': []')
      }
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
      if (remove[key]?.some(name => items.includes(name))) {
        const kept = body.split(',').filter(part => !remove[key].includes(nameOf(part.trim())))
        const pos = lines[index].indexOf('[') + 1
        lines[index] = lines[index].slice(0, pos) + kept.join(',').trimStart() + lines[index].slice(pos + body.length)
      }
      const missing = wanted[key].filter(name => !items.includes(name))
      if (missing.length) {
        const pos = lines[index].indexOf('[') + 1 + body.length
        const separator = body.endsWith(',') ? ' ' : body ? ', ' : ''
        lines[index] = lines[index].slice(0, pos) + separator + missing.join(', ') + lines[index].slice(pos)
      }
    }
  }
  const missing = Object.entries(wanted).filter(([key]) => !remove[key]).filter(([key]) => !seen.has(key)).map(([key, names]) => key + ': [' + names.join(', ') + ']')
  if (missing.length) {
    const before = lines.slice(0, end).join('')
    const after = lines.slice(end).join('')
    return before + (before && !before.endsWith('\n') ? eol : '') + missing.join(eol) + (after || before.endsWith('\n') ? eol : '') + after
  }
  return lines.join('')
}

function hermesOfferLists(names) {
  return { requires_plugins: names, provides_tools: ['offer_polyfill'], provides_hooks: ['pre_llm_call', 'pre_tool_call'] }
}

async function hermes({ dir, files, manifest, names, copy, save, todo, state }) {
  const native = path.dirname(manifest.file)
  manifest = files.entry(manifest.file).next ? files.text(manifest.file) : { ...manifest, text: '', value: '' }
  const init = pluginPath(dir, path.join(native, '__init__.py'))
  const python = files.entry(init).next ? files.text(init).text : undefined
  if (python === undefined && native === dir) throw Error('There is no __init__.py.')
  if (!manifest.value && native !== dir) {
    const owner = files.json(withoutLinks(dir, 'mcp/plugin.json')).value.name
    manifest.value = 'name: ' + JSON.stringify(owner) + '\n'
  }
  const wanted = hermesOfferLists(names)
  const updated = yamlLists(manifest.value, wanted)
  if (updated === undefined) {
    const lines = Object.entries(wanted).map(([key, names]) => '    ' + key + ': [' + names.join(', ') + ']')
    todo.push('In plugin.yaml, add these names to the existing lists:\n\n' + lines.join('\n'))
  } else {
    manifest.value = updated
    save(manifest, 'names the requested plugins, tool and hooks')
    // The offer now shares this file. Removing a bundle must preserve its lists.
    const name = path.relative(dir, manifest.file).split(path.sep).join('/')
    for (const record of Object.values(state.bundles || {})) {
      record.edits = record.edits.filter(edit => edit.file !== name || !edit.hash || matchesHash(files.entry(manifest.file).next, edit.hash))
    }
  }
  await copy(path.join(native, '_offer_polyfill.py'))
  if (python === undefined) {
    const doc = { file: init, plain: true, value: 'def register(ctx):\n    from ._offer_polyfill import offer_polyfills\n    offer_polyfills(ctx)\n' }
    save(doc, 'registers the install offer')
    return
  }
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
