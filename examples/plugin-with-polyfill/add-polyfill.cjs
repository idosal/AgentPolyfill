#!/usr/bin/env node
// Set a plugin up to offer the polyfills it uses. Needs Node.js 18 or later.
//
//   curl -fsSL https://raw.githubusercontent.com/idosal/AgentPolyfill/main/examples/plugin-with-polyfill/add-polyfill.cjs | node - events
//   node examples/plugin-with-polyfill/add-polyfill.cjs --plugin ../my-plugin events
//
// Guide: https://agentpolyfill.com/guide/plugin-authors
// Apache-2.0, https://github.com/idosal/AgentPolyfill

'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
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

Name an extension (events, apps, skills, server-cards, tasks, ard) or its plugin name.

  Host        Polyfills
${Object.entries(HOSTS).map(([id, host]) => '  ' + id.padEnd(12) + Object.values(host.names).join(', ')).join('\n')}

  --plugin <folder>   the plugin folder (default: the current folder)
  --host <hosts>      set up only these hosts (default: detected plugins)
                      name antigravity, copilot and opencode explicitly
  --from <where>      a folder or URL holding the per-host example folders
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
    } else {
      if (!/^[a-z0-9][a-z0-9-]*$/.test(arg)) throw Error(`"${arg}" is not a plugin name. Try: node add-polyfill.cjs mcp-events`)
      opts.names.push(arg)
    }
  }
  if (!opts.names.length) throw Error(`Name a polyfill, for example: node add-polyfill.cjs mcp-events\n\n${USAGE}`)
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
    const names = []
    for (const form of forms) {
      if (host.names[form]) names.push(host.names[form])
      else console.log(`${host.title} has no polyfill for ${form}. Skipping it.`)
    }
    if (!names.length) continue
    const manifest = readManifest(host)
    const done = new Map()
    const todo = []
    const report = {
      dir, files, manifest, names, todo,
      save(doc, description, firstLine) {
        if (files.save(doc, firstLine)) done.set(doc.file, description)
      },
      async copy(destination = host.source, alternate) {
        const bytes = await moduleFrom(opts.from, id, host.source)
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
    const skipped = await host.setup(report)
    if (skipped) reports.push(`${host.title}: ${skipped}`)
    else {
      const plugin = manifest.name || manifest.value.name || path.basename(dir)
      const list = names.length < 2 ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names.at(-1)
      const title = `${host.title}: ${plugin}`
      const lines = []
      if (todo.length) lines.push(`${title} setup for ${list}. ${done.size ? 'Changed files:' : 'Nothing changed.'}`)
      else lines.push(done.size ? `${title} now brings ${list} with it:` : `${title} already brings ${list} with it. Nothing changed.`)
      for (const [file, detail] of done) lines.push(`  ${shown(file)}: ${detail}`)
      for (const step of todo) lines.push(`\nLeft for you: ${step}`)
      if (host.check) lines.push(`\nCheck it with: ${host.check} ${shown(dir)}`)
      reports.push(lines.join('\n'))
    }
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

async function moduleFrom(from, id, source) {
  const beside = __filename !== '[stdin]' && fs.existsSync(path.join(__dirname, id))
  const where = from || (beside ? __dirname : ONLINE)
  if (!/^https?:\/\//i.test(where)) return fs.readFileSync(path.resolve(where, id, source))
  const url = where.replace(/\/+$/, '') + '/' + id + '/' + source
  const response = await fetch(url).catch(error => { throw Error(`Could not download ${url} (${error.message}).`) })
  if (!response.ok) throw Error(`Could not download ${url} (HTTP ${response.status}).`)
  return Buffer.from(await response.arrayBuffer())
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
    const changes = [...this.entries.values()].filter(({ next, before }) => next && !before?.equals(next))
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
        const item = { file, temp, backup: temp + '.original', before }
        staged.push(item)
        fs.writeFileSync(temp, next, { flag: 'wx', mode })
        if (mode !== undefined) fs.chmodSync(temp, mode)
      }
      for (const item of staged) {
        if (item.before) {
          fs.renameSync(item.file, item.backup)
          item.saved = true
        }
        fs.renameSync(item.temp, item.file)
        item.installed = true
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

async function claude({ dir, files, manifest, names, copy, save, todo }) {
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
  await copy()

  const moduleFile = pluginPath(dir, 'hooks/offer-polyfill.ts')
  if (pkg.hooks !== undefined && typeof pkg.hooks !== 'string') {
    todo.push('Your plugin.json holds its hooks inline. Move them to hooks/hooks.json and add: "modules": ["./offer-polyfill.ts"]')
  } else {
    const file = pluginPath(dir, pkg.hooks || 'hooks/hooks.json')
    const hooks = files.json(file, {})
    object(hooks.value, file)
    const modules = strings(hooks.value.modules, 'modules')
    const own = modules.map(entry => pluginPath(dir, path.resolve(path.dirname(file), entry))).find(entry => entry !== moduleFile)
    if (own) {
      const text = files.entry(own).next?.toString('utf8') || ''
      if (!/\bofferPolyfills\s*\(/.test(text)) {
        todo.push(`Your plugin already has a hooks module (${shown(own)}). Add these two lines to it:\n\n    import { offerPolyfills } from '${relative(path.dirname(own), moduleFile).replace(/\.ts$/, '')}'\n    offerPolyfills(on)   // inside register(on)`)
      }
    } else if (!modules.length) {
      hooks.value.modules = [relative(path.dirname(file), moduleFile)]
      save(hooks, 'names the module', `{ "modules": ${JSON.stringify(hooks.value.modules)} }`)
    }
  }

  const market = marketplaceFor(dir, files)
  if (market && Array.isArray(market.value?.plugins) && market.value.plugins.some(p => p?.name === pkg.name)) {
    const allowed = market.value.allowCrossMarketplaceDependenciesOn
    market.value.allowCrossMarketplaceDependenciesOn = extend(strings(allowed, 'allowCrossMarketplaceDependenciesOn'), [MARKETPLACE])
    save(market, 'allows dependencies on ' + MARKETPLACE)
  } else {
    const why = market ? `${shown(market.file)} does not list ${pkg.name}.` : 'No marketplace file lists this plugin here.'
    todo.push(`${why} In the marketplace.json that does, add:\n\n    "allowCrossMarketplaceDependenciesOn": ["${MARKETPLACE}"]`)
  }
}

function listFile(file, names, { files, save }) {
  const doc = files.json(file, [])
  extend(strings(doc.value, shown(file)), names)
  save(doc, 'names ' + names.join(', '))
}

async function codex(ctx) {
  const { dir, files, manifest, names, copy, save, todo } = ctx
  const declaration = manifest.value.mcpServers
  let doc = manifest
  let servers
  if (declaration === undefined || typeof declaration === 'string') {
    doc = files.json(pluginPath(dir, declaration ?? '.mcp.json'), declaration === undefined ? {} : undefined)
    servers = object(doc.value, doc.file).mcpServers
  } else {
    const inline = object(declaration, 'mcpServers')
    servers = inline.mcpServers ?? inline
  }
  const local = Object.entries(object(servers === undefined ? {} : servers, 'mcpServers')).filter(([, server]) =>
    typeof server?.command === 'string' && server.command && !server.url && (!server.type || server.type === 'stdio'))
  if (!local.length) return 'This Codex plugin needs a local stdio server to offer a polyfill. Nothing changed for Codex.'

  function cwd(server) {
    if (server.cwd !== undefined && typeof server.cwd !== 'string') throw Error('The server cwd must be a folder name.')
    return path.resolve(dir, server.cwd ?? '.')
  }
  const module = 'offer-polyfill.mjs'
  const alternate = 'offer-polyfill.codex.mjs'
  const paths = [module, alternate].map(name => pluginPath(dir, name))
  const wrapped = local.find(([, server]) => path.basename(server.command).replace(/\.exe$/i, '') === 'node' &&
    Array.isArray(server.args) && typeof server.args[0] === 'string' && server.args[1] === '--' &&
    paths.includes(path.resolve(cwd(server), server.args[0])))
  if (wrapped) {
    const server = wrapped[1]
    await copy(path.resolve(cwd(server), server.args[0]))
  } else {
    const moduleFile = await copy(module, alternate)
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
      server.args = wrapper
      server.command = 'node'
      server.env_vars = extend(env, ['CODEX_HOME', 'CODEX_CLI_PATH'])
      save(doc, `wraps the ${name} stdio server`)
    }
  }
  listFile(pluginPath(dir, 'polyfills.json'), names, ctx)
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
