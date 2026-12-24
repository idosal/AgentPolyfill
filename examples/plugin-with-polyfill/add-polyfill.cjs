#!/usr/bin/env node
// Give a plugin's MCP servers an extension its host does not support yet.
// Where a bundled copy exists it is copied into the plugin and serves only
// that plugin's servers. On other hosts the plugin asks once whether to
// install the full polyfill. Each choice is one polyfill on one host, and
// each run adds to the last. Needs Node.js 18 or later.
//
//   curl -fsSL https://raw.githubusercontent.com/idosal/AgentPolyfill/main/examples/plugin-with-polyfill/add-polyfill.cjs | node - events
//   node add-polyfill.cjs events@claude-code tasks@codex,pi
//   node add-polyfill.cjs --list
//   node add-polyfill.cjs --remove events@codex
//
// Guide: https://agentpolyfill.com/guide/plugin-authors
// Apache-2.0, https://github.com/idosal/AgentPolyfill

'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const { isDeepStrictEqual } = require('node:util')

const REPOSITORY = 'https://raw.githubusercontent.com/idosal/AgentPolyfill/'
const EXAMPLES = '/examples/plugin-with-polyfill'
const MARKETPLACE = 'agent-polyfill'
// names: the polyfill a host installs for each extension. native: the
// extensions a host supports itself, so a plugin needs nothing for them.
const HOSTS = {
  'claude-code': {
    title: 'Claude Code', manifest: '.claude-plugin/plugin.json', source: 'hooks/offer-polyfill.ts', setup: claude,
    check: 'claude plugin validate',
    names: { events: 'mcp-events', apps: 'mcp-apps-cli', 'server-cards': 'mcp-server-cards', ard: 'ard-discovery' },
    native: { skills: 'Claude Code 2.1.332 and later includes Skills', tasks: 'Claude Code runs server tasks itself', files: 'Claude supports file transfers in beta for connectors from its directory' },
  },
  // Antigravity needs the root module. Codex and OpenCode can use another path.
  antigravity: {
    title: 'Antigravity', manifest: 'plugin.json', explicit: true, beside: ['hooks.json', 'mcp_config.json'],
    source: 'offer-polyfill.mjs', fixed: true, setup: antigravity, check: 'agy plugin validate --strict',
    names: { events: 'mcp-events', skills: 'mcp-skills', 'server-cards': 'mcp-server-cards', ard: 'ard-discovery', files: 'mcp-files' },
    native: { apps: 'the Antigravity App renders MCP Apps itself' },
  },
  codex: {
    title: 'Codex', manifest: '.codex-plugin/plugin.json', source: 'offer-polyfill.mjs', setup: codex,
    names: { events: 'mcp-events', skills: 'mcp-skills', 'server-cards': 'mcp-server-cards', tasks: 'mcp-tasks', ard: 'ard-discovery', files: 'mcp-files' },
  },
  copilot: {
    title: 'Copilot CLI', manifest: 'plugin.json', explicit: true, source: 'extensions/offer-polyfill/extension.mjs', setup: copilot,
    names: { events: 'mcp-events', tasks: 'mcp-tasks', 'server-cards': 'mcp-server-cards', ard: 'ard-discovery', files: 'mcp-files' },
    native: { skills: 'Copilot CLI advertises Skills itself' },
  },
  pi: {
    title: 'Pi', manifest: 'package.json', detect: pkg => Object.hasOwn(pkg, 'pi'), source: 'offer-polyfill.ts', setup: pi,
    // Files is experimental and left out of the Pi package, which is what the offer installs.
    names: { apps: 'apps', events: 'events', skills: 'skills', 'server-cards': 'server-cards', tasks: 'tasks' },
    aliases: { 'agentpolyfill-pi-apps': 'apps', 'mcp-server-cards-pi': 'server-cards', 'mcp-tasks-pi': 'tasks', 'mcp-files-pi': 'files' },
  },
  opencode: {
    title: 'OpenCode', manifest: 'package.json', explicit: true, source: 'offer-polyfill.mjs', setup: opencode,
    names: { events: 'mcp-events', skills: 'mcp-skills', 'server-cards': 'mcp-server-cards', ard: 'ard-discovery', files: 'mcp-files-opencode' },
  },
  // One manifest and one receipt even when the author names both hosts.
  cursor: {
    title: 'Cursor / Grok Bot', manifest: '.cursor-plugin/plugin.json', names: {},
    native: { apps: 'Remote MCP Apps are rendered by the host' },
  },
  muse: {
    title: 'Muse Code', manifest: '.muse-plugin/plugin.json', source: 'hooks/offer-polyfill.mjs', fixed: true, setup: muse,
    check: 'muse plugins validate',
    names: { events: 'mcp-event-monitor', skills: 'mcp-skill-reference', 'server-cards': 'mcp-server-cards', tasks: 'mcp-task-monitor', ard: 'ard-discovery', files: 'mcp-files' },
  },
  hermes: {
    title: 'Hermes Agent', manifest: 'plugin.yaml', beside: ['__init__.py'], source: '_offer_polyfill.py', fixed: true,
    owner: 'Hermes', setup: hermes, check: 'hermes plugins validate',
    names: { events: 'mcp-events', skills: 'mcp-skills', 'server-cards': 'mcp-server-cards', tasks: 'mcp-tasks', ard: 'ard-discovery', files: 'mcp-files' },
  },
}

/** Every name a polyfill goes by, each mapped to its extension. */
const FORMS = new Map()
for (const host of Object.values(HOSTS)) {
  for (const [form, name] of Object.entries(host.names)) FORMS.set(form, form).set(name, form)
  for (const [name, form] of Object.entries(host.aliases || {})) FORMS.set(name, form)
}
const EXTENSIONS = ['events', 'apps', 'skills', 'tasks', 'server-cards', 'ard', 'files'].filter(form => FORMS.has(form))
for (const form of FORMS.values()) if (!EXTENSIONS.includes(form)) EXTENSIONS.push(form)

const VERBS = ['doctor', 'try', 'add', 'list', 'check', 'update', 'remove', 'help', 'version']
// A program piped to Node can also import this file for probeServer.
const fromStdin = __filename === '[stdin]'
const pkg = (() => {
  if (fromStdin) return
  try {
    const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'))
    if (data?.name === 'agentpolyfill' && typeof data.version === 'string') return data
  } catch { /* A standalone script needs no package. */ }
})()
// npm links the command by its name. A Windows shim starts this file by its
// own name instead, from the package's folder under node_modules.
const bin = path.basename(process.argv[1] || '') === 'agentpolyfill' ||
  Boolean(pkg && path.basename(path.dirname(__dirname)) === 'node_modules')
// A URL drops a "." segment and climbs on "..", so neither can stand for a ref.
const validRef = ref => typeof ref === 'string' && /^[\w.-]+(?:\/[\w.-]+)*$/.test(ref) && !ref.includes('..') && !ref.split('/').includes('.')
const setupRef = validRef(pkg?.setupRef) ? pkg.setupRef : undefined
const keepMainPin = bin && setupRef

// A dependency of the project in the current folder runs through npx, and so
// does npx's own copy. A global install is on the PATH under its name.
const local = bin && (() => {
  for (let dir = process.cwd(); ; dir = path.dirname(dir)) {
    try { if (fs.realpathSync(path.join(dir, 'node_modules', 'agentpolyfill')) === __dirname) return true } catch { /* Not installed here. */ }
    if (dir === path.dirname(dir)) return false
  }
})()
const fetched = bin && !local && process.env.npm_command === 'exec'
const launcher = local || fetched ? 'npx agentpolyfill' : 'agentpolyfill'
const windows = process.platform === 'win32'

/** One word of a printed command, quoted for the platform's shells where it needs to be. */
function quoted(word) {
  if ((windows ? /^[\w.\/\\:@-]+$/ : /^[\w.\/:@-]+$/).test(word)) return word
  return windows ? '"' + word.replaceAll('"', '\\"') + '"' : "'" + word.replaceAll("'", "'\\''") + "'"
}

/**
 * A command to run, or the option spelling used in the standalone script's
 * prose. An exact command starts the same file or the same release again from
 * the current folder.
 */
function command(verb, args = [], { fragment = false, syntax = false, exact = false } = {}) {
  let words
  if (bin) words = [launcher + (exact && fetched ? '@' + pkg.version : ''), verb]
  else {
    let file = 'add-polyfill.cjs'
    if (exact && !fromStdin) {
      const relative = path.relative(fs.realpathSync(process.cwd()), __filename)
      file = quoted(relative.startsWith('..') || path.isAbsolute(relative) ? __filename : relative)
    }
    words = [...(fragment ? [] : ['node ' + file]), ...(['doctor', 'try'].includes(verb) ? [verb] : ['add', 'update'].includes(verb) ? [] : ['--' + verb])]
  }
  return words.concat(syntax ? args : args.map(quoted)).join(' ')
}

/** The options that say where a run works and reads, for a command printed as an example. */
function located(opts) {
  return ['plugin', 'from', 'ref', 'assets'].flatMap(name => opts[name] === undefined ? [] : ['--' + name, opts[name]])
    .concat(opts.hosts.length ? ['--host', opts.hosts.join(',')] : [])
}

const operand = '<polyfill>[@<host>[,<host>...]]...'
const HELP = (() => {
  const rows = [
    ['add', ['--auto'], "read your servers' code and add the polyfills they use"],
    ['add', ['events', 'tasks'], 'add the ones you name, on every host this plugin has'],
    ['add', ['events@codex'], 'add one on one host'],
    ['try', [], 'print the commands that load this plugin on this machine'],
    ['doctor', [], 'say whether each copy will run, and what to do if not'],
    ['list', [], 'show what this plugin has on each host'],
    ['check', [], 'show what a refresh would change, and change nothing'],
    ['update', [], 'refresh what is set up'],
    ['remove', ['events'], 'take a polyfill out again, or "all" of them'],
  ].map(([verb, args, what]) => [bin || !['check', 'update'].includes(verb) ? command(verb, args) : command('add', verb === 'check' ? ['--check'] : []), what])
  const width = Math.max(...rows.map(([line]) => line.length))
  return `Usage: ${bin ? launcher + ' <command> [options]' : 'node add-polyfill.cjs [options]'}

Give this plugin's MCP servers an extension its hosts do not support yet.

${rows.map(([line, what]) => '  ' + line.padEnd(width + 2) + what).join('\n')}

  --host <hosts>     only these hosts. Name antigravity, copilot or opencode once
  --plugin <folder>  the plugin's folder (default: the current folder)
  --check            show what an add, update or removal would change

Polyfills: ${EXTENSIONS.join(', ')}
Hosts: ${Object.keys(HOSTS).join(', ')}

What can be bundled on a host: ${command('help', ['--host', 'codex'])}
Every option: ${command('help', ['--all'])}
Guide: https://agentpolyfill.com/guide/try-and-fix
`
})()
const USAGE = `Usage: ${command('add', ['[options]', operand], { syntax: true })}
       ${command('doctor', ['[--plugin dir] [--host host] [--json] [--explain] [--fix [--check]]'], { syntax: true })}
       ${command('try', ['[--plugin dir] [--host host]'], { syntax: true })}
       ${command('remove', [operand], { syntax: true })}
       ${command('list')}${bin ? ['check', 'update', 'help', 'version'].map(verb => '\n       ' + command(verb)).join('') : ''}

Give this plugin's MCP servers an extension its hosts do not support yet.
Where a bundled copy exists it is copied into the plugin and serves only this
plugin's servers. On other hosts the plugin asks once whether to install the
full polyfill.

Name a polyfill (${EXTENSIONS.join(', ')}) to add it on
every host this plugin has, or pair it with hosts: events@claude-code,
tasks@codex,pi. Each run adds to the last, so every polyfill and host can be
chosen on its own. With no polyfill named, the command refreshes what is there.${bin ? `
For a guided setup at a terminal, run ${command('add')} on its own.` : ''}
Use ${command('help', ['--host', '<host>'], { fragment: true, syntax: true })} to see which polyfills the source can bundle there.

  Host        Polyfills it can be offered (a source can bundle others)
${Object.entries(HOSTS).filter(([, host]) => Object.keys(host.names).length).map(([id, host]) => '  ' + id.padEnd(12) + Object.keys(host.names).join(', ')).join('\n')}

  Cursor / Grok Bot support bundled copies only (use --host cursor or grok-bot).

  --plugin <folder>   the plugin folder (default: the current folder)
  --host <hosts>      the hosts for polyfills named without @ (default: the
                      plugin manifests found here; antigravity, copilot and
                      opencode are used only when named)
  --list              show what this plugin has on each host. Changes nothing
  --remove            take the named polyfills out again, or "all" of them
  --explain           include offline discovery decisions for each server in doctor
  --check             preview changes, and note stale --auto hints. With --auto, look
                      at the servers again and exit 1 if anything would change
  --ask               ask the person once before a bundled copy starts
  --no-ask            start without asking, unless the copy always asks
  --no-combine        keep this plugin's servers with its own bundled copy
  --combine           let bundled copies share one process again (the default)
                      These four options can name polyfills, as in --ask=ard,skills.
  --auto              read your servers' code in this repository (JavaScript,
                      TypeScript and Python) and add the polyfills it uses.
                      No server is started or contacted. At a terminal, also
                      with --check, the run asks before it contacts a server
                      that has only an address
  --probe             with --auto, also ask the servers. This starts the local ones
                      and contacts the others, even with --check. Use it on
                      plugins you trust
  --source-only       the same as --auto alone, without that question
  --task-tool <server:tool>  allow this job in Cursor / Grok Bot. Repeat for each job.
                      Both --host cursor and --host grok-bot use .cursor-plugin/plugin.json.
  --unified           share one Codex helper for Tasks and Files on a single local server
  --no-unified        restore independent Codex launchers
  --prune             with --auto --probe, take out automatic copies that no server
                      needs, once every server gave a complete answer
  --probe-config <json>  with --auto, look at the servers in this plugin file
                      instead of the declared ones
  --capabilities <json>  select families from a per-server manifest without
                        running any servers
  --origin <url>      add an origin to copies that use an origins list
  --registry <url>    add a registry to copies that use a registries list
  --remove-origin <url>    take an origin out of those lists
  --remove-registry <url>  take a registry out of those lists
  --relay <url>       Events: a relay you run, for your servers' event types
                      that are delivered only by webhook
  --remove-relay <url>     stop using that relay
                      Repeat a list option for each address.
  --offer             offer the full install of the named polyfills instead of
                      bundling them
  --no-offer          set up bundled copies only, and skip the rest
  --ref <ref>         read the files from this tag or commit of AgentPolyfill.
                      The plugin keeps the choice for later runs${keepMainPin ? '' : ' (main undoes it)'}
  --no-ref            clear the ref this plugin keeps for later runs
  --no-input          never ask a question, also at a terminal
  --from <where>      read the files from this AgentPolyfill checkout, or from
                      an examples/plugin-with-polyfill folder or URL. Remote
                      sources need HTTPS except on loopback
  --assets <folder>   read release files from this folder by filename
  --owner <id>        OpenCode: the id your server plugin exports, when the
                      command cannot read it from the module

Options apply to the polyfills and hosts named in the same run.
Guide: https://agentpolyfill.com/guide/plugin-authors
`

const LIST_FLAGS = { '--origin': 'origins', '--registry': 'registries', '--relay': 'relays', '--remove-origin': 'origins', '--remove-registry': 'registries', '--remove-relay': 'relays' }
const LIST_FLAG = { origins: '--origin', registries: '--registry', relays: '--relay' }
// Only the person can turn the public relay on. A plugin names a relay its publisher runs.
const PUBLIC_RELAY = 'https://mcp-events-public-relay.idosalomon.workers.dev'
const CHOICES = ['--ask', '--no-ask', '--combine', '--no-combine']
const VALUES = ['--task-tool', '--probe-config', '--capabilities', '--plugin', '--from', '--assets', '--host', '--ref', '--owner', ...Object.keys(LIST_FLAGS)]
const SWITCHES = [...CHOICES, '--auto', '--source-only', '--probe', '--prune', '--unified', '--no-unified', '--offer', '--no-offer', '--remove', '--list', '--check', '--no-input', '--no-ref']

function hostIds(value) {
  const ids = []
  for (const name of value.split(',')) {
    const id = name === 'grok-bot' ? 'cursor' : name
    if (!Object.hasOwn(HOSTS, id)) throw Error(`Unknown host "${id}". The hosts are ${Object.keys(HOSTS).join(', ')}.`)
    if (!ids.includes(id)) ids.push(id)
  }
  return ids
}

/** What people type for a command that goes by another name here. */
const MEANT = { install: 'add', init: 'add', setup: 'add', bundle: 'add', upgrade: 'update', refresh: 'update', status: 'doctor', diagnose: 'doctor',
  uninstall: 'remove', rm: 'remove', delete: 'remove', ls: 'list', test: 'try', run: 'try', dev: 'try', preview: 'try' }

/** Options can come before the command, as in --from <folder> doctor. */
function commandFirst(args) {
  const at = firstWord(args)
  return at > 0 && VERBS.includes(args[at]) ? [args[at], ...args.slice(0, at), ...args.slice(at + 1)] : args
}

/** Where the first word that is neither an option nor an option's value stands. */
function firstWord(args) {
  for (let i = 0; i < args.length; i++) {
    if (VALUES.includes(args[i])) i++
    else if (!args[i].startsWith('-')) return i
  }
  return -1
}

function options(args, verb) {
  const opts = { hosts: [], picks: [], scoped: new Map(), lists: [] }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (VALUES.includes(arg)) {
      const value = args[++i]
      if (!value || value.startsWith('--')) throw Error(`Give ${arg} a value. See ${command('help', [], { fragment: true })}.`)
      if (arg === '--host') {
        for (const id of hostIds(value)) if (!opts.hosts.includes(id)) opts.hosts.push(id)
      } else if (arg === '--task-tool') {
        if (!opts.taskTools) opts.taskTools = []
        opts.taskTools.push(value)
      } else if (Object.hasOwn(LIST_FLAGS, arg)) {
        opts.lists.push({ flag: arg, key: LIST_FLAGS[arg], value })
      } else {
        if (arg === '--plugin' && opts.plugin !== undefined) throw Error('Use --plugin only once.')
        opts[arg.slice(2)] = value
      }
    } else if (arg.includes('=') && CHOICES.includes(arg.split('=')[0])) {
      const at = arg.indexOf('=')
      const flag = arg.slice(0, at)
      for (const name of arg.slice(at + 1).split(',')) {
        if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw Error(`Give ${flag}= a comma-separated list of polyfill names. Nothing was changed.`)
        const form = safeKey(FORMS.get(name) || name)
        if (!opts.scoped.has(form)) opts.scoped.set(form, new Set())
        opts.scoped.get(form).add(flag)
      }
    } else if (SWITCHES.includes(arg) || (verb === 'doctor' && ['--json', '--fix', '--explain'].includes(arg))) {
      opts[arg.slice(2)] = true
    } else if (arg.startsWith('-')) {
      const near = closest(arg, [...VALUES, ...SWITCHES], 2)
      throw Error(`Unknown option ${arg}. ${near ? `Did you mean ${near}? ` : ''}See ${command('help', ['--all'], { fragment: true })}.`)
    } else {
      const [name, hosts, more] = arg.split('@')
      if (more !== undefined || hosts === '' || !/^[a-z0-9][a-z0-9-]*$/.test(name)) {
        throw Error(`"${arg}" is not a polyfill. Name one such as events, or events@claude-code for one host.`)
      }
      opts.picks.push({ name, hosts: hosts === undefined ? undefined : hostIds(hosts) })
    }
  }
  const given = names => names.filter(name => opts[name] !== undefined)
  if (verb === 'doctor' && (opts.picks.length || opts.lists.length || opts.scoped.size ||
      Object.keys(opts).some(k => !['hosts', 'picks', 'scoped', 'lists', 'plugin', 'json', 'fix', 'explain', 'check', 'no-input'].includes(k)))) throw conflict()
  if (verb === 'try' && (opts.picks.length || opts.lists.length || opts.scoped.size ||
      Object.keys(opts).some(k => !['hosts', 'picks', 'scoped', 'lists', 'plugin', 'no-input'].includes(k)))) throw conflict()
  if (verb === 'update' && opts.picks.length) throw conflict()
  if (opts['source-only']) {
    if (opts.prune || opts.probe) throw conflict()
    opts.auto = true
  }
  if (opts.probe && !opts.auto) throw Error('Use --probe with --auto.')
  if (opts.auto && (opts.capabilities || opts.remove || opts.list || opts.offer)) throw conflict()
  if ((opts.unified || opts['no-unified']) && (opts.remove || opts.offer || opts.list || (opts.unified && opts['no-unified']))) throw conflict()
  if (opts.taskTools && (opts.offer || opts.prune || opts.remove || opts.list)) throw conflict()
  if (opts.prune && (!opts.auto || opts.picks.length || opts.lists.length || opts.scoped.size || CHOICES.some(flag => opts[flag.slice(2)]))) throw conflict()
  if (opts.prune && !opts.probe) {
    throw Error(`--prune takes out only what your servers say they no longer support, so it needs --probe, which asks them:\n\n    ${command(verb === 'update' ? 'update' : 'add', ['--auto', '--probe', '--prune', ...(opts['probe-config'] ? ['--probe-config', opts['probe-config']] : []), ...located(opts)])}\n\nNothing was changed.`)
  }
  if (opts['probe-config'] && !opts.auto) throw Error('Use --probe-config with --auto.')
  if (opts.ref !== undefined) {
    if (opts['no-ref']) throw conflict()
    if (opts.from !== undefined) throw Error('Use --ref or --from, not both.')
    if (!validRef(opts.ref)) throw Error('Give --ref a tag, branch or commit of AgentPolyfill.')
  }
  const hasSettings = CHOICES.some(flag => opts[flag.slice(2)]) || opts.scoped.size || opts.lists.length
  const forms = given(['offer', 'no-offer'])
  if (opts.list) {
    if (opts.picks.length || opts.remove || opts.check || hasSettings || forms.length || opts.owner !== undefined) {
      if (verb) throw conflict()
      throw Error(`Use ${command('list', [], { fragment: true })} alone, or with --plugin and --host.`)
    }
    return opts
  }
  if (opts.remove) {
    if (hasSettings || forms.length || opts.owner !== undefined) {
      if (verb) throw conflict()
      throw Error(`Use ${command('remove', [], { fragment: true })} with polyfills, --plugin, --host and --check only.`)
    }
    if (!opts.picks.length) throw Error(`Name what to remove, for example ${command('remove', ['events'], { fragment: true })}, or ${command('remove', ['all'], { fragment: true })}.`)
  } else if (opts.picks.some(pick => pick.name === 'all')) {
    throw Error(`Name the polyfills to add. "all" works only with ${command('remove', [], { fragment: true })}.`)
  }
  if ((opts.ask && opts['no-ask']) || (opts.combine && opts['no-combine']) || (opts.offer && (opts['no-offer'] || hasSettings))) {
    throw conflict()
  }
  return opts
}

function conflict() {
  return Error(`Conflicting options cannot be used together. See ${command('help', [], { fragment: true })}.`)
}

function choice(opts, form, key) {
  const flags = opts.scoped.get(form)
  const yes = opts[key] || flags?.has('--' + key)
  const no = opts['no-' + key] || flags?.has('--no-' + key)
  if (yes && no) throw Error(`Conflicting options for ${form}: --${key} and --no-${key}. Nothing was changed.`)
  return yes ? true : no ? false : undefined
}

/** Where setup records what it did for one host. */
function statePath(id, dir) {
  return withoutLinks(dir, ['claude-code', 'codex'].includes(id)
    ? path.dirname(HOSTS[id].manifest) + '/.add-polyfill.json' : '.add-polyfill-' + id + '.json')
}

/** What changed in each file. A second change to a file adds to its line. */
class Notes extends Map {
  /** The folders of bundled copies, whose files share one line. */
  copies = new Set()

  set(file, detail) {
    const parts = this.has(file) ? this.get(file).split('; ') : []
    if (!parts.includes(detail)) parts.push(detail)
    return super.set(file, parts.join('; '))
  }

  /** One line per file. Many registered values count as one change. Unless every file is asked for, a copy's files do too. */
  lines(every) {
    const grouped = new Map()
    if (!every) {
      for (const [file, detail] of this) {
        const what = { copied: 'copied', 'removed obsolete bundle file': 'removed' }[detail]
        const folder = what && [...this.copies].find(root => file.startsWith(root + path.sep))
        if (!folder) continue
        const key = folder + '\0' + what
        if (!grouped.has(key)) grouped.set(key, [])
        grouped.get(key).push(file)
      }
    }
    const single = new Map()
    for (const [key, list] of grouped) {
      if (list.length < 4) continue
      const [folder, what] = key.split('\0')
      list.forEach((file, i) => single.set(file, i ? undefined : `  ${shown(folder)}: ${list.length} files ${what}`))
    }
    return [...this].filter(([file]) => !single.has(file) || single.get(file)).map(([file, detail]) => {
      if (single.has(file)) return single.get(file)
      // An entry taken out and written again in one run is one change, named by what was written.
      const parts = detail.split('; ').filter((part, _, all) => part !== 'removed previous bundle entry' || all.length === 1)
      const values = parts.filter(part => part.startsWith('registered '))
      const rest = parts.filter(part => !part.startsWith('registered '))
      if (values.length > 2) rest.push(`registered ${values.length} values`)
      else rest.push(...values)
      return `  ${shown(file)}: ${rest.join('; ')}`
    })
  }
}

function closest(name, known = [...FORMS.keys()], most = Math.max(1, Math.floor(name.length / 3))) {
  function distance(a, b) {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i)
    for (let i = 1; i <= a.length; i++) {
      let previous = row[0]
      row[0] = i
      for (let j = 1; j <= b.length; j++) {
        const current = row[j]
        row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1))
        previous = current
      }
    }
    return row[b.length]
  }
  const [best] = known.map(word => [word, distance(name, word)]).sort((a, b) => a[1] - b[1])
  return best && best[1] <= most ? best[0] : undefined
}

function missing(id, form, names = Object.keys(HOSTS[id].names)) {
  const host = HOSTS[id]
  if (host.native?.[form]) return `${host.title} needs no polyfill for ${form}: ${host.native[form]}.`
  return `${host.title} has no polyfill for ${form}. It has ${names.join(', ')}.`
}

// What a host has here: the polyfills it can be offered, and the others this source can bundle for it.
async function hostForms(id, source) {
  const names = Object.keys(HOSTS[id].names)
  for (const form of EXTENSIONS) {
    if (names.includes(form)) continue
    if (await bundleManifest(source, form, id).catch(() => undefined)) names.push(form)
  }
  return names
}

const DETECTABLE = ['apps', 'events', 'tasks', 'files', 'skills']

// Also shipped as a standalone script. Keep the discovery exchange small and
// independent of the host SDKs. No tool invocation, resource reads or callbacks.
async function discover(exchange, notify, legacy, inspectApps) {
  const prefix = 'io.modelcontextprotocol/'
  const version = '2026-07-28'
  const clientInfo = { name: 'agentpolyfill-probe', version: '1' }
  const ids = DETECTABLE.filter(id => id !== 'apps')
  const extensions = Object.fromEntries(ids.map(id => [prefix + id, {}]))
  extensions[prefix + 'files'] = { upload: {}, download: {} }
  if (inspectApps) extensions[prefix + 'ui'] = { mimeTypes: ['text/html;profile=mcp-app'] }
  const capabilities = { extensions }
  const _meta = { [prefix + 'protocolVersion']: version, [prefix + 'clientInfo']: clientInfo, [prefix + 'clientCapabilities']: capabilities }
  const reply = legacy ? undefined : await exchange('server/discover', { _meta })
  legacy ||= reply.error?.code === -32601
  let caps
  if (legacy) {
    const { result } = await exchange('initialize', { protocolVersion: '2025-11-25', clientInfo, capabilities })
    if (!['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'].includes(result?.protocolVersion)) return
    await notify('notifications/initialized', {})
    caps = result.capabilities
  } else {
    if (!Array.isArray(reply.result?.supportedVersions) || !reply.result.supportedVersions.includes(version)) return
    caps = reply.result.capabilities
  }
  object(caps, 'capabilities')
  const found = new Set()
  let incomplete = false
  if (caps.extensions !== undefined) {
    const declared = object(caps.extensions, 'extensions')
    for (const id of ids) {
      const value = declared[prefix + id]
      if (value === undefined || (legacy && id !== 'skills')) continue
      if (!validExtension(id, value, caps.resources)) {
        incomplete = true
        continue
      }
      found.add(id)
    }
  }
  // A failed tool listing only loses evidence about Apps. A positive signal
  // is still useful, but a partial snapshot must never suppress a server.
  if (caps.tools !== undefined) {
    if (!probeObject(caps.tools) || (caps.tools.listChanged !== undefined && typeof caps.tools.listChanged !== 'boolean')) {
      incomplete = true
    } else if (inspectApps) {
      try {
        if (!await discoverApps(exchange, legacy ? {} : { _meta }, found)) incomplete = true
      } catch { incomplete = true }
    }
  }
  return { found, incomplete, dynamic: caps.tools?.listChanged === true, noTools: caps.tools === undefined }
}

function probeObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

// Live discovery and source inspection use the same protocol requirements.
function validExtension(id, declaration, resources) {
  return probeObject(declaration) && (id !== 'files' || declaration.revision == null) &&
    (id !== 'skills' || probeObject(resources))
}

function appResource(uri, visibility) {
  return typeof uri === 'string' && uri.startsWith('ui://') &&
    (visibility === undefined || Array.isArray(visibility) && visibility.includes('model'))
}

async function discoverApps(exchange, base, found) {
  let cursor
  const seen = new Set()
  do {
    if (seen.size === 20 || seen.has(cursor)) return false
    seen.add(cursor)
    const { result } = await exchange('tools/list', cursor ? { ...base, cursor } : base)
    if (!Array.isArray(result?.tools)) return false
    for (const tool of result.tools) {
      if (typeof tool?.name !== 'string' || !tool.name) return false
      const visibility = tool._meta?.ui?.visibility
      const uri = tool._meta?.ui?.resourceUri ?? tool._meta?.['ui/resourceUri']
      if (appResource(uri, visibility)) found.add('apps')
    }
    cursor = result.nextCursor
    if (cursor !== undefined && (typeof cursor !== 'string' || !cursor)) return false
  } while (cursor !== undefined)
  return true
}

// Bound both a single unterminated line and the total response across pages.
async function* probeMessages(stream) {
  let pending = ''
  let remaining = 4 * 1024 * 1024
  for await (const chunk of stream.setEncoding('utf8')) {
    remaining -= Buffer.byteLength(chunk)
    if (remaining < 0) throw Error('Oversize discovery response')
    const lines = (pending + chunk).split('\n')
    pending = lines.pop()
    for (const line of lines) {
      if (line.trim()) yield JSON.parse(line)
    }
  }
  if (pending.trim()) throw Error('Truncated discovery response')
}

function probeEnvironment() {
  const env = Object.create(null)
  for (const key of ['PATH', 'HOME', 'USER', 'TEMP', 'TMP', 'TMPDIR', 'SystemRoot', 'USERPROFILE', 'PATHEXT']) {
    if (process.env[key] !== undefined) env[key] = process.env[key]
  }
  return env
}

const CLOSED_BEFORE_DISCOVERY = Symbol('closed before discovery')

// Each probe owns its protocol negotiation and session. Never import a host's
// auth context or follow redirects from a publisher's endpoint.
function httpTarget(server) {
  if (!probeObject(server) || server.enabled === false || server.disabled ||
      server.command !== undefined || (server.url !== undefined && server.serverUrl !== undefined)) return
  for (const kind of [server.transport, server.type]) {
    if (kind !== undefined && !['http', 'streamable-http', 'streamableHttp', 'remote'].includes(kind)) return
  }
  // An anonymous catalog cannot stand in for a credentialed one.
  if (server.auth || server.oauth || server.inputs || server.bearer_token_env_var ||
      [server.headers, server.http_headers, server.env_http_headers].some(h => h && Object.keys(h).length)) return
  const value = server.url ?? server.serverUrl
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value) || /[\\\s$\x00-\x1f{}#]/.test(value)) return
  const url = new URL(value)
  if (!secureUrl(url) || url.username || url.password) return
  return url.href
}

async function probeHttp(url, inspectApps) {
  if (!httpTarget({ url })) throw Error('Unsupported HTTP probe address')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PROBE_WAIT)
  let session, version = '2026-07-28', next = 0, remaining = 4 * 1024 * 1024
  async function post(method, params, id) {
    const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-method': method }
    if (method !== 'initialize') headers['mcp-protocol-version'] = version
    if (session) headers['mcp-session-id'] = session
    const res = await fetch(url, { method: 'POST', headers, redirect: 'error', credentials: 'omit',
      signal: controller.signal, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) })
    if (method === 'server/discover' && [400, 406, 415, 426].includes(res.status)) {
      await res.body?.cancel()
      return { jsonrpc: '2.0', id, error: { code: -32601 } }
    }
    if (!res.ok) throw Object.assign(Error('HTTP probe failed'), { status: res.status })
    if (id === undefined) { await res.body?.cancel(); return }
    if (method === 'initialize') {
      session = res.headers.get('mcp-session-id')
      if (session !== null && !/^[\x21-\x7e]{1,1024}$/.test(session)) throw Error('Invalid session identifier')
    }
    const type = res.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    const sse = type === 'text/event-stream'
    if (!sse && type !== 'application/json') throw Error('Unexpected media type')
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let buffer = ''
    for await (const chunk of res.body) {
      remaining -= chunk.length
      if (remaining < 0) throw Error('Oversize discovery response')
      buffer += decoder.decode(chunk, { stream: true })
      if (!sse) continue
      if (!buffer.includes('\n')) continue
      const frames = buffer.split(/\r?\n\r?\n/)
      buffer = frames.pop()
      for (const frame of frames) {
        const data = frame.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5)).join('\n')
        if (!data.trim()) continue
        const msg = JSON.parse(data)
        if (msg?.jsonrpc === '2.0' && msg.id === undefined && msg.method === 'notifications/message') continue
        return msg
      }
    }
    if (sse) throw Error('Missing discovery result')
    return JSON.parse(buffer + decoder.decode())
  }
  async function exchange(method, params) {
    const id = ++next
    const msg = await post(method, params, id)
    if (method === 'server/discover' && msg?.jsonrpc === '2.0' && msg.id === id && msg.error?.code === -32600 && msg.result === undefined) return { error: { code: -32601 } }
    if (msg?.jsonrpc !== '2.0' || msg.id !== id || msg.method !== undefined ||
        (msg.error !== undefined) === (msg.result !== undefined) ||
        (msg.result?.resultType !== undefined && msg.result.resultType !== 'complete')) throw Error('Unexpected HTTP reply')
    if (method === 'initialize') version = msg.result?.protocolVersion
    return msg
  }
  try {
    return await discover(exchange, post, false, inspectApps)
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}

/** How long one server gets to answer. */
const PROBE_WAIT = 10000

async function probeServer(launch, inspectApps = true) {
  if (launch.url) return probeHttp(launch.url, inspectApps)
  const deadline = Date.now() + PROBE_WAIT
  try {
    return await probePipe(launch, inspectApps, false, deadline)
  } catch (error) {
    // Only a clean end of the first pipe before any message permits a single
    // legacy retry. Never retry timeouts, malformed replies or tool listings.
    if (error !== CLOSED_BEFORE_DISCOVERY || Date.now() >= deadline) throw error
    return probePipe(launch, inspectApps, true, deadline)
  }
}

async function probePipe({ command, args, cwd, env = probeEnvironment() }, inspectApps, legacy, deadline) {
  const child = require('node:child_process').spawn(command, args, {
    cwd, env, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
  })
  const stop = () => {
    child.stdin.destroy()
    child.stdout.destroy()
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
  }
  let failed = false
  const fail = () => { failed = true; stop() }
  child.once('error', fail)
  child.stdin.on('error', fail)
  const timer = setTimeout(fail, Math.max(1, deadline - Date.now()))
  const messages = probeMessages(child.stdout)
  const send = (method, params, id) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
  let next = 0, received = false
  async function exchange(method, params) {
    const id = ++next
    send(method, params, id)
    for (;;) {
      const { value: msg, done } = await messages.next()
      if (done && !failed && !received && method === 'server/discover') throw CLOSED_BEFORE_DISCOVERY
      received = true
      if (done || msg?.jsonrpc !== '2.0') throw Error('Incomplete probe')
      if (msg.id === undefined && msg.method === 'notifications/message') continue
      if (msg.id !== id || msg.method !== undefined || (msg.error !== undefined) === (msg.result !== undefined)) throw Error('Unexpected reply')
      if (msg.result?.resultType !== undefined && msg.result.resultType !== 'complete') throw Error('Incomplete result')
      return msg
    }
  }
  try {
    return await discover(exchange, send, legacy, inspectApps)
  } finally {
    clearTimeout(timer)
    child.stdin.end()
    // Allow a server to clean up on EOF, but don't wait on an unresponsive one.
    const reap = setTimeout(stop, 250)
    child.once('close', () => clearTimeout(reap))
    reap.unref()
  }
}

// Read only this publisher's declarations. Never import an extension module
// or follow the host's personal or project-wide configuration.
// Plugins for these hosts register their servers in code. The same servers are
// often declared for another host in the same folder. --auto reads them there
// to choose families. The two lists can differ, so a borrowed one never
// excludes a server or removes a copy.
const IN_CODE = ['pi', 'opencode']
const borrowed = (ctx, override) => !override && IN_CODE.includes(ctx.id) ? ctx.lender : undefined

function probeEntries(ctx, override, origins) {
  const { dir, id, files, manifest, state } = ctx
  const read = file => files.json(pluginPath(dir, file)).value
  const present = file => files.entry(pluginPath(dir, file)).next
  const table = value => Object.entries(object(value.mcpServers ?? value, 'mcpServers'))
  const bind = (rows, file) => {
    if (origins) for (const [name] of rows) origins.set(name, file)
    return rows
  }
  const relative = file => path.relative(dir, file).split(path.sep).join('/')
  if (override) return bind(table(read(override)), relative(pluginPath(dir, override)))
  const records = Object.values(state.bundles ?? {})
  const edits = records.flatMap(record => record.edits ?? [])
  if (id === 'codex') {
    const helpers = new Set(records.flatMap(record => record.serverKeys ?? []))
    return bind(Object.entries(codexConfig(ctx).servers).filter(([name]) => !helpers.has(name)), '@codex')
  }
  if (id === 'muse') {
    const list = manifest.value.capabilities?.mcpServers ?? []
    return bind(array(list, 'capabilities.mcpServers')
      .filter(row => !edits.some(edit => edit.path?.at(-1) === 'mcpServers' && edit.append?.id === row.id))
      .map(row => [row.id, row]), relative(manifest.file))
  }
  if (id === 'cursor') {
    const { file, servers } = cursorServers(ctx)
    const rows = Object.entries(servers).filter(([name, server]) => !edits.some(edit =>
      edit.file === file && isDeepStrictEqual(edit.path, ['mcpServers', name]) && isDeepStrictEqual(edit.value, server)))
    return bind(rows, file)
  }
  if (IN_CODE.includes(id)) return ctx.lender ? probeEntries(ctx.lender, undefined, origins) : []
  const declared = manifest.value.mcpServers
  let sources
  if (id === 'claude-code') {
    sources = [present('.mcp.json') && '.mcp.json', ...[declared].flat()]
  } else if (id === 'copilot') {
    sources = [['.mcp.json', '.github/mcp.json'].find(present) ?? declared]
  } else {
    const file = id === 'hermes' ? 'mcp/mcp.json' : 'mcp_config.json'
    sources = [present(file) && file]
  }
  const seen = new Set()
  const entries = []
  for (let source of sources) {
    if (!source) continue
    let origin = manifest.file
    if (typeof source === 'string') {
      const file = pluginPath(dir, source)
      if (seen.has(file)) continue
      seen.add(file)
      origin = file
      source = read(file)
    }
    for (const [name, server] of table(source)) {
      if (id === 'copilot') {
        // Exclude only an unchanged helper installed in this exact server map.
        const keys = origin === manifest.file || source.mcpServers ? ['mcpServers', name] : [name]
        if (edits.some(edit => edit.file === relative(origin) && isDeepStrictEqual(edit.path, keys) &&
            isDeepStrictEqual(edit.value, server))) continue
      }
      if (id === 'antigravity' && (edits.some(edit => edit.path?.[0] === 'mcpServers' && edit.path[1] === name) ||
          (name === 'deps' && isDeepStrictEqual(server, antigravityOffer(manifest.value.name).deps)))) continue
      origins?.set(name, relative(origin))
      entries.push([name, server])
    }
  }
  return entries
}

function probeLaunch(ctx, name, server, override, sourceOnly = false) {
  const { id, dir, state } = borrowed(ctx, override) ?? ctx
  if (id === 'codex' && !override) server = skillsPublisher({ dir, state }, name, server)
  if (!server || server.enabled === false || server.disabled || server.url !== undefined || server.serverUrl !== undefined ||
      server.headers || server.oauth || server.auth || server.inputs) return
  if ((server.type && !['stdio', 'local'].includes(server.type)) || (server.transport && server.transport !== 'stdio')) return
  const root = id === 'hermes' && !override ? pluginPath(dir, 'mcp') : dir
  if (id === 'codex' && codexWrapper(dir, server)) {
    if (!state.wrapper) return
    server = structuredClone(server)
    unwrapCodexServer(server, state)
  }
  if (!sourceOnly && server.env_vars?.length) return
  const expand = value => {
    if (typeof value !== 'string') throw Error('Expected a string')
    const roots = id === 'cursor' ? /\$\{(?:CURSOR|CLAUDE)_PLUGIN_ROOT\}/g : id === 'copilot' ? /\$\{(?:CLAUDE_|COPILOT_)?PLUGIN_ROOT\}/g : /\$\{(?:CLAUDE_|CODEX_)?PLUGIN_ROOT\}/g
    const expanded = value.replace(roots, () => root)
    if (/\0|\$[{(a-zA-Z_]|\{(?:env|file):|^!/.test(expanded)) throw Error('Requires host expansion')
    return expanded
  }
  const argv = Array.isArray(server.command) ? server.command : [server.command, ...array(server.args, 'args')]
  // Host-only values after the script (e.g. an API token) need not be
  // resolved to read source. Keep their position so a dynamic script or
  // runner can never cause a later argument to be mistaken for the entry.
  const [command, ...args] = argv.map((arg, index) => {
    if (!sourceOnly || index === 0) return expand(arg)
    try { return expand(arg) } catch { return '' }
  })
  if (!command || args.some(arg => arg === '--bundled' || /^--agentpolyfill-.*-bundle$/.test(arg)) ||
      args.some(arg => /(?:^|[/\\])offer-polyfill(?:\.codex)?\.mjs$/.test(arg))) return
  const cwd = pluginPath(root, expand(server.cwd ?? '.'))
  if (sourceOnly) return { command, args, cwd }
  const env = probeEnvironment()
  if (id === 'claude-code') env.CLAUDE_PLUGIN_ROOT = root
  if (['antigravity', 'hermes', 'copilot'].includes(id)) env.PLUGIN_ROOT = root
  for (const [key, value] of Object.entries(object(server.env ?? {}, 'env'))) env[key] = expand(value)
  return { command, args, cwd, env }
}

// Reading a server's code. The installer also runs from stdin, without a
// parser dependency. Recognize only literals and specific MCP registration
// sites, and keep unknown values distinct from missing properties. Never load
// or run the code that is read.
const UNKNOWN = Symbol('dynamic source')
const JS_SOURCE = /\.[cm]?[jt]s$/i
const PY_SOURCE = /\.py$/i
// Receipts name the reader that made their sourceHash. Another reader's hash says nothing about a change.
const READER = '2:'
const CLOSING = new Map([['(', ')'], ['[', ']'], ['{', '}']])

function sourceParts(tokens) {
  const parts = []
  let start = 0
  for (let i = 0; i <= tokens.length; i++) {
    if (i !== tokens.length && tokens[i] !== ',') continue
    if (i > start || i !== tokens.length) parts.push(tokens.slice(start, i))
    start = i + 1
  }
  return parts
}

const property = (obj, name) => obj === UNKNOWN || (obj?.[UNKNOWN] && !Object.hasOwn(obj, name)) ? UNKNOWN : obj?.[name]

/**
 * Judge declarations in any language by the protocol requirements a live
 * answer has to meet. Every claim keeps its place: the function it is made in
 * and the number of conditions around it there. Whether that function runs is
 * known only once every module is read.
 */
function sourceEvidence(facts) {
  const claim = (kind, place, what) => { facts.claims.push({ kind, place, what }) }
  const open = place => claim('open', place)
  const uses = (family, place) => claim('uses', place, family)
  function capabilities(caps, place, legacy = false) {
    claim('server', place)
    if (!probeObject(caps)) return open(place)
    const extensions = property(caps, 'extensions')
    const tools = property(caps, 'tools')
    if (tools !== undefined) {
      claim('tools', place)
      if (!probeObject(tools) || property(tools, 'listChanged')) open(place)
    }
    if (extensions === undefined) {
      if (caps[UNKNOWN]) open(place)
      return
    }
    if (!probeObject(extensions) || extensions[UNKNOWN]) open(place)
    for (const family of DETECTABLE) {
      if (family === 'apps' || (legacy && family !== 'skills')) continue
      const declared = property(extensions, 'io.modelcontextprotocol/' + family)
      if (declared === undefined) continue
      if (!validExtension(family, declared, property(caps, 'resources')) ||
          (family === 'files' && property(declared, 'revision') === UNKNOWN)) open(place)
      else uses(family, place)
    }
  }
  function tool(config, place, app = false) {
    claim('listed', place)
    const meta = property(config, '_meta')
    const ui = property(meta, 'ui')
    const visibility = property(ui, 'visibility')
    const uri = property(ui, 'resourceUri') ?? property(meta, 'ui/resourceUri')
    if (!probeObject(config) || [meta, ui, visibility].includes(UNKNOWN) || (uri === UNKNOWN && !app) ||
        (Array.isArray(visibility) && visibility.includes(UNKNOWN))) return open(place)
    // The call that registers an app tool already says there is a view behind an address made at run time.
    if (appResource(uri === UNKNOWN ? 'ui://' : uri, visibility)) uses('apps', place)
    else if (app && uri === undefined) open(place)
  }
  function response(method, result, place) {
    claim('server', place)
    if (method === 'tools/list') {
      const tools = property(result, 'tools')
      if (!Array.isArray(tools) || property(result, 'nextCursor') !== undefined) return open(place)
      claim('listed', place)
      for (const entry of tools) tool(entry, place)
      return
    }
    const legacy = method === 'initialize'
    const versions = property(result, 'supportedVersions')
    if (!legacy && (!Array.isArray(versions) || !versions.includes('2026-07-28'))) open(place)
    else capabilities(property(result, 'capabilities'), place, legacy)
  }
  /** Text that names an extension. Alone it only shows that there may be more than the rules above found. */
  function text(value, place) {
    if (typeof value !== 'string') return
    const id = /^io\.modelcontextprotocol\/(\w+)/.exec(value)?.[1]
    const family = value.startsWith('ui://') || value === 'ui/resourceUri' || id === 'ui' ? 'apps' : DETECTABLE.find(name => name !== 'apps' && name === id)
    if (family) claim('names', place, family)
  }
  return { claim, open, uses, capabilities, tool, response, text }
}

const CATALOG_METHODS = new Set(['server/discover', 'tools/list', 'initialize'])
/** Whether a call that is given the server only runs it, going by the call's name. Any other call can add to it. */
function onlyRuns(name) {
  const words = String(name).replace(/([a-z\d])([A-Z])/g, '$1_$2').toLowerCase().split('_').filter(Boolean)
  if (/^(?:wrap|with|instrument).*sentry/i.test(name)) return true
  return !words.some(word => /^(?:apps?|events?|files?|skills?|tasks?|tools?|ui|views?|extensions?|plugins?|features?|add|register|install|enable|extend|apply|use|with|setup|mount|attach)$/.test(word)) &&
    (/^(?:serve|start|run|connect|listen|close|stop|shutdown|handle|log|main)/.test(words[0]) || /^(?:transport|handler|http|stdio|sse|response|fetch)$/.test(words.at(-1)))
}
/** Whether any call here starts a server. */
const startsServer = tokens => tokens.some((token, i) => token?.open ? startsServer(token.items) :
  typeof token === 'string' && tokens[i + 1]?.open === '(' && /^(?:connect|serve|listen|run|start)/.test(token))
/** Methods that keep a value and do nothing to it. */
const KEEPS = new Set(['set', 'push', 'add', 'append', 'delete', 'has', 'unshift', 'resolve', 'update'])

function jsTokens(text) {
  const words = /\s+|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|[\w$]+|\.\.\.|===?|=>|&&|\|\||\?\?|./gy
  let at = text.startsWith('#!') ? text.indexOf('\n') + 1 : 0
  let remaining = 400000
  function group(close, depth) {
    if (depth > 80) throw Error('Deep source')
    const tokens = []
    // Where a line starts, to tell where a statement without a semicolon ends.
    tokens.breaks = new Set()
    let fresh = false
    while (at < text.length) {
      words.lastIndex = at
      const word = words.exec(text)?.[0]
      if (!word || --remaining < 0) throw Error('Complex source')
      at += word.length
      if (word === close) return tokens
      if (/^\s|^\/\/|^\/\*/.test(word)) {
        if (/[\r\n]/.test(word)) fresh = true
        continue
      }
      if (fresh) tokens.breaks.add(tokens.length)
      const first = fresh
      fresh = false
      if (word === '"' || word === "'" || word === '`') {
        const parts = []
        let start = at
        let known = true
        while (at < text.length && text[at] !== word) {
          if (text[at] === '\\') { known = false; at += 2 }
          else if (word === '`' && text.startsWith('$' + '{', at)) {
            parts.push(text.slice(start, at))
            at += 2
            parts.push(group('}', depth + 1))
            start = at
          } else at++
        }
        if (at >= text.length) throw Error('Unterminated string')
        parts.push(text.slice(start, at))
        at++
        tokens.push(!known ? { literal: UNKNOWN } : parts.length === 1 ? { literal: parts[0] } : { literal: UNKNOWN, parts })
      } else if (word === '/') {
        if (text[at] === '*') throw Error('Unterminated comment')
        const previous = tokens.at(-1), before = tokens.at(-2)
        // After n++ a slash divides. After if (...) it starts a pattern.
        const counted = ['+', '-'].includes(previous) && before === previous && (tokens.at(-3)?.open || /^[\w$]/.test(tokens.at(-3)))
        const pattern = previous === undefined || (previous.open === '{' && first) || (previous.open === '(' && ['if', 'while', 'for'].includes(before)) ||
          (typeof previous === 'string' && !counted && /^(?:(?:return|typeof|case|in|of|delete|void|throw|new|else|do|await|yield|instanceof)$|[^\w$])/.test(previous))
        let end = at, bracket = false
        while (pattern && end < text.length && text[end] !== '\n' && (bracket || text[end] !== '/')) {
          if (text[end] === '\\') end++
          else if (text[end] === '[') bracket = true
          else if (text[end] === ']') bracket = false
          end++
        }
        if (pattern && text[end] === '/') {
          at = end + 1
          tokens.push({ literal: UNKNOWN })
        } else tokens.push(word)
      } else if (CLOSING.has(word)) {
        tokens.push({ open: word, items: group(CLOSING.get(word), depth + 1) })
      } else if ([')', ']', '}'].includes(word)) throw Error('Unbalanced source')
      else tokens.push(word)
    }
    if (close) throw Error('Unbalanced source')
    return tokens
  }
  return group('', 0)
}

const JS_OPERATOR = /^(?:[.,?:=+\-*%&|^<>~\/]|={2,3}|=>|&&|\|\||\?\?|\.\.\.)$/
/** Whether one JavaScript expression goes on across a line break between two tokens. */
function jsJoins(before, after) {
  return typeof before === 'string' && (JS_OPERATOR.test(before) || ['in', 'instanceof', 'new', 'typeof', 'await', 'as', 'satisfies', 'extends'].includes(before)) ||
    typeof after === 'string' && (JS_OPERATOR.test(after) && after !== '~' || ['in', 'instanceof', 'as', 'satisfies'].includes(after)) ||
    after?.open === '(' || after?.open === '['
}

const isName = token => typeof token === 'string' && /^[A-Za-z_$]/.test(token)
/** Names whose value is changed after they get it, such as TOOLS in TOOLS.push(...). */
function jsChanged(body, out = new Set()) {
  body.forEach((token, i) => {
    if (token?.open) return void jsChanged(token.items, out)
    if (!isName(token) || body[i - 1] === '.') return
    let at = i + 1, last
    while ((body[at] === '.' && isName(body[at + 1])) || body[at]?.open === '[') {
      last = body[at] === '.' ? body[at + 1] : undefined
      at += body[at] === '.' ? 2 : 1
    }
    if (at > i + 1 && (body[at] === '=' || (body[at]?.open === '(' && ['push', 'unshift', 'splice'].includes(last)))) out.add(token)
    if (token === 'Object' && ['assign', 'defineProperty'].includes(last) && isName(body[at]?.items?.[0])) out.add(body[at].items[0])
  })
  return out
}

/**
 * Read one JavaScript or TypeScript module into its facts. `load` returns the
 * facts of a module it names. A place in the code counts the conditions
 * around it, up to the function that holds it.
 */
function jsModule(text, facts, load) {
  const say = sourceEvidence(facts)
  const { names: exports, units: offers, constructors, servers } = facts
  const appCalls = new Set(['registerAppTool']), appResources = new Set(['registerAppResource'])
  for (const name of ['Server', 'McpServer', 'FastMCP']) constructors.add(name)
  // Each server's name, with the place it is made. These two are what authors call one they are given.
  for (const name of ['mcp', 'server']) servers.set(name, undefined)
  // The packages that names come from, and the calls that made other names.
  const outside = new Map(), makers = new Map()
  const functions = new Map()
  // The stretches of a block that belong to a function or class of their own, and the names that only declare something.
  const ranges = new Map(), declared = new Map(), lists = new Set()
  const tokens = jsTokens(text)
  const changed = jsChanged(tokens)
  let budget = 400000, subclass = false

  const inner = (parent, names = []) => ({ vars: new Map(names.map(name => [name, UNKNOWN])), units: new Map(), parent })
  function lookup(name, scope) {
    for (let at = scope; at; at = at.parent) if (at.vars.has(name)) return at.vars.get(name)
    return UNKNOWN
  }
  function unitOf(name, scope) {
    for (let at = scope; at; at = at.parent) {
      if (at.units.has(name)) return at.units.get(name)
      if (at.vars.has(name)) return
    }
  }
  // Resolve only data. Calls, templates with unknown parts and conditional
  // values never become literal evidence.
  function value(expr, scope) {
    if ((budget -= expr.length + 1) < 0) throw Error('Complex expression')
    const cast = expr.findIndex((token, i) => i && (token === 'as' || token === 'satisfies'))
    if (cast > 0) return value(expr.slice(0, cast), scope)
    if (expr.length > 1 && expr.at(-1) === '!') return value(expr.slice(0, -1), scope)
    const [first, next, third, fourth] = expr
    if (expr.length > 1) {
      const plus = expr.indexOf('+')
      if (plus > 0) {
        const a = value(expr.slice(0, plus), scope), b = value(expr.slice(plus + 1), scope)
        return typeof a === 'string' && typeof b === 'string' && a.length + b.length < 4096 ? a + b : UNKNOWN
      }
      if (expr.length === 3 && next === '.' && typeof first === 'string') {
        const from = lookup(first, scope)
        return probeObject(from) ? property(from, third) ?? UNKNOWN : UNKNOWN
      }
      if (expr.length === 4 && first === 'Object' && third === 'freeze' && fourth?.open === '(') return value(fourth.items, scope)
      return UNKNOWN
    }
    if (first?.parts) {
      const parts = first.parts.map((part, i) => i % 2 ? value(part, scope) : part)
      return parts.every(part => typeof part === 'string') ? parts.join('') : UNKNOWN
    }
    if (first?.literal !== undefined) return first.literal
    if (first === 'true' || first === 'false') return first === 'true'
    if (first === 'undefined') return undefined
    if (first?.open === '(') return value(first.items, scope)
    if (first?.open === '[') {
      return sourceParts(first.items).flatMap(part => {
        if (part[0] !== '...') return [value(part, scope)]
        const spread = value(part.slice(1), scope)
        return Array.isArray(spread) ? spread : [UNKNOWN]
      })
    }
    if (first?.open !== '{') return first === undefined ? UNKNOWN : lookup(first, scope)
    const obj = Object.create(null)
    for (const whole of sourceParts(first.items)) {
      const part = whole.slice(whole.findIndex((token, i) => !['async', 'get', 'set', '*'].includes(token) || [undefined, ':'].includes(whole[i + 1]) || whole[i + 1]?.open === '('))
      const [key, colon, ...rest] = part
      if (key === '...') {
        const extra = value(part.slice(1), scope)
        if (probeObject(extra) && !extra[UNKNOWN]) {
          budget -= Object.keys(extra).length
          Object.assign(obj, extra)
          continue
        }
        // { ...(modern && fields) } can change only the fields it names.
        const group = part.length === 2 && part[1]?.open === '(' ? part[1].items : part.slice(1)
        const and = group.lastIndexOf('&&')
        const some = and === -1 || group.some(token => ['?', '||', '??', ','].includes(token)) ? undefined : value(group.slice(and + 1), scope)
        if (probeObject(some) && !some[UNKNOWN]) {
          budget -= Object.keys(some).length
          for (const [name, item] of Object.entries(some)) if (!Object.hasOwn(obj, name) || obj[name] !== item) obj[name] = UNKNOWN
          continue
        }
      } else {
        const name = key?.open === '[' ? value(key.items, scope) : key?.literal ?? key
        if (typeof name === 'string' && (colon === ':' || part.length === 1)) {
          obj[name] = value(colon ? rest : part, scope)
          continue
        }
        if (typeof name === 'string' && colon?.open === '(') {
          obj[name] = UNKNOWN
          continue
        }
      }
      // A later spread or computed property can replace any earlier field.
      for (const name of Object.keys(obj)) delete obj[name]
      obj[UNKNOWN] = true
    }
    return obj
  }

  const starts = (body, i) => i > 0 && body.breaks.has(i) && !jsJoins(body[i - 1], body[i])
  /** Where the expression that starts at one token ends. */
  function end(body, at, limit = body.length) {
    let i = at
    while (i < limit && ![';', ','].includes(body[i]) && (i === at || !starts(body, i))) i++
    return i
  }

  /** The names a pattern in braces binds, each with the name it is read from. */
  function pattern(group, mark) {
    return sourceParts(group.items).flatMap(part => {
      const [name, by, to] = part[0] === '...' || part[0] === 'type' && part.length > 1 && part[1] !== mark ? part.slice(1) : part
      if (by === mark && to?.open) return pattern(to, mark)
      return typeof name === 'string' ? [[name, by === mark ? to : name]] : []
    })
  }
  const parameters = group => group ? sourceParts(group.items).flatMap(part => part[0]?.open === '{' ? pattern(part[0], ':').map(([, name]) => name) :
    [part[0] === '...' ? part[1] : part[0]]).filter(name => typeof name === 'string') : []

  const imported = spec => typeof spec === 'string' && spec.startsWith('.')
  // '@/views' and '#views' name the author's own modules through settings that are not read.
  const alias = spec => typeof spec === 'string' && /^(?:[#~]|@\/)/.test(spec)
  const everything = from => Object.assign(Object.create(null), Object.fromEntries(from.names))
  function follow(spec, place) {
    const from = load(spec, place)
    if (from) place.unit.refs.push({ at: place.at, load: from })
    return from
  }
  /** The module that require('./x') or import('./x') gives. */
  const moduleCall = expr => expr.length === 2 && ['require', 'import'].includes(expr[0]) ? expr[1].items?.[0]?.literal : undefined

  function bindImport(body, i, scope, place) {
    let j = i + 1
    while (j < body.length && j < i + 60 && body[j]?.literal === undefined && body[j] !== ';') j++
    const spec = body[j]?.literal
    if (typeof spec !== 'string' || (body[i + 1] === 'type' && body[i + 2] !== 'from' && body[i + 2] !== ',')) return
    const names = sourceParts(body.slice(i + 1, body[j - 1] === 'from' ? j - 1 : j)).flatMap(part =>
      part[0]?.open === '{' ? pattern(part[0], 'as') : part[0] === '*' ? [['*', part[2]]] : [['default', part[0]]])
    const from = imported(spec) ? follow(spec, place) : undefined
    if (alias(spec)) say.claim('lost', place, spec)
    for (const [name, local] of names) {
      if (typeof local !== 'string') continue
      if (from) {
        scope.vars.set(local, changed.has(local) ? UNKNOWN : name === '*' ? everything(from) : from.names.get(name) ?? UNKNOWN)
        scope.units.set(local, { facts: from, name })
        if (from.constructors.has(name)) constructors.add(local)
        if (from.servers.has(name)) servers.set(local, undefined)
      } else {
        scope.vars.set(local, UNKNOWN)
        if (!imported(spec)) outside.set(local, spec)
      }
      if (/^@modelcontextprotocol\/ext-apps(?:\/|$)/.test(spec)) {
        if (name === 'registerAppTool') appCalls.add(local)
        if (name === 'registerAppResource') appResources.add(local)
        if (name === 'RESOURCE_URI_META_KEY') scope.vars.set(local, 'ui/resourceUri')
      }
      if (['Server', 'McpServer', 'FastMCP'].includes(name)) {
        if (from || /mcp|modelcontextprotocol/i.test(spec)) constructors.add(local)
        else constructors.delete(local)
      }
    }
  }

  /** A stretch of a block that runs only when its name is used. */
  function unitIn(body, from, to, name) {
    const unit = { facts, refs: [] }
    facts.all.push(unit)
    if (!ranges.has(body)) ranges.set(body, [])
    ranges.get(body).push({ from, to, unit })
    declares(body, name)
    return unit
  }
  function declares(body, at) {
    if (!declared.has(body)) declared.set(body, new Set())
    declared.get(body).add(at)
  }
  /** The braces of the function or class that starts at one token. */
  function braces(body, i) {
    for (let j = i + 1; j < Math.min(body.length, i + 60); j++) {
      if (body[j] === ';') return -1
      if (body[j]?.open !== '{') continue
      if (body[i] === 'class' ? !['>', ','].includes(body[j + 1]) : jsBlock(body, j).kind === 'function') return j
    }
    return -1
  }
  /** Whether an expression is a function or a class, which does nothing until it is used. */
  const deferred = expr => expr.includes('=>') || ['function', 'class'].includes(expr[0] === 'async' ? expr[1] : expr[0])

  /** Give a block's own names their values before reading what is nested in it. A handler's block is read once more for its answers alone. */
  function bind(body, scope, place, again = false) {
    const late = []
    const offer = (name, unit) => { if (unit) offers.set(name, unit) }
    for (let i = 0; i < body.length; i++) {
      const word = body[i], next = body[i + 1]
      if (typeof word !== 'string' || body[i - 1] === '.') continue
      const shared = body[i - 1] === 'export' || (['async', 'default', 'abstract'].includes(body[i - 1]) && [body[i - 2], body[i - 3]].includes('export'))
      if (word === 'import' && next?.open !== '(' && next !== '.') { if (!again) bindImport(body, i, scope, place) }
      else if (word === 'export' && next?.open === '{') {
        const spec = body[i + 2] === 'from' ? body[i + 3]?.literal : undefined
        late.push([pattern(next, 'as'), spec])
      } else if (word === 'export' && next === '*') {
        const spec = body.slice(i + 2, i + 5).find(token => token?.literal !== undefined)?.literal
        late.push([body[i + 2] === 'as' ? [['*', body[i + 3]]] : undefined, spec])
      } else if (word === 'export' && next === 'default') {
        const stop = end(body, i + 2)
        const expr = body.slice(i + 2, stop)
        exports.set('default', value(expr, scope))
        if (expr.length === 1 && isName(expr[0])) {
          declares(body, i + 2)
          late.push([[[expr[0], 'default']]])
        } else if (deferred(expr) && !again) {
          const heading = expr[0] === 'async' ? i + 3 : i + 2
          const close = ['function', 'class'].includes(body[heading]) ? braces(body, heading) : -1
          if (!isName(body[heading + 1]) || body[heading + 1] === 'extends' || close === -1) offer('default', unitIn(body, i + 2, close === -1 ? stop : close + 1, -1))
        }
      } else if ((word === 'module' && next === '.' && body[i + 2] === 'exports' && body[i + 3] === '=') || (word === 'exports' && next === '.' && body[i + 3] === '=')) {
        const stop = end(body, i + 4)
        const expr = body.slice(i + 4, stop)
        const data = value(expr, scope)
        if (word === 'exports') exports.set(body[i + 2], data)
        else if (probeObject(data)) for (const [name, item] of Object.entries(data)) exports.set(name, item)
        if (again) continue
        const name = word === 'exports' ? body[i + 2] : 'default'
        if (expr.length === 1 && isName(expr[0])) {
          declares(body, i + 4)
          late.push([[[expr[0], name]]])
        } else if (expr.length === 1 && expr[0]?.open === '{') {
          lists.add(expr[0].items)
          late.push([sourceParts(expr[0].items).filter(part => isName(part[0]) && (part.length === 1 || part.length === 3 && part[1] === ':' && isName(part[2]))).map(part => [part.at(-1), part[0]])])
        } else if (deferred(expr)) offer(name, unitIn(body, i + 4, stop, -1))
      } else if (['function', 'class'].includes(word) && isName(next === '*' ? body[i + 2] : next) && next !== 'extends') {
        const at = next === '*' ? i + 2 : i + 1
        const name = body[at]
        scope.vars.set(name, UNKNOWN)
        const close = braces(body, i)
        if (close === -1) continue
        if (word === 'function') functions.set(name, body[close])
        const parent = word === 'class' && body.slice(at, close).includes('extends') ? body.slice(at, close).filter((token, j, all) => isName(token) && j > all.indexOf('extends')) : []
        if (parent.some(name => constructors.has(name))) {
          constructors.add(name)
          subclass = true
        }
        if (again) continue
        const unit = unitIn(body, i, close + 1, at)
        scope.units.set(name, unit)
        if (shared) offer(name, unit)
        if (body[i - 1] === 'default' || body[i - 2] === 'default') offer('default', unit)
      } else if (['const', 'let', 'var'].includes(word) && (typeof next === 'string' && /^[\w$]/.test(next) && next !== 'as' || next?.open)) {
        for (let at = i + 1; at < body.length;) {
          let equals = at + 1
          for (let depth = 0; equals < body.length && !['=', ';', 'of', 'in'].includes(body[equals]) && (depth > 0 || body[equals] !== ',') && !starts(body, equals); equals++) {
            depth += body[equals] === '<' ? 1 : body[equals] === '>' ? -1 : 0
          }
          const has = body[equals] === '='
          const stop = has ? end(body, equals + 1) : equals
          const expr = has ? body.slice(equals + 1, stop) : []
          const name = body[at]
          const call = expr[0] === 'await' ? expr.slice(1) : expr
          const spec = moduleCall(call)
          const from = imported(spec) ? load(spec) : undefined
          if (name?.open === '{') {
            for (const [key, local] of pattern(name, ':')) {
              if (typeof local !== 'string') continue
              scope.vars.set(local, from?.names.get(key) ?? UNKNOWN)
              if (from) {
                scope.units.set(local, { facts: from, name: key })
                if (from.servers.has(key)) servers.set(local, undefined)
              } else if (typeof spec === 'string') outside.set(local, spec)
              else madeBy(local, call)
              if (typeof spec === 'string' && ['registerAppTool', 'registerAppResource'].includes(key)) (key === 'registerAppTool' ? appCalls : appResources).add(local)
            }
          } else if (isName(name)) {
            const v = from ? everything(from) : word === 'const' && has && !changed.has(name) ? value(expr, scope) : UNKNOWN
            scope.vars.set(name, v)
            if (shared) exports.set(name, v)
            const arrow = expr.indexOf('=>')
            if (arrow !== -1 && expr[arrow + 1]?.open === '{') functions.set(name, expr[arrow + 1])
            if (from) scope.units.set(name, { facts: from, name: '*' })
            else if (typeof spec === 'string') outside.set(name, spec)
            else if (deferred(expr)) {
              if (!again) {
                const unit = unitIn(body, equals + 1, stop, at)
                scope.units.set(name, unit)
                if (shared) offer(name, unit)
              }
            } else madeBy(name, call)
          }
          if (body[stop] !== ',') break
          at = stop + 1
        }
      }
    }
    for (const [names, spec] of late) {
      const from = imported(spec) ? again ? load(spec) : follow(spec, place) : undefined
      if (alias(spec) && !again) say.claim('lost', place, spec)
      if (!names) {
        if (from) facts.stars.push(from)
        for (const [name, item] of from?.names ?? []) { if (name !== 'default' && !exports.has(name)) exports.set(name, item) }
      } else {
        for (const [name, other] of names) {
          exports.set(other, (spec === undefined ? lookup(name, scope) : from?.names.get(name)) ?? UNKNOWN)
          if (servers.get(name) && spec === undefined) servers.set(other, servers.get(name))
          if (!again) offer(other, spec === undefined ? unitOf(name, scope) : from && { facts: from, name })
        }
      }
    }
  }

  /** Note the call that made a name's value. */
  function madeBy(name, expr) {
    const call = expr[0] === 'new' ? expr.slice(1) : expr
    const group = call.findIndex(token => token?.open === '(')
    if (group > 0 && isName(call[0])) makers.set(name, { root: call[0], name: call.slice(0, group).findLast(isName), listens: call.includes('listen') })
  }
  /** Whose code a name comes from: the author's own ('here'), a package, a web server that is not an MCP one, or not known. */
  function origin(name, scope, depth = 0) {
    if (name === undefined || depth > 5) return
    if (unitOf(name, scope)) return 'here'
    const made = makers.get(name)
    if (made?.listens) return 'web'
    const spec = outside.get(name)
    if (spec !== undefined) return /^(?:node:)?(?:https?|http2|net|tls)$|^(?:express|hono|fastify|koa|polka|ws)(?:\/|$)/.test(spec) ? 'web' : 'package'
    if (made && ['Bun', 'Deno'].includes(made.root)) return 'web'
    if (made && (constructors.has(made.name) || onlyRuns(made.name))) return
    return made && made.root !== name ? origin(made.root, scope, depth + 1) : undefined
  }

  /** The literal a handler answers with, also through a call such as done({ ... }). Undefined for an error. */
  function answer(expr, scope) {
    let result = value(expr, scope)
    if (!probeObject(result) && expr.at(-1)?.open === '(') {
      for (const part of sourceParts(expr.at(-1).items)) {
        const given = part.length > 1 && part.at(-1)?.open === '(' ? answer(part, scope) : value(part, scope)
        if (probeObject(given)) result = given
      }
    }
    if (!probeObject(result)) return UNKNOWN
    if (result.result !== undefined) return result.result
    return result.error === undefined ? result : undefined
  }
  /**
   * What a stretch of a handler returns, apart from what the functions inside
   * it return. Each answer says whether the handler always gives it.
   */
  function results(body, from, to, scope, out = [], sure = true) {
    for (let i = from; i < to; i++) {
      const word = body[i]
      const at = word === 'return' ? i + 1 : word === 'result' && body[i + 1] === '=' ? i + 2 : -1
      if (at !== -1) {
        const stop = end(body, at, to)
        const before = body[i - 1] === '.' ? i - 3 : i - 1
        const always = sure && (i === from || body[before] !== 'else' && !(body[before]?.open === '(' && ['if', 'for', 'while'].includes(body[before - 1])))
        out.push([answer(body.slice(at, stop), scope), always])
        i = Math.max(i, stop - 1)
      } else if (word?.open === '{') {
        const { kind } = jsBlock(body, i)
        if (!['function', 'class'].includes(kind)) block(word.items, scope, out, sure && kind !== 'condition')
      }
    }
    return out
  }
  function block(body, parent, out = [], sure = true) {
    const scope = inner(parent)
    bind(body, scope, undefined, true)
    return results(body, 0, body.length, scope, out, sure)
  }
  // An answer counts whenever its handler is part of the server.
  function respond(method, answers, unit) {
    if (!answers.length) say.open({ unit, sure: true })
    for (const [result, sure] of answers) if (result !== undefined) say.response(method, result, { unit, sure })
  }
  /** What a function given as a value answers with. */
  function returned(expr, scope) {
    const arrow = expr.indexOf('=>')
    const last = expr.at(-1)
    if (arrow !== -1 && expr[arrow + 1]?.open !== '{') return [[answer(expr.slice(arrow + 1), scope), true]]
    if (last?.open === '{' && (arrow !== -1 || expr.includes('function') || expr[0]?.open === '(')) return block(last.items, scope)
    return expr.length === 1 && functions.has(last) ? block(functions.get(last).items, scope) : []
  }
  const known = token => CATALOG_METHODS.has(token?.literal) ? token.literal : undefined
  function schemaMethod(expr, scope) {
    const name = expr.at(-1)
    if (expr[0]?.literal !== undefined) return expr[0].literal
    const schema = typeof name === 'string' && /^(\w+)RequestSchema$/.exec(name)?.[1]
    return schema ? { ListTools: 'tools/list', Initialize: 'initialize', Discover: 'server/discover', ServerDiscover: 'server/discover' }[schema] ?? '' : property(value(expr, scope), 'method')
  }

  /** Where the arguments of a call are, also after types as in new Server<Request>(...). */
  function argumentsAt(body, i) {
    if (body[i + 1]?.open === '(') return i + 1
    if (body[i + 1] !== '<') return -1
    for (let j = i + 1, depth = 0; j < Math.min(body.length, i + 60); j++) {
      depth += body[j] === '<' ? 1 : body[j] === '>' ? -1 : 0
      if (!depth) return body[j + 1]?.open === '(' ? j + 1 : -1
    }
    return -1
  }
  /** The name something is called on, as in server?.registerTool or this.server!.registerTool. */
  function receiverOf(body, i) {
    let at = i - 2
    while (['?', '!'].includes(body[at])) at--
    return body[at]
  }
  /** The call that a pair of parentheses belongs to. Undefined when they group something or list parameters. */
  function callOf(body, i) {
    let at = i - 1
    if (body[at] === '>') {
      for (let depth = 0; at >= 0; at--) {
        depth += body[at] === '>' ? 1 : body[at] === '<' ? -1 : 0
        if (!depth) break
      }
      at--
    }
    if (body[at]?.open === '(' || body[at]?.open === '[') return {}
    if (!isName(body[at]) || ['if', 'while', 'for', 'switch', 'catch', 'with', 'return', 'await', 'typeof', 'case', 'async', 'function', 'in', 'of', 'else', 'yield', 'void'].includes(body[at]) && body[at - 1] !== '.') return
    if (body[i + 1]?.open === '{' || body[at - 1] === 'function' || body[at - 2] === 'function') return
    const name = body[at]
    let steps = 0
    while (body[at - 1] === '.') {
      at -= 2
      while (['?', '!'].includes(body[at])) at--
      while (body[at]?.open) at--
      if (body[at + 1]?.open && !isName(body[at])) return { name, member: true }
      steps++
    }
    return { name, root: body[at], member: steps > 0, near: steps < 2 }
  }
  /** Whether a call that is given the server leaves what it supports as it is, or is the author's own code, which is read. */
  function harmless({ name, root, member, near }, scope) {
    if (name === undefined) return false
    if (constructors.has(name) || onlyRuns(name) || appCalls.has(name) || appResources.has(name) || ['console', 'JSON', 'super'].includes(root)) return true
    const from = origin(root, scope)
    if (from === 'package') return false
    return from !== undefined || (root === 'this' && near) || (member && KEEPS.has(name))
  }
  const isServer = name => servers.has(name)
  /** Whether a name here is the server itself, on its way into a call. */
  function passes(body, i, scope) {
    const name = body[i], next = body[i + 1]
    const on = body[i - 1] === '.' ? receiverOf(body, i) : undefined
    if (!isServer(name) || (on !== undefined && on !== 'this' && !(name === 'server' && isServer(on)))) return false
    if (['.', '=', ':', '=>'].includes(next) || next?.open || (['?', '!'].includes(next) && body[i + 2] === '.')) return false
    return servers.get(name) !== undefined || origin(name, scope) !== 'web'
  }

  function visit(body, parent, { unit, cond = 0, names = [], call }) {
    const scope = inner(parent, names)
    bind(body, scope, { unit, at: cond })
    const own = ranges.get(body)?.sort((a, b) => a.from - b.from) ?? []
    let part = 0
    // `some` marks the rest of a statement that runs only in some cases, and `hold` where the one after a bare `if` starts.
    let some = false, hold = -1
    // What follows a return in only some cases runs in the others, unless the server itself starts there.
    let early = 0, leaving = false, left = false
    const leaves = i => { left = true; if (!startsServer(body.slice(i))) leaving = true }
    for (let i = 0; i < body.length; i++) {
      const word = body[i], next = body[i + 1]
      const fresh = starts(body, i)
      if (leaving && (body[i - 1] === ';' || body[i - 1]?.open === '{' || fresh)) { early = 1; leaving = false }
      if (i === hold) some = true
      else if ([';', ',', '=', 'return', '=>'].includes(word) || fresh) some = false
      if (word === 'return' && i === hold) leaves(i + 1)
      else if (word === 'return') left = true
      if (['&&', '||', '??'].includes(word) || (word === '?' && next !== '.' && next !== ':')) some = true
      while (part < own.length && own[part].to <= i) part++
      const range = own[part]?.from <= i ? own[part] : undefined
      const holder = range?.unit ?? unit
      const here = (range ? 0 : cond + early) + (some ? 1 : 0)
      const place = { unit: holder, at: here }
      if (['if', 'while', 'for'].includes(word)) {
        const after = i + (next === 'await' ? 3 : 2)
        if (body[after - 1]?.open === '(' && body[after]?.open !== '{') hold = after
      } else if (word === 'else' && next !== 'if' && next?.open !== '{') hold = i + 1

      // Lists of names to import and export say nothing about what is used.
      if (word === 'import' && next?.open !== '(' && next !== '.') {
        while (i + 1 < body.length && body[i]?.literal === undefined && body[i] !== ';') i++
        continue
      }
      if (word === 'export' && (next?.open === '{' || next === '*')) {
        i++
        if (next === '*' || body[i + 1] === 'from') while (i + 1 < body.length && body[i]?.literal === undefined && body[i] !== ';') i++
        continue
      }
      if (word?.literal !== undefined) {
        say.text(word.parts?.[0] ?? word.literal, { unit: holder, sure: true })
        word.parts?.forEach((inside, j) => { if (j % 2) visit(inside, scope, { unit: holder, cond: here }) })
        continue
      }
      if (word?.open === '{') {
        const { kind, params } = jsBlock(body, i)
        for (const param of params ? sourceParts(params.items) : []) {
          const colon = param.indexOf(':')
          if (colon > 0 && constructors.has(param.at(-1))) servers.set(param[0], undefined)
        }
        const returns = visit(word.items, scope, { unit: holder, cond: here + (kind === 'condition' ? 1 : 0), names: kind === 'function' ? parameters(params) : [], call: kind === 'plain' ? call : undefined })
        if (returns && !range && ['condition', 'plain'].includes(kind)) leaves(i + 1)
        if (body[i - 2] === 'switch' && body[i - 1]?.items?.at(-1) === 'method') dispatch(word.items, scope, holder)
        // A table of handlers has a method's name for each key.
        for (let j = 0; j < word.items.length; j++) {
          const method = known(word.items[j])
          if (!method) continue
          if (word.items[j + 1] === ':') {
            const handler = word.items.slice(j + 2, end(word.items, j + 2))
            if (handler.includes('=>') || handler.includes('function')) respond(method, returned(handler, scope), holder)
          } else if (word.items[j + 1]?.open === '(' && word.items[j + 2]?.open === '{') respond(method, block(word.items[j + 2].items, scope), holder)
        }
        continue
      }
      if (word?.open) {
        const outer = word.open !== '(' ? call : next === '=>' ? undefined : callOf(body, i) ?? (isName(body[i - 1]) ? undefined : call)
        visit(word.items, scope, { unit: holder, cond: here, call: outer })
        continue
      }
      if (!isName(word)) continue
      if (body[i - 1] !== '.' && !declared.get(body)?.has(i) && !(lists.has(body) && [undefined, ',', ':'].includes(body[i - 1]) && [undefined, ','].includes(next))) {
        const used = unitOf(word, scope)
        if (used?.name === '*') holder.refs.push({ at: here, facts: used.facts, name: next === '.' && isName(body[i + 2]) ? body[i + 2] : '*' })
        else if (used) holder.refs.push(used.refs ? { at: here, unit: used } : { at: here, facts: used.facts, name: used.name })
      }
      if (word === 'resourceUri') say.claim('names', { unit: holder, sure: true }, 'apps')
      if (call && passes(body, i, scope) && !harmless(call, scope)) say.open(place)
      // A literal declaration followed by mutation is only partial evidence.
      if (['extensions', 'capabilities', 'tools'].includes(word) &&
          (body[i - 1] === '.' && next === '=' || next?.open === '[' && body[i + 2] === '=' ||
            next === '.' && (body[i + 3] === '=' || ['push', 'splice'].includes(body[i + 2])))) say.open(place)
      if (word === 'if' && next?.open === '(') {
        const test = next.items
        const method = ['===', '=='].includes(test.at(-2)) && test.at(-3) === 'method' ? known(test.at(-1)) :
          ['===', '=='].includes(test[1]) && test.at(-1) === 'method' ? known(test[0]) : undefined
        const then = body[i + 2]?.open === '{' ? body[i + 2].items : body.slice(i + 2, end(body, i + 2))
        // A branch that neither calls nor returns anything, such as era = 'legacy', gives no answer.
        const answers = then.some(token => token === 'return' || token?.open)
        if (method && answers && test.some(token => ['&&', '||', '?'].includes(token))) say.open(place)
        else if (method && answers) respond(method, body[i + 2]?.open === '{' ? block(then, scope) : results(body, i + 2, end(body, i + 2), scope), holder)
      }
      const registers = ['registerCapabilities', 'registerTool'].includes(word)
      const at = argumentsAt(body, i)
      if (at === -1) {
        // server.registerTool.bind(server) and const { registerTool } = server add tools this does not follow.
        if (registers && (body[i - 1] === '.' || lookup(word, scope) === UNKNOWN && !unitOf(word, scope) && [undefined, ',', ':'].includes(next))) say.open(place)
        continue
      }
      const args = sourceParts(body[at].items)
      if (['import', 'require'].includes(word) && body[i - 1] !== '.') {
        const spec = args[0]?.length === 1 ? args[0][0]?.literal : undefined
        if (typeof spec !== 'string') say.open(place)
        else if (imported(spec)) follow(spec, place)
        else if (alias(spec)) say.claim('lost', place, spec)
        continue
      }
      if (word === 'assign' && ['capabilities', 'extensions'].includes(args[0]?.at(-1))) say.open(place)
      if (word === 'setRequestHandler') {
        const method = schemaMethod(args[0] ?? [], scope)
        say.claim('server', place)
        if (CATALOG_METHODS.has(method)) respond(method, returned(args[1] ?? [], scope), holder)
        else if (typeof method !== 'string') say.open(place)
        continue
      }
      // Whenever a server exists it has the capabilities it is made with, so a condition around it changes nothing.
      const always = { unit: holder, sure: true }
      if ((body[i - 1] === 'new' && constructors.has(word)) || (word === 'super' && subclass)) {
        if (word !== 'super') {
          if (body[i - 2] === '=') {
            let from = i - 3
            while (from > 0 && from > i - 12 && !body.breaks.has(from) && typeof body[from - 1] === 'string' && body[from - 1] !== ';') from--
            const target = body.slice(from, i - 2)
            const colon = target.indexOf(':')
            servers.set(target.at(colon > 0 ? colon - 1 : -1), place)
          }
          say.claim('made', place)
          if (call && !harmless(call, scope)) say.open(place)
        }
        const caps = args[1] && property(value(args[1], scope), 'capabilities')
        if (caps !== undefined) say.capabilities(caps, always)
        continue
      }
      if (appCalls.has(word)) {
        const passed = args.map(arg => arg.at(-1)).find(isServer)
        say.tool(value(args[2] ?? [], scope), { ...place, from: servers.get(passed) }, true)
        continue
      }
      // A package's function can take the same settings and make the server itself.
      if (body[i - 1] !== '.' && origin(word, scope) === 'package' && /mcp|server|handler/i.test(word) && !/client/i.test(word)) {
        for (const arg of args) {
          if (arg.length !== 1 || arg[0]?.open !== '{') continue
          const caps = property(value(arg, scope), 'capabilities')
          if (caps !== undefined) say.capabilities(caps, always)
        }
      }
      if (!registers && !['tool', 'addTool'].includes(word)) continue
      // A class can define a method of this name.
      if (body[at + 1]?.open === '{' && body[i - 1] !== '.') continue
      if (body[i - 1] !== '.') {
        if (registers && !unitOf(word, scope)) say.open(place)
        continue
      }
      const receiver = receiverOf(body, i)
      if (/client/i.test(isName(receiver) ? makers.get(receiver)?.name ?? receiver : '')) continue
      const sure = isServer(receiver) || (isName(receiver) && /server$/i.test(receiver))
      if (origin(receiver, scope) === 'package') say.open(place)
      const spot = { ...place, from: servers.get(receiver) }
      if (word === 'registerCapabilities') say.capabilities(value(args[0] ?? [], scope), spot)
      else if (word === 'registerTool') say.tool(value(args[1] ?? [], scope), spot)
      else if (word === 'tool') {
        if (sure || (args.length > 1 && typeof args[0][0]?.literal === 'string')) say.tool({}, spot)
      } else if (sure) say.tool(value(args[0] ?? [], scope), spot)
      else say.open(place)
    }
    return left
  }
  function dispatch(body, scope, unit) {
    for (let i = 0; i < body.length; i++) {
      const method = body[i] === 'case' && body[i + 2] === ':' && known(body[i + 1])
      if (!method) continue
      // Cases without a body of their own share the next one's.
      let from = i + 3
      while (body[from] === 'case') from = body.indexOf(':', from) + 1 || body.length
      let to = from
      while (to < body.length && body[to] !== 'case' && !(body[to] === 'default' && body[to + 1] === ':')) to++
      const own = inner(scope)
      bind(body, own, undefined, true)
      respond(method, results(body, from, to, own), unit)
    }
  }
  visit(tokens, undefined, { unit: facts.top })
}

/** What a pair of braces belongs to. A condition's block runs only in some cases. */
function jsBlock(body, i) {
  const before = body[i - 1]
  const nearest = from => {
    for (let j = from; j >= 0 && j > from - 40 && ![';', '='].includes(body[j]); j--) if (body[j]?.open === '(') return body[j]
    return typeof body[from] === 'string' ? { items: [body[from]] } : undefined
  }
  if (before === '=>') return { kind: 'function', params: nearest(i - 2) }
  if (['else', 'catch'].includes(before)) return { kind: 'condition' }
  if (before?.open === '(') {
    const head = body[i - 2] === 'await' ? body[i - 3] : body[i - 2]
    return ['if', 'for', 'while', 'switch', 'catch', 'with'].includes(head) ? { kind: 'condition' } : { kind: 'function', params: before }
  }
  // A return type or a class heading can stand before the braces.
  for (let j = i - 1, depth = 0; j >= 0 && j > i - 40; j--) {
    const token = body[j]
    depth += token === '>' ? 1 : token === '<' ? -1 : 0
    if ([';', '=', '=>', 'return'].includes(token) || (token === ',' && !depth) || token?.open === '{') break
    if (token === 'class') return { kind: 'class' }
    if (token === ':' && j < i - 1 && body[j - 1]?.open === '(') return { kind: 'function', params: body[j - 1] }
  }
  return { kind: 'plain' }
}

const PY_BLOCKS = ['if', 'elif', 'else', 'for', 'while', 'with', 'try', 'except', 'finally', 'class', 'def', 'match', 'case']

/** The statements of a Python file, each with the tokens of its own line and the statements indented under it. */
function pyStatements(text) {
  const words = /[ \t\f]+|\\\r?\n|#[^\r\n]*|\r?\n|\w+|\*\*|:=|->|\.\.\.|[-+*\/|&^%@=!<>]=|[^]/gy
  let at = text.startsWith('\ufeff') ? 1 : 0
  let remaining = 400000
  function string(prefix, quote) {
    const triple = text.startsWith(quote + quote, at)
    if (triple) at += 2
    const close = triple ? quote.repeat(3) : quote
    const start = at
    let escaped = false
    while (!text.startsWith(close, at)) {
      if (at >= text.length || (!triple && text[at] === '\n')) throw Error('Unterminated string')
      if (text[at] === '\\') { escaped = true; at++ }
      at++
    }
    const body = text.slice(start, at)
    at += close.length
    if (escaped && !/r/i.test(prefix)) return { literal: UNKNOWN }
    if (!/f/i.test(prefix) || !/[{}]/.test(body)) return { literal: body }
    const parts = body.split(/\{([A-Za-z_][\w.]*)\}/)
    if (parts.some((part, i) => !(i % 2) && /[{}]/.test(part))) return { literal: UNKNOWN }
    return { literal: UNKNOWN, parts: parts.map((part, i) => i % 2 ? part.split(/(\.)/) : part) }
  }
  // A token, '\n' at the end of a line, null for space and comments, or undefined at the end of the file.
  function token(depth) {
    if (at >= text.length) return
    words.lastIndex = at
    const word = words.exec(text)[0]
    at += word.length
    if (--remaining < 0 || depth > 80) throw Error('Complex source')
    if (/^\r?\n$/.test(word)) return '\n'
    if (/^(?:[ \t\f]|\\\r?\n|#)/.test(word)) return null
    if (word === '"' || word === "'") return string('', word)
    if (/^(?:[rbuft]|br|rb|fr|rf|tr|rt)$/i.test(word) && /["']/.test(text[at] ?? '')) return string(word, text[at++])
    if (!CLOSING.has(word)) return word
    const items = []
    for (;;) {
      const next = token(depth + 1)
      if (next === undefined) throw Error('Unbalanced source')
      if (next === CLOSING.get(word)) return { open: word, items }
      if (next !== null && next !== '\n') items.push(next)
    }
  }
  const root = []
  const stack = [{ indent: -1, body: root }]
  let tokens = [], indent
  function finish() {
    if (!tokens.length) return
    while (stack.at(-1).indent >= indent) stack.pop()
    const statement = { tokens, body: [] }
    stack.at(-1).body.push(statement)
    const colon = tokens.indexOf(':')
    if (PY_BLOCKS.includes(tokens[0] === 'async' ? tokens[1] : tokens[0]) && colon !== -1) {
      // The block can also stand on the line itself.
      if (colon < tokens.length - 1) statement.body.push({ tokens: tokens.slice(colon + 1), body: [] })
      statement.tokens = tokens.slice(0, colon)
      stack.push({ indent, body: statement.body })
    }
    tokens = []
  }
  for (;;) {
    if (!tokens.length && indent === undefined) indent = /[ \t\f]*/y.exec(text.slice(at, at + 400))[0].replaceAll('\t', '        ').length
    const next = token(0)
    if (next === undefined || next === '\n') {
      finish()
      indent = undefined
      if (next === undefined) return root
    } else if (next === ';') finish()
    else if (next !== null) tokens.push(next)
  }
}

/** A name that comes from a module outside the files that are read. */
class PyName {
  constructor(module, name) { Object.assign(this, { module, name }) }
}
/** A class whose `identifier` names the extension it adds. */
class PyExtension {
  constructor(family) { this.family = family }
}

const PY_SERVERS = ['FastMCP', 'MCPServer', 'Server', 'FastMCPApp']
/** The extension a class of FastMCP or the MCP SDK adds to a server. */
function pyFamily({ module, name }) {
  if (!/^(?:fast)?mcp(?:[._]|$)/.test(module)) return
  if (name === 'EventsExtension') return 'events'
  if (name === 'TasksExtension') return 'tasks'
  if (/(?:^|[._])skills(?:[._]|$)/.test(module) && ['Skills', 'SkillsExtension', 'SkillCatalogProvider', 'SkillsDirectoryProvider'].includes(name)) return 'skills'
}

/** A function, a class or a module of the author's own, which is read by itself. */
const OWN = Symbol('own code')
const PY_BUILT_IN = new Set(['print', 'isinstance', 'type', 'id', 'len', 'str', 'repr', 'hasattr', 'getattr', 'super', 'vars', 'dir'])

/** Read one Python module into its facts. `load` returns the facts of a module it names. */
function pyModule(text, facts, load) {
  const say = sourceEvidence(facts)
  const { names: globals, units: offers, servers } = facts
  for (const name of ['mcp', 'server']) servers.set(name, undefined)
  const apps = new Set()
  const bodies = new Map()
  let budget = 400000

  const nested = (parent, vars = new Map(), units = new Map()) => ({ vars, units, parent })
  function lookup(name, scope) {
    for (let at = scope; at; at = at.parent) if (at.vars.has(name)) return at.vars.get(name)
  }
  function unitOf(name, scope) {
    for (let at = scope; at; at = at.parent) {
      if (at.units.has(name)) return at.units.get(name)
      if (at.vars.has(name)) return
    }
  }
  /** What a dotted name stands for: a value, or a name in a module that is not read. */
  function resolve(chain, scope) {
    let found = lookup(chain[0], scope)
    for (const name of chain.slice(1)) {
      if (found instanceof Map) found = found.get(name)
      else if (found instanceof PyName) found = new PyName([found.module, found.name].filter(Boolean).join('.'), name)
      else return found === OWN ? OWN : undefined
    }
    return found
  }
  const plain = found => found === undefined || found instanceof PyName || found instanceof PyExtension || found instanceof Map || found === OWN ? UNKNOWN : found
  const camel = name => name.replace(/(?<=\w)_([a-z])/g, (_, letter) => letter.toUpperCase())
  /** The values a call names. Undefined when a value spread into the call is not known. */
  function named(items, scope) {
    const out = Object.create(null)
    for (const part of sourceParts(items)) {
      if (part[0] === '**') {
        const extra = value(part.slice(1), scope)
        if (!probeObject(extra) || extra[UNKNOWN]) out[UNKNOWN] = true
        else Object.assign(out, extra)
      } else if (part[1] === '=') out[part[0]] = value(part.slice(2), scope)
    }
    return out
  }
  const constructed = fields => Object.assign(Object.create(null), Object.fromEntries(Object.entries(fields).map(([name, item]) => [camel(name), item])), fields[UNKNOWN] && { [UNKNOWN]: true })
  function value(expr, scope) {
    if ((budget -= expr.length + 1) < 0) throw Error('Complex expression')
    const [first] = expr
    if (expr.length > 1) {
      if (expr.every(token => token?.literal !== undefined)) return joined(expr.map(token => value([token], scope)))
      if (['if', 'and', 'or', 'for', 'lambda', 'not', 'await'].some(word => expr.includes(word))) return UNKNOWN
      const plus = expr.indexOf('+')
      if (plus > 0) {
        const a = value(expr.slice(0, plus), scope), b = value(expr.slice(plus + 1), scope)
        return Array.isArray(a) && Array.isArray(b) ? [...a, ...b] : joined([a, b])
      }
      const bar = expr.indexOf('|')
      if (bar > 0) {
        const a = value(expr.slice(0, bar), scope), b = value(expr.slice(bar + 1), scope)
        return probeObject(a) && probeObject(b) && !b[UNKNOWN] ? Object.assign(Object.create(null), a, b) : UNKNOWN
      }
      const call = expr.at(-1)?.open === '(' ? expr.at(-1) : undefined
      const path = (call ? expr.slice(0, -1) : expr).filter((_, i) => !(i % 2))
      if (!path.every(name => typeof name === 'string' && /^\w+$/.test(name)) || expr.some((token, i) => i % 2 && token !== '.' && token !== call)) return UNKNOWN
      if (!call) return plain(resolve(path, scope))
      const target = resolve(path, scope)
      const family = target instanceof PyExtension ? target.family : target instanceof PyName ? pyFamily(target) : undefined
      if (family) return new PyExtension(family)
      return path.at(-1) === 'dict' || /(?:Capability|Capabilities|Config|Meta|UI)$/.test(path.at(-1)) ? constructed(named(call.items, scope)) : UNKNOWN
    }
    if (first?.parts) return joined(first.parts.map((part, i) => i % 2 ? value(part, scope) : part))
    if (first?.literal !== undefined) return first.literal
    if (first === 'True' || first === 'False') return first === 'True'
    if (first === 'None') return undefined
    if (first?.open === '[' || first?.open === '(') {
      const parts = sourceParts(first.items)
      if (first.open === '(' && parts.length === 1 && !first.items.includes(',')) return value(parts[0], scope)
      return parts.flatMap(part => {
        if (part[0] !== '*') return [value(part, scope)]
        const spread = value(part.slice(1), scope)
        return Array.isArray(spread) ? spread : [UNKNOWN]
      })
    }
    if (first?.open !== '{') return typeof first === 'string' ? plain(lookup(first, scope)) : UNKNOWN
    const obj = Object.create(null)
    for (const part of sourceParts(first.items)) {
      if (part[0] === '**') {
        const extra = value(part.slice(1), scope)
        if (probeObject(extra) && !extra[UNKNOWN]) {
          Object.assign(obj, extra)
          continue
        }
      } else {
        const colon = part.indexOf(':')
        const key = colon > 0 ? value(part.slice(0, colon), scope) : UNKNOWN
        if (typeof key === 'string' && !part.includes('for')) {
          obj[key] = value(part.slice(colon + 1), scope)
          continue
        }
      }
      // A later spread or computed key can replace any earlier one.
      for (const name of Object.keys(obj)) delete obj[name]
      obj[UNKNOWN] = true
    }
    return obj
  }
  const joined = parts => parts.every(part => typeof part === 'string') ? parts.join('') : UNKNOWN

  function follow(level, name, place, optional) {
    const from = load(level, name, place, optional)
    if (from) place.unit.refs.push({ at: place.at, load: from })
    return from
  }
  function bindImport(tokens, scope, place) {
    const from = tokens[0] === 'from'
    const at = from ? tokens.indexOf('import') : 0
    if (at === -1) return
    const list = tokens[at + 1]?.open === '(' ? tokens[at + 1].items : tokens.slice(at + 1)
    if (!from) {
      for (const part of sourceParts(list)) {
        const as = part.indexOf('as')
        const module = (as === -1 ? part : part.slice(0, as)).join('')
        const found = follow(0, module, place)
        const name = as === -1 ? part[0] : part[as + 1]
        scope.vars.set(name, !found ? new PyName(as === -1 ? part[0] : module) : as === -1 && module !== part[0] ? OWN : found.names)
        if (found) scope.units.set(name, { facts: found, name: '*' })
      }
      return
    }
    const source = tokens.slice(1, at).join('')
    const level = /^\.*/.exec(source)[0].length
    const module = source.slice(level)
    const found = follow(level, module, place)
    for (const part of sourceParts(list)) {
      const [name, , alias = name] = part
      if (name === '*') {
        for (const [key, item] of found?.names ?? []) {
          scope.vars.set(key, item)
          scope.units.set(key, { facts: found, name: key })
        }
      } else if (found?.names.has(name)) {
        scope.vars.set(alias, found.names.get(name))
        scope.units.set(alias, { facts: found, name })
        if (found.servers.has(name)) servers.set(alias, undefined)
      } else {
        const inside = follow(level, (module && module + '.') + name, place, true)
        scope.vars.set(alias, inside?.names ?? (found || level ? undefined : new PyName(module, name)))
        if (inside) scope.units.set(alias, { facts: inside, name: '*' })
      }
    }
  }

  /** Give a block's own names their values before reading what is nested in it. */
  function bind(statements, scope, place, member) {
    // A function or a class does nothing until its name is used. A decorator uses it at once.
    const unit = (statement, name, i) => {
      if (member) return
      const own = { facts, refs: [] }
      facts.all.push(own)
      bodies.set(statement, own)
      scope.units.set(name, own)
      if (scope.vars === globals) offers.set(name, own)
      if (statements[i - 1]?.tokens[0] === '@') place.unit.refs.push({ at: place.at, unit: own })
    }
    for (const [i, statement] of statements.entries()) {
      const { tokens, body } = statement
      const [first, second] = tokens
      if (first === 'from' || first === 'import') bindImport(tokens, scope, place)
      else if (first === 'class') {
        const inner = nested(scope)
        bind(body.filter(({ tokens }) => ['=', ':'].includes(tokens[1])), inner, place, true)
        const id = inner.vars.get('identifier')
        const family = typeof id === 'string' ? DETECTABLE.find(name => name !== 'apps' && id === 'io.modelcontextprotocol/' + name) : undefined
        scope.vars.set(second, family ? new PyExtension(family) : OWN)
        unit(statement, second, i)
      } else if (first === 'def' || first === 'async' && second === 'def') {
        const name = first === 'def' ? second : tokens[2]
        scope.vars.set(name, OWN)
        unit(statement, name, i)
      } else if (typeof first === 'string' && /^\w+$/.test(first)) {
        const equals = tokens.indexOf('=')
        if (equals === 1 || (second === ':' && equals > 1)) {
          // A name given a second value has no one value.
          const expr = tokens.slice(equals + 1)
          const made = expr.length > 1 && expr.at(-1)?.open === '(' && expr.slice(0, -1).every(token => typeof token === 'string') &&
            resolve(expr.slice(0, -1).filter(token => token !== '.'), scope) === OWN
          scope.vars.set(first, scope.vars.has(first) ? undefined : made ? OWN : value(expr, scope))
        } else if (/^[^=!<>]=$/.test(second ?? '') || (second?.open === '[' && tokens.includes('=')) ||
            (second === '.' && ['update', 'append', 'extend', 'pop', 'insert', 'clear', 'setdefault', 'remove'].includes(tokens[2]))) {
          if (probeObject(lookup(first, scope)) || Array.isArray(lookup(first, scope))) scope.vars.set(first, undefined)
        }
      }
    }
  }

  /** Whether a call is given the server itself. What an inner call gets counts there. */
  const gives = items => items.some((token, i) => token?.open ? !(token.open === '(' && isName(items[i - 1])) && gives(token.items) :
    servers.has(token) && items[i - 1] !== '.' && (![undefined, ','].includes(items[i + 1]) ? items[i + 1] === '.' && items[i + 2] === '_mcp_server' : true))
  /** Whether an expression is an extension the rules know, or a server that is read. */
  function understood(expr, scope) {
    const called = expr.at(-1)?.open === '('
    const chain = (called ? expr.slice(0, -1) : expr).filter(token => token !== '.')
    if (!chain.length || !chain.every(isName)) return false
    const target = resolve(chain, scope)
    return target instanceof PyExtension || target === OWN || (target instanceof PyName && !!(pyFamily(target) || called && PY_SERVERS.includes(target.name))) || (!called && servers.has(chain[0]))
  }
  /** What a server is made with, apart from the extensions and tools its own calls show. */
  function made(items, scope, place) {
    for (const part of sourceParts(items)) {
      if (part[0] === '**') say.open(place)
      if (part[1] !== '=') continue
      const [name, , ...expr] = part
      const list = expr.length === 1 && expr[0]?.open === '[' ? sourceParts(expr[0].items) : undefined
      if (['extensions', 'providers', 'transforms'].includes(name) && expr[0]?.open !== '{' && expr[0] !== 'None' && !list?.every(entry => understood(entry, scope))) say.open(place)
      if (name === 'tools') {
        say.tool({}, place)
        if (!list) say.open(place)
      }
      if (/^on_(?:list_tools|initialize|discover|server_discover)$/.test(name)) {
        say.claim('tools', place)
        say.open(place)
      }
    }
  }

  function call(tokens, i, scope, place) {
    const { items } = tokens[i + 1]
    let from = i
    while (tokens[from - 1] === '.' && typeof tokens[from - 2] === 'string' && /^\w+$/.test(tokens[from - 2])) from -= 2
    const chain = tokens.slice(from, i + 1).filter(token => token !== '.')
    const member = tokens[i - 1] === '.'
    const name = tokens[i]
    // Charts().register(mcp) belongs to the class that is called first.
    const chained = tokens[from - 1] === '.'
    const target = chained ? tokens[from - 2]?.open === '(' && isName(tokens[from - 3]) && resolve([tokens[from - 3]], scope) === OWN ? OWN : undefined : resolve(chain, scope)
    const family = target instanceof PyExtension ? target.family : target instanceof PyName ? pyFamily(target) : undefined
    if (family) say.uses(family, place)
    const makes = target instanceof PyName && PY_SERVERS.includes(target.name) && /mcp/i.test(target.module)
    if (makes) {
      say.claim('made', place)
      if (tokens[1] === '=' || tokens[1] === ':') servers.set(tokens[0], place)
      if (target.name === 'FastMCPApp') apps.add(tokens[0])
      made(items, scope, place)
    }
    if (target instanceof PyName && /^(?:as_proxy|create_proxy|FastMCPProxy|from_openapi|from_fastapi)$/.test(target.name)) {
      say.claim('server', place)
      say.open(place)
    }
    if ((/^(?:as_proxy|from_openapi|from_fastapi|import_module)$/.test(name) && member) || name === '__import__') say.open(place)
    const on = member && !chained && servers.has(chain[0]) ? { ...place, from: servers.get(chain[0]) } : place
    if (name === 'add_extension') {
      if (!understood(items, scope)) say.open(place)
    } else if (on !== place && ['mount', 'import_server', 'add_provider', 'add_transform'].includes(name)) {
      if (!sourceParts(items).every(part => part.length === 1 && part[0]?.literal !== undefined || part[1] === '=' && !['server', 'provider'].includes(part[0]) || understood(part[1] === '=' ? part.slice(2) : part, scope))) say.open(place)
    } else if (on !== place && name === 'add_tool') {
      // A tool that a package made can have a view of its own.
      say.tool({}, on)
      if (items.every(token => typeof token === 'string') && resolve(items.filter(token => token !== '.'), scope) instanceof PyName) say.open(place)
    } else if (!makes && !family && on === place && gives(items) && target !== OWN && !onlyRuns(name) && !/client/i.test(name) &&
        !(chain.length === 1 && !target && PY_BUILT_IN.has(name)) && !(member && !(target instanceof PyName) && KEEPS.has(name)) && !(['self', 'cls'].includes(chain[0]) && chain.length === 2)) say.open(place)
    if (/client/i.test(chain.join('.'))) return
    const fields = named(items, scope)
    if (name === 'ServerCapabilities') say.capabilities(constructed(fields), on)
    else if (probeObject(fields.extensions)) say.capabilities(Object.assign(Object.create(null), { resources: {}, extensions: fields.extensions }), on)
    if (name === 'list_tools' && member) say.claim('tools', place)
    if (name === 'ui' && member && apps.has(chain[0])) say.uses('apps', on)
    if (!(name === 'tool' && member) && !(name === 'from_function' && member) && !(name === 'Tool' && (target === undefined || target instanceof PyName))) return
    const meta = fields.meta ?? fields._meta
    const view = fields.app ?? (fields.resource_uri === undefined ? undefined : constructed(fields))
    if (fields[UNKNOWN]) {
      say.claim('listed', on)
      say.open(on)
    } else if (view === true) {
      say.claim('listed', on)
      say.uses('apps', on)
    } else say.tool(view === undefined || view === false ? { _meta: meta } : { _meta: { ui: view } }, on)
  }
  function expressions(tokens, scope, { unit, at }, inCall) {
    for (const part of sourceParts(tokens)) {
      const place = { unit, at: at + (part.some(token => ['if', 'and', 'or', 'for'].includes(token)) ? 1 : 0) }
      const always = { unit, sure: true }
      part.forEach((token, i) => {
        if (isName(token)) {
          if (part[i - 1] !== '.' && !(inCall && i === 0 && part[1] === '=')) {
            const used = unitOf(token, scope)
            if (used?.name === '*') unit.refs.push({ at: place.at, facts: used.facts, name: part[i + 1] === '.' && isName(part[i + 2]) ? part[i + 2] : '*' })
            else if (used) unit.refs.push(used.refs ? { at: place.at, unit: used } : { at: place.at, facts: used.facts, name: used.name })
          }
          if (['resourceUri', 'resource_uri'].includes(token)) say.claim('names', always, 'apps')
          if (part[i + 1]?.open === '(') call(part, i, scope, place)
        }
        if (token?.literal !== undefined) say.text(token.parts?.[0] ?? token.literal, always)
        if (!token?.open) return
        // An answer written as a dictionary, for a server without an SDK.
        const has = key => token.items.some((item, j) => item?.literal === key && token.items[j + 1] === ':')
        if (token.open === '{' && has('supportedVersions') && has('capabilities')) say.response('server/discover', value([token], scope), always)
        else if (token.open === '{' && has('protocolVersion') && has('capabilities')) say.response('initialize', value([token], scope), always)
        else if (token.open === '{' && has('tools')) {
          const answer = value([token], scope)
          if (Array.isArray(answer.tools)) say.response('tools/list', answer, always)
        }
        expressions(token.items, scope, place, token.open === '(' && isName(part[i - 1]))
      })
    }
  }
  /** Read a block. Returns whether it leaves its function before the end. */
  function visit(statements, scope, { unit, at }, member) {
    bind(statements, scope, { unit, at }, member)
    let early = 0, left = false
    for (const [i, statement] of statements.entries()) {
      const { tokens, body } = statement
      const words = tokens[0] === 'async' ? tokens.slice(1) : tokens
      const [first, second] = words
      const place = { unit, at: at + early }
      if (first === 'return') left = true
      if (first === 'if' && words.includes('TYPE_CHECKING')) continue
      if (first === 'from' || first === 'import') continue
      if (first === '@' && words.at(-1) === 'tool') say.tool({}, place)
      if (first === 'def' || first === 'class') {
        const inner = nested(scope)
        const list = words.find(token => token?.open === '(')
        const own = bodies.get(statement)
        for (const part of first === 'def' ? sourceParts(list?.items ?? []) : []) {
          const name = part.find(token => typeof token === 'string' && /^\w+$/.test(token))
          inner.vars.set(name, undefined)
          if (PY_SERVERS.includes(part[part.indexOf(':') + 1]) && part.includes(':')) servers.set(name, undefined)
        }
        // Default values and base classes are used where the function or class is written.
        if (list) expressions(list.items, scope, place, true)
        visit(body, inner, own ? { unit: own, at: 0 } : place, first === 'class')
        continue
      }
      expressions(['if', 'elif', 'while', 'for', 'with', 'match', 'case', 'return'].includes(first) ? words.slice(1) : words, scope, place)
      const some = ['if', 'elif', 'else', 'for', 'while', 'except', 'match', 'case'].includes(first) && !(first === 'if' && second === '__name__')
      if (body.length && visit(body, scope, { unit, at: place.at + (some ? 1 : 0) }, member)) {
        left = true
        // What follows runs in the other cases, unless the server itself starts there.
        if (some && !startsServer(statements.slice(i + 1).flatMap(function all({ tokens, body }) { return [...tokens, ...body.flatMap(all)] }))) early = 1
      }
    }
    return left
  }
  visit(pyStatements(text), nested(undefined, globals), { unit: facts.top, at: 0 })
}

/** The first of these paths that is a file. */
const firstFile = paths => paths.find(file => {
  try { return fs.lstatSync(file).isFile() } catch { return false }
})
const JS_ENDINGS = ['.ts', '.js', '.mjs', '.cjs', '.mts', '.cts']
const PY_MODULE = (roots, name) => firstFile(roots.flatMap(root => ['.py', '/__main__.py', '/__init__.py'].map(ending => path.join(root, ...name.split('.')) + ending)))

// One run reads a module once, for every server, host and pass that loads it.
const readModules = new Map()

/**
 * The facts of one module and, through it, of the modules of the author's own
 * that it loads. Nothing outside `root` is read, and no link is followed.
 */
function moduleFacts(root, file, roots, budget) {
  const key = PY_SOURCE.test(file) ? [file, ...roots].join('\0') : file
  if (readModules.has(key)) return readModules.get(key)
  const inside = path.relative(root, file).split(path.sep).join('/')
  if (path.isAbsolute(inside) || inside.toLowerCase().split('/').some(part => ['..', 'node_modules', '.git'].includes(part))) throw Error('External source')
  const stat = fs.lstatSync(withoutLinks(root, inside))
  if (!stat.isFile() || stat.size > 1024 * 1024 || (budget.bytes -= stat.size) < 0 || budget.depth > 200) throw Error('Large source')
  const bytes = fs.readFileSync(file)
  // `names` holds the values a module gives its names, and `units` the functions and classes it offers.
  const facts = { file, hash: digest(bytes), names: new Map(), units: new Map(), stars: [], servers: new Map(), constructors: new Set(), claims: [], all: [], top: { refs: [] } }
  facts.top.facts = facts
  readModules.set(key, facts)
  const lost = (place, what) => { if (place) facts.claims.push({ kind: 'lost', place, what }) }
  const follow = (target, place) => {
    budget.depth++
    try { return moduleFacts(root, target, roots, budget) } catch { lost(place, target) } finally { budget.depth-- }
  }
  function loadScript(spec, place) {
    const target = path.resolve(path.dirname(file), spec.replace(/[?#].*$/, ''))
    // Styles, data and markup add nothing to what a server supports.
    if (/\.(?:json|css|html?|txt|md|svg|wasm|sql|png)$/i.test(target)) return
    // NodeNext TypeScript sources often name the emitted file in imports.
    const found = JS_SOURCE.test(target) ? firstFile([target, ...(/\.[cm]?js$/i.test(target) ? [target.slice(0, -2) + 'ts'] : [])]) :
      firstFile([...JS_ENDINGS.map(ending => target + ending), ...JS_ENDINGS.map(ending => path.join(target, 'index' + ending))])
    if (found) return follow(found, place)
    lost(place, firstFile([target, target + '.tsx', target + '.jsx', target.replace(/\.jsx?$/i, '.tsx')]) ?? target)
  }
  function loadPython(level, name, place, optional) {
    let folder = path.dirname(file)
    for (let i = 1; i < level; i++) folder = path.dirname(folder)
    if (level && !name) return firstFile([path.join(folder, '__init__.py')]) ? follow(path.join(folder, '__init__.py'), place) : undefined
    const found = PY_MODULE(level ? [folder] : [...new Set([path.dirname(file), ...roots])], name)
    if (found) return found === file ? undefined : follow(found, place)
    if (level && !optional && !fs.existsSync(path.join(folder, ...name.split('.')))) lost(place, path.join(folder, ...name.split('.')) + '.py')
  }
  try {
    if (PY_SOURCE.test(file)) pyModule(bytes.toString('utf8'), facts, loadPython)
    else jsModule(bytes.toString('utf8'), facts, loadScript)
  } catch { lost({ unit: facts.top, sure: true }, file) }
  return facts
}

/** The functions and classes a module offers under one name, or all of them for '*'. */
function offered(facts, name, seen = new Set()) {
  if (seen.has(facts)) return []
  seen.add(facts)
  const own = name === '*' ? [...facts.units.values()] : facts.units.has(name) ? [facts.units.get(name)] : []
  const found = own.flatMap(unit => unit.refs ? [unit] : offered(unit.facts, unit.name))
  if (own.length && name !== '*') return found
  found.push(...facts.stars.flatMap(from => offered(from, name, seen)))
  // Data does nothing by itself. A name that is not found can be any of them.
  return found.length || name === '*' || facts.names.has(name) ? found : offered(facts, '*')
}

/** Put together what the server that starts in one file supports, from the modules it loads and the functions it uses. */
function scanSource(root, entry, roots, cache) {
  if (cache.has(entry)) return cache.get(entry)
  let scan = settleSource(root, entry, roots)
  // A module read earlier in this run can have changed since.
  const same = ([file, hash]) => {
    if (!cache.has('hash ' + file)) {
      let now
      try { now = digest(fs.readFileSync(file)) } catch { /* It is gone. */ }
      cache.set('hash ' + file, now)
    }
    return cache.get('hash ' + file) === hash
  }
  if (![...scan.files].every(same)) {
    readModules.clear()
    scan = settleSource(root, entry, roots)
  }
  cache.set(entry, scan)
  return scan
}

function settleSource(root, entry, roots) {
  const scan = { entry, found: new Set(), maybe: new Set(), named: new Set(), files: new Map(), server: false, tools: false, listed: false, dynamic: false, unresolved: false, lost: undefined }
  let first
  try { first = moduleFacts(root, entry, roots, { bytes: 32 * 1024 * 1024, depth: 0 }) } catch {
    Object.assign(scan, { unresolved: true, dynamic: true, lost: entry })
    return scan
  }
  // The fewest conditions under which each function is used, from the first file on.
  const level = new Map(), queue = [], loaded = new Set()
  const reach = (unit, at) => {
    if (at >= (level.get(unit) ?? Infinity)) return
    level.set(unit, at)
    queue.push(unit)
  }
  const targets = ref => ref.unit ? [ref.unit] : ref.facts ? offered(ref.facts, ref.name) : []
  loaded.add(first)
  reach(first.top, 0)
  // Whoever runs the first file can use what it offers, such as a Worker's classes, unless the file does so itself.
  const used = new Set([first.top, ...first.all].flatMap(unit => unit.refs.flatMap(targets)))
  for (const unit of PY_SOURCE.test(entry) ? [...first.units.values()].filter(unit => unit.refs) : offered(first, '*')) if (!used.has(unit)) reach(unit, 0)
  for (const unit of queue) {
    for (const ref of unit.refs) {
      const at = level.get(unit) + ref.at
      if (ref.load) {
        loaded.add(ref.load)
        reach(ref.load.top, at)
      }
      for (const target of targets(ref)) if (target !== unit) reach(target, at)
    }
  }
  const claims = []
  for (const facts of loaded) {
    scan.files.set(facts.file, facts.hash)
    for (const claim of facts.claims) if (level.has(claim.place.unit)) claims.push(claim)
  }
  const height = ({ unit, at }) => level.get(unit) + at
  const made = Math.min(...claims.filter(({ kind }) => kind === 'made').map(({ place }) => height(place)))
  for (const { kind, place, what } of claims) {
    if (kind === 'open') scan.dynamic = true
    else if (kind === 'lost') {
      scan.unresolved = scan.dynamic = true
      scan.lost ??= what
    } else if (kind === 'names') scan.named.add(what)
    else {
      scan.server = true
      if (kind === 'tools') scan.tools = true
      if (kind === 'listed') scan.listed = true
      if (kind !== 'uses') continue
      // Code under more conditions than the server it adds to runs only in some cases.
      const from = place.from && place.from.unit === place.unit ? height(place.from) : made === Infinity ? 0 : made
      if (place.sure ?? height(place) <= from) scan.found.add(what)
      else {
        scan.maybe.add(what)
        scan.dynamic = true
      }
    }
  }
  // An extension that the code names in a way no rule covers is a question, not a no.
  for (const family of scan.named) if (scan.found.has(family) || scan.maybe.has(family)) scan.named.delete(family)
  if (scan.named.size) scan.dynamic = true
  return scan
}

const JS_RUNNERS = ['node', 'nodejs', 'tsx', 'ts-node', 'ts-node-esm', 'bun', 'deno']
const PY_RUNNER = /^(?:python(?:\d(?:\.\d+)?)?|py|pypy3?)$/
/** Options of the commands below whose value is the next argument, and those that take none. */
const TAKE_VALUE = {
  js: ['-r', '--require', '--import', '--loader', '--experimental-loader', '--env-file', '--env-file-if-exists', '-C', '--conditions', '--tsconfig', '-P', '--project', '-c', '--config', '--import-map', '--preload',
    '--max-old-space-size', '--max-semi-space-size', '--stack-size', '--title', '--input-type', '--inspect-port', '--unhandled-rejections', '--dns-result-order', '--watch-path', '--cwd', '--define', '-d', '--lock', '--location', '--seed', '-L', '--log-level'],
  py: ['-W', '-X'],
  npm: ['-p', '--package', '-c', '--call', '--registry', '-w', '--workspace', '--prefix', '--cache', '--userconfig', '--loglevel', '--tag', '--node-options', '--script-shell'],
  uv: ['--with', '--with-requirements', '--with-editable', '--directory', '--project', '-p', '--python', '--extra', '--group', '--env-file', '--index', '--default-index', '--index-url', '--extra-index-url', '--package', '--from',
    '-i', '-f', '--find-links', '--refresh-package', '--reinstall-package', '--upgrade-package', '-P', '-w', '--no-extra', '--no-group', '--only-group', '-c', '--constraints', '--overrides', '-b', '--build-constraints', '--prerelease',
    '--resolution', '--index-strategy', '--keyring-provider', '--link-mode', '-C', '--config-setting', '--config-file', '--cache-dir', '--color', '--exclude-newer', '--no-binary-package', '--no-build-package', '--python-platform'],
  mcp: ['-t', '--transport', '--with', '--python', '--project', '--host', '--port', '--path', '--log-level', '-l', '-f', '--with-requirements', '--with-editable', '-e'],
}
const STAND_ALONE = {
  js: /^(?:-[ehipqAu]|--(?:eval|print|check|quiet|watch|hot|smol|bun|esm|swc|files|test|strip-types|transpile-only|transpileOnly|cached-only|expose-gc|inspect(?:-brk|-wait)?|preserve-symlinks(?:-main)?|(?:no|enable|disable|experimental|trace|allow|deny|unstable|harmony|use|throw|abort|report)(?:-[\w-]+)?))$/,
  py: /^-[a-zA-Z]+$/,
  npm: /^(?:-[yqsd]|-ws|--(?:yes|quiet|silent|verbose|offline|prefer-offline|prefer-online|workspaces|include-workspace-root|ignore-existing|ignore-scripts|bun|no(?:-[\w-]+)?))$/,
  uv: /^(?:-[qvnUsm]+|--(?:module|script|gui-script|quiet|verbose|isolated|active|locked|frozen|offline|refresh|reinstall|upgrade|exact|dev|only-dev|editable|native-tls|managed-python|all-extras|all-groups|all-packages|compile-bytecode|(?:no|show)-[\w-]+))$/,
  mcp: /^(?:--(?:no|skip)-[\w-]+|--reload|--stateless)$/,
}
/** Whether a package is named by its folder. */
const isFolder = name => /^(?:\.{1,2}(?:[/\\]|$)|~)/.test(name) || path.isAbsolute(name)

/**
 * What a command starts: a file, a Python module, or a program a package
 * provides. An argument that ends in .js can be data, so only the operand
 * counts. A value the host fills in reads as an empty string. An option that
 * is not known can take the next argument, so what follows it is not guessed.
 */
function launched({ command, args, cwd }, depth = 0) {
  if (depth > 4) return {}
  const runner = path.basename(command).replace(/\.(?:exe|cmd)$/i, '')
  const operand = (at, kind) => {
    while (args[at]?.startsWith('-')) {
      const arg = args[at++]
      if (arg === '--') return at
      if (TAKE_VALUE[kind].includes(arg)) at++
      else if (!arg.includes('=') && !STAND_ALONE[kind].test(arg) && args[at] !== undefined && !args[at].startsWith('-')) throw Error('Unknown option')
    }
    return at
  }
  const option = (names, until) => { const at = args.findIndex((arg, i) => i < until && names.includes(arg)); return at === -1 ? args.slice(0, until).find(arg => names.some(name => arg.startsWith(name + '=')))?.replace(/^[^=]*=/, '') : args[at + 1] }
  const again = (at, dir = cwd, name = args[at]) => name ? launched({ command: name, args: args.slice(at + 1), cwd: dir }, depth + 1) : { hidden: args[at] === '' }
  const file = (name, dir = cwd) => name ? { file: path.resolve(dir, name) } : { hidden: name === '' }
  if (JS_RUNNERS.includes(runner)) {
    if (runner === 'bun' && args[0] === 'x') return npmPackage(1)
    const at = operand(['run', 'watch', 'serve'].includes(args[0]) && !runner.startsWith('node') ? 1 : 0, 'js')
    const dir = path.resolve(cwd, runner === 'bun' && option(['--cwd'], at) || '.')
    return args.slice(0, at).some(arg => ['-e', '--eval', '-p', '--print'].includes(arg) && !(arg === '-p' && runner.startsWith('ts'))) ? {} :
      // bun run and deno run also take the name of a script in package.json.
      args[0] === 'run' && args[at] && !path.extname(args[at]) && !/[/\\]/.test(args[at]) ? { binary: true } : file(args[at], dir)
  }
  if (PY_RUNNER.test(runner)) {
    const module = args.findIndex(arg => /^-[a-zA-Z]*m$/.test(arg))
    const at = operand(0, 'py')
    if (module !== -1 && module < at) return ['fastmcp', 'mcp', 'uv'].includes(args[module + 1]) ? again(module + 1) : args[module + 1] ? { module: args[module + 1], cwd } : { hidden: true }
    return args.slice(0, at).includes('-c') ? {} : file(args[at])
  }
  if (['fastmcp', 'mcp'].includes(runner) && ['run', 'dev'].includes(args[0])) return file(args[operand(1, 'mcp')]?.replace(/(\.py):[\w.]+$/i, '$1'))
  function npmPackage(from) {
    const at = operand(from, 'npm')
    const name = args[at]
    if (!name) return { hidden: name === '' }
    const bare = /^(?:@[^/]+\/)?[^@]*/.exec(name)[0]
    if ([...JS_RUNNERS, 'fastmcp'].includes(bare)) return again(at, cwd, bare)
    if (bare === 'mcp-remote') return { address: args.slice(at + 1).find(arg => /^https?:\/\//i.test(arg)) ?? '' }
    const given = option(['-p', '--package'], at)
    if (isFolder(given ?? name)) return { folder: path.resolve(cwd, given ?? name), kind: 'npm', bin: given && bare }
    return { package: /^(?:@[^/]+\/)?[^@]*/.exec(given ?? name)[0], bin: bare, exact: !!given }
  }
  function pyPackage(from) {
    const at = operand(from, 'uv')
    const name = args[at]
    if (!name) return { hidden: name === '' }
    const bare = /^[\w.-]*/.exec(name)[0]
    if (['fastmcp', 'mcp'].includes(bare) && args[at + 1]) return again(at, cwd, bare)
    const given = option(['--from'], at)?.replace(/\[[^\]]*\]$/, '')
    if (isFolder(given ?? name)) return { folder: path.resolve(cwd, given ?? name), kind: 'py', bin: given && bare }
    return { project: /^[\w.-]*/.exec(option(['--from'], at) ?? name)[0], bin: bare, remote: /:\/\//.test(option(['--from'], at) ?? name) }
  }
  if (['npx', 'bunx', 'pnpx'].includes(runner)) return npmPackage(0)
  if ((runner === 'npm' && ['exec', 'x'].includes(args[0])) || (['pnpm', 'yarn'].includes(runner) && args[0] === 'dlx')) return npmPackage(1)
  if (runner === 'uvx') return pyPackage(0)
  if (runner === 'uv' && args[0] === 'tool' && args[1] === 'run') return pyPackage(2)
  if (runner === 'uv' && args.includes('run')) {
    const run = args.indexOf('run')
    const module = args.findIndex((arg, i) => i > run && ['-m', '--module'].includes(arg))
    const at = operand(run + 1, 'uv')
    const dir = path.resolve(cwd, option(['--directory'], at) ?? '.')
    if (module !== -1 && module < at) return { module: args[module + 1] ?? '', cwd: dir }
    if (PY_SOURCE.test(args[at] ?? '')) return file(args[at], dir)
    if (PY_RUNNER.test(args[at] ?? '') || ['fastmcp', 'mcp'].includes(args[at])) return again(at, dir)
    return args[at] ? { script: args[at], cwd: path.resolve(dir, option(['--project'], at) ?? '.') } : { hidden: args[at] === '' }
  }
  if (['poetry', 'pdm', 'pipenv', 'hatch', 'rye'].includes(runner) && args[0] === 'run') return again(1)
  if (runner === 'env') return again(args.findIndex(arg => !/^\w+=/.test(arg) && !arg.startsWith('-')))
  return (command.includes('/') || command.includes(path.sep)) && (JS_SOURCE.test(command) || PY_SOURCE.test(command)) ? file(command) : { binary: true }
}

/** Enough TOML for a deployment file: tables, strings, lists and inline tables. Other values read as undefined. */
function parseToml(text) {
  let at = 0
  const fail = () => { throw Error('Unsupported TOML') }
  const take = pattern => { pattern.lastIndex = at; const found = pattern.exec(text)?.[0] ?? ''; at += found.length; return found }
  const space = () => take(/[ \t]*/y)
  const lines = () => take(/(?:\s|#[^\n]*)*/y)
  const expect = word => { if (!text.startsWith(word, at)) fail(); at += word.length }
  function string() {
    const quote = text[at]
    const close = text.startsWith(quote.repeat(3), at) ? quote.repeat(3) : quote
    let out = ''
    for (at += close.length; !text.startsWith(close, at); at++) {
      if (at >= text.length || (close.length === 1 && text[at] === '\n')) fail()
      if (quote === '"' && text[at] === '\\') at++
      out += text[at]
    }
    at += close.length
    return out
  }
  function keys() {
    const names = []
    for (;;) {
      space()
      names.push(/["']/.test(text[at] ?? '') ? string() : take(/[\w-]+/y) || fail())
      space()
      if (text[at] !== '.') return names
      at++
    }
  }
  function within(table, names) {
    for (const name of names) {
      table = table[name] ??= Object.create(null)
      if (Array.isArray(table)) table = table.at(-1)
      if (!probeObject(table)) fail()
    }
    return table
  }
  function pair(table) {
    const names = keys()
    expect('=')
    space()
    within(table, names.slice(0, -1))[names.at(-1)] = value()
  }
  function list(close, item) {
    at++
    for (;;) {
      lines()
      if (text[at] === close) return void at++
      item()
      lines()
      if (text[at] === ',') at++
      else if (text[at] !== close) fail()
    }
  }
  function value() {
    if (/["']/.test(text[at] ?? '')) return string()
    if (text[at] === '[') { const out = []; list(']', () => out.push(value())); return out }
    if (text[at] === '{') { const out = Object.create(null); list('}', () => pair(out)); return out }
    const word = take(/[^\s,\]}#]+/y) || fail()
    return word === 'true' ? true : word === 'false' ? false : undefined
  }
  const root = Object.create(null)
  let table = root
  for (;;) {
    lines()
    if (at >= text.length) return root
    if (text[at] === '[') {
      const many = text[at + 1] === '['
      at += many ? 2 : 1
      const names = keys()
      expect(many ? ']]' : ']')
      if (many) {
        const parent = within(root, names.slice(0, -1))
        ;(parent[names.at(-1)] ??= []).push(table = Object.create(null))
      } else table = within(root, names)
    } else pair(table)
  }
}

/** JSON as deployment files write it, with comments and commas at the end of a list. */
const parseJsonc = text => JSON.parse(text.replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[^]*?\*\//g, (_, string) => string ?? '')
  .replace(/("(?:[^"\\]|\\.)*")|,(?=\s*[}\]])/g, (_, string) => string ?? ''))

// Installed packages, build output and environments are not the author's code.
const NOT_SOURCE = ['node_modules', 'dist', 'build', 'out', 'coverage', 'vendor', 'target', 'venv', 'env', '__pycache__', 'site-packages']
const NOT_SERVER = /^(?:tests?|__tests__|specs?|e2e|examples?|samples?|fixtures?|docs?|benchmarks?)$/i
const repositories = new Map()

/**
 * The Git repository around a plugin, or the plugin alone outside one. The
 * search for a server's code goes through it once, by folder names in order,
 * and leaves out other repositories, links and bundled copies.
 */
function repositoryOf(dir) {
  if (repositories.has(dir)) return repositories.get(dir)
  const home = os.homedir()
  let root = dir
  for (let at = dir; at !== home && at !== path.dirname(at); at = path.dirname(at)) {
    if (!fs.existsSync(path.join(at, '.git'))) continue
    root = at
    break
  }
  let found
  const repo = { dir, root, parsed: new Map(), files() {
    if (found) return found
    found = { deployments: [], packages: [], projects: [], code: [], limited: false }
    const seen = new Set()
    const queue = [dir, root]
    for (let folder of queue) {
      if (seen.has(folder)) continue
      if (seen.size >= 4000) { found.limited = true; break }
      seen.add(folder)
      let entries
      try { entries = fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1) } catch { continue }
      if (entries.some(({ name }) => name === RECEIPT || (name === '.git' && folder !== root))) continue
      for (const entry of entries) {
        const file = path.join(folder, entry.name)
        if (entry.isDirectory()) { if (!entry.name.startsWith('.') && !NOT_SOURCE.includes(entry.name)) queue.push(file) }
        else if (!entry.isFile()) continue
        else if (/^(?:wrangler(?:\.[\w-]+)?\.(?:toml|jsonc?)|fly(?:\.[\w-]+)?\.toml|server\.json)$/.test(entry.name)) found.deployments.push(file)
        else if (entry.name === 'package.json') found.packages.push(file)
        else if (entry.name === 'pyproject.toml') found.projects.push(file)
        else if ((JS_SOURCE.test(file) || PY_SOURCE.test(file)) && !/\.d\.[cm]?ts$|[._](?:test|spec|config)\.\w+$|^(?:test_|conftest\.)/i.test(entry.name)) found.code.push(file)
      }
    }
    return found
  }, read(file) {
    if (!repo.parsed.has(file)) {
      let data
      try {
        const text = fs.lstatSync(file).size <= 1024 * 1024 ? fs.readFileSync(file, 'utf8') : ''
        data = file.endsWith('.toml') ? parseToml(text) : parseJsonc(text)
      } catch { /* A file that cannot be read says nothing. */ }
      repo.parsed.set(file, probeObject(data) ? data : {})
    }
    return repo.parsed.get(file)
  } }
  repositories.set(dir, repo)
  return repo
}

/** The files a built one can come from, such as src/server.ts for dist/server.js. */
function builtFrom(root, file) {
  const parts = path.relative(root, file).split(path.sep)
  const at = parts.findLastIndex(part => ['dist', 'build', 'out', 'lib'].includes(part))
  if (at === -1) return []
  const stem = parts.at(-1).replace(JS_SOURCE, '')
  return [['src'], []].flatMap(folder => JS_ENDINGS.map(ending => path.join(root, ...parts.slice(0, at), ...folder, ...parts.slice(at + 1, -1), stem + ending)))
}

/** The file a script name or a folder with a package stands for. */
function scriptFile(repo, file) {
  if (JS_SOURCE.test(file) || PY_SOURCE.test(file)) return firstFile([file]) ?? firstFile(builtFrom(repo.root, file))
  const main = firstFile([path.join(file, 'package.json')]) && repo.read(path.join(file, 'package.json')).main
  return firstFile(JS_ENDINGS.map(ending => file + ending)) ?? (typeof main === 'string' && JS_SOURCE.test(main) ? scriptFile(repo, path.resolve(file, main)) : undefined) ??
    firstFile(JS_ENDINGS.map(ending => path.join(file, 'index' + ending)))
}

const sameProject = name => typeof name === 'string' ? name.toLowerCase().replace(/[-_.]+/g, '-') : undefined
/** The file a Python project's command starts. */
function projectScript(repo, file, bin) {
  const { project, tool } = repo.read(file)
  const scripts = project?.scripts ?? tool?.poetry?.scripts
  // Without a command of its own, a package runs the only one it has.
  const target = !probeObject(scripts) ? undefined : bin ? scripts[bin] : Object.keys(scripts).length === 1 ? Object.values(scripts)[0] : undefined
  const roots = [path.dirname(file), path.join(path.dirname(file), 'src')]
  return { roots, file: typeof target === 'string' ? PY_MODULE(roots, target.split(':')[0]) : undefined }
}

/** Where a folder's server starts, for a deployment file that does not say. */
function folderEntry(repo, folder, cache) {
  const pkg = firstFile([path.join(folder, 'package.json')])
  const start = pkg && repo.read(pkg).scripts?.start
  let named
  try { if (typeof start === 'string' && !/[&|;<>$`]/.test(start)) named = launched({ command: start.split(/\s+/)[0], args: start.split(/\s+/).slice(1), cwd: folder }).file } catch { /* The usual names are tried next. */ }
  const candidates = [named, pkg && folder, ...['src', '.'].flatMap(sub => ['index', 'server', 'main', 'app'].flatMap(name => [...JS_ENDINGS, '.py'].map(ending => path.join(folder, sub, name + ending))))]
  for (const candidate of candidates) {
    const file = candidate && scriptFile(repo, candidate)
    if (file && scanSource(repo.root, file, [folder, path.join(folder, 'src')], cache).server) return file
  }
}

/** The code a deployment file in the repository runs at an address. Two different programs for it answer nothing. */
function deployedAt(repo, address, cache) {
  const host = address.host.toLowerCase()
  const at = host + address.pathname
  const matches = []
  for (const file of repo.files().deployments) {
    const config = repo.read(file)
    const folder = path.dirname(file)
    const add = (rank, entry) => { if (entry) matches.push({ rank, file, entry }) }
    if (path.basename(file).startsWith('wrangler')) {
      for (const [env, block] of [[undefined, config], ...Object.entries(probeObject(config.env) ? config.env : {})]) {
        const main = block?.main ?? config.main
        if (!probeObject(block) || typeof main !== 'string') continue
        const entry = () => scriptFile(repo, path.resolve(folder, main))
        const name = env ? block.name ?? (config.name && config.name + '-' + env) : config.name
        if (typeof name === 'string' && host.endsWith('.workers.dev') && host.split('.').length === 4 && host.split('.')[0] === name.toLowerCase()) add(1000, entry())
        for (const route of [block.route, ...(Array.isArray(block.routes) ? block.routes : [])]) {
          const pattern = typeof route === 'string' ? route : route?.pattern
          if (typeof pattern !== 'string') continue
          const [, domain, rest] = /^(?:\w+:\/\/|\*:\/\/)?([^/]+)(\/.*)?$/.exec(pattern.toLowerCase()) ?? []
          if (!domain) continue
          const test = (route?.custom_domain || !rest ? domain + '/*' : domain + rest).split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')
          if (new RegExp('^' + test + '$').test(at.toLowerCase())) add((domain.includes('*') ? 0 : 1000) + pattern.length, entry())
        }
      }
    } else if (path.basename(file) === 'server.json') {
      if (Array.isArray(config.remotes) && config.remotes.some(remote => {
        try { return new URL(remote.url).host.toLowerCase() === host && new URL(remote.url).pathname === address.pathname } catch { return false }
      })) add(1000, folderEntry(repo, folder, cache))
    } else if (typeof config.app === 'string' && host === config.app.toLowerCase() + '.fly.dev') add(1000, folderEntry(repo, folder, cache))
  }
  const best = matches.filter(({ rank }) => rank === Math.max(...matches.map(match => match.rank)))
  return new Set(best.map(({ entry }) => entry)).size === 1 ? best[0] : undefined
}

/** Files here that set up an MCP server with an extension, for a server whose address nothing ties to code. */
function possibleServers(repo, used, cache) {
  const hits = []
  let bytes = 16 * 1024 * 1024, scans = 60
  for (const file of repo.files().code) {
    const parts = path.relative(file.startsWith(repo.dir + path.sep) ? repo.dir : repo.root, file).split(path.sep)
    if (used.has(file) || parts.slice(0, -1).some(part => NOT_SERVER.test(part))) continue
    try {
      const { size } = fs.lstatSync(file)
      if (size > 1024 * 1024) continue
      if ((bytes -= size) < 0) break
      if (!/McpServer|MCPServer|FastMCP|modelcontextprotocol|mcp\.server|server\/discover|registerAppTool/.test(fs.readFileSync(file, 'utf8'))) continue
    } catch { continue }
    if (--scans < 0) break
    const scan = scanSource(repo.root, file, [path.dirname(file)], cache)
    if (scan.server && scan.found.size) hits.push(scan)
  }
  return hits.filter(scan => !hits.some(other => other !== scan && other.files.has(scan.entry) && !scan.files.has(other.entry))).slice(0, 3)
}

/**
 * What the author's own code says about one server. Without code to read, `why`
 * says what is missing: the server is only an address, a package that is not
 * here, a program in another language, or a command the host completes.
 */
function serverSource(ctx, server, launch, cache) {
  if (server?.enabled === false || server?.disabled) return { why: 'off' }
  const repo = repositoryOf(ctx.dir)
  let starts = {}
  try { if (launch) starts = launched(launch) } catch { return { why: 'option' } }
  let address = server?.url ?? server?.serverUrl ?? server?.httpUrl ?? starts.address
  if (address !== undefined) {
    // An address can carry a secret in its path or its query. Only its host is ever shown.
    const host = /^https?:\/\/([^/?#\\\s@${}]+)(?=[/?#]|$)/i.exec(address)?.[1]
    if (!host) return { why: 'hidden address' }
    try { address = new URL(address.replace(/[?#].*$/, '')) } catch { return { why: 'hidden address' } }
    const place = deployedAt(repo, address, cache)
    if (!place) return { why: 'address', host }
    return { scan: scanSource(repo.root, place.entry, [path.dirname(place.entry)], cache), via: place.file, host }
  }
  if (!launch) return { why: 'command' }
  if (starts.hidden) return { why: 'hidden command' }
  let file, roots = []
  if (starts.file) {
    if (path.extname(starts.file) && !JS_SOURCE.test(starts.file) && !PY_SOURCE.test(starts.file) && !fs.lstatSync(starts.file, { throwIfNoEntry: false })?.isDirectory()) return { why: 'command' }
    file = scriptFile(repo, starts.file)
    roots = [path.dirname(starts.file), launch.cwd]
    if (!file) return { why: 'missing', file: starts.file }
  } else if (starts.module) {
    roots = [starts.cwd, path.join(starts.cwd, 'src')]
    file = PY_MODULE(roots, starts.module)
    if (!file) return { why: 'package', name: starts.module.split('.')[0] }
  } else if (starts.package || starts.kind === 'npm') {
    const pkg = starts.package ? repo.files().packages.find(file => repo.read(file).name === starts.package) : firstFile([path.join(starts.folder, 'package.json')])
    if (!pkg) return starts.folder ? { why: 'missing', file: path.join(starts.folder, 'package.json') } : { why: 'package', name: /^[@\w./-]+$/.test(starts.package) ? starts.package : undefined }
    const { name = '', bin, main } = repo.read(pkg)
    const target = !probeObject(bin) ? bin ?? main : (starts.exact || starts.folder && starts.bin) ? bin[starts.bin] : bin[starts.bin] ?? bin[String(name).split('/').pop()] ?? (Object.keys(bin).length === 1 ? Object.values(bin)[0] : undefined)
    file = typeof target === 'string' ? scriptFile(repo, path.resolve(path.dirname(pkg), target)) : undefined
    if (!file) return { why: 'missing', file: path.resolve(path.dirname(pkg), typeof target === 'string' ? target : '.') }
  } else if (starts.project || starts.script || starts.kind === 'py') {
    const pyproject = starts.folder ? firstFile([path.join(starts.folder, 'pyproject.toml')]) : starts.script ? firstFile([path.join(starts.cwd, 'pyproject.toml')]) :
      !starts.remote && repo.files().projects.find(file => sameProject(repo.read(file).project?.name ?? repo.read(file).tool?.poetry?.name) === sameProject(starts.project))
    if (!pyproject) return starts.folder ? { why: 'missing', file: path.join(starts.folder, 'pyproject.toml') } : { why: 'package', name: starts.remote ? undefined : starts.project ?? starts.script }
    ;({ file, roots } = projectScript(repo, pyproject, starts.script ?? starts.bin))
    // uv run also starts the commands of the packages a project installs.
    if (!file) return starts.script ? { why: 'package', name: /^[\w.-]+$/.test(starts.script) ? starts.script : undefined } : { why: 'script', file: pyproject }
  } else return { why: 'command' }
  let scan = scanSource(repo.root, file, roots, cache)
  // A bundler's output says less than the source it was made from.
  const original = !scan.server || scan.dynamic ? firstFile(builtFrom(repo.root, file)) : undefined
  if (original) {
    const better = scanSource(repo.root, original, roots, cache)
    if (better.server && (!scan.server || !better.dynamic)) scan = better
  }
  return { scan }
}

// A check must not launch the publisher. Fingerprint the resolved declarations
// and small local entry scripts. Never store argv, environment values or replies.
const HINT_LIFETIME = 7 * 86400000
const LOCKFILES = ['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'uv.lock', 'poetry.lock']

function probeFingerprint(ctx, config, { entries = probeEntries(ctx, config), inputs, origins, sources = new Map(), gaps = new Map() } = {}) {
  const cache = new Map(), dependencies = new Map()
  const declarations = new Map(entries)
  const scripts = new Map()
  const targets = new Map()
  for (const [name, server] of entries) {
    let launch
    try { launch = probeLaunch(ctx, name, server, config) } catch { /* Host expansion may only affect the environment. */ }
    let read = { why: 'command' }
    try {
      let command = launch
      try { command ??= probeLaunch(ctx, name, server, config, true) } catch (error) { read = { why: /^(?:Path|Link) outside/.test(error.message) ? 'outside' : 'hidden command' } }
      if (command || read.why === 'command') read = serverSource(ctx, server, command, cache)
    } catch { /* Code that cannot be followed is a gap like any other. */ }
    if (read.scan) {
      sources.set(name, Object.assign(Object.create(read.scan), { via: read.via, host: read.host }))
      for (const [file, hash] of read.scan.files) dependencies.set(file, hash)
    } else gaps.set(name, read)
    if (!launch) continue
    const paths = new Set()
    targets.set(name, paths)
    for (const arg of [launch.command, ...launch.args]) {
      if (!/\.(?:[cm]?js|[cm]?ts|py|rb|sh)$/i.test(arg) || arg.startsWith('-')) continue
      const file = path.resolve(launch.cwd, arg)
      paths.add(file)
      if (scripts.has(file) || scripts.size >= 256) continue
      try {
        const stat = fs.lstatSync(pluginPath(ctx.dir, file))
        if (stat.isFile() && stat.size <= 8 * 1024 * 1024) scripts.set(file, digest(fs.readFileSync(file)))
      } catch { /* Paths outside the plugin and missing files contribute no data. */ }
    }
  }
  const shared = []
  for (const name of LOCKFILES) {
    try {
      const file = withoutLinks(ctx.dir, name)
      const stat = fs.lstatSync(file, { throwIfNoEntry: false })
      if (!stat) continue
      shared.push(file)
      if (stat.isFile() && stat.size <= 8 * 1024 * 1024) scripts.set(file, digest(fs.readFileSync(file)))
    } catch { shared.push(null) } // Unreadable evidence cannot justify an exclusion.
  }
  const relative = [...scripts].map(([file, hash]) => [path.relative(ctx.dir, file).split(path.sep).join('/'), hash])
  // Keep the original hash stable for installations predating source scans.
  // Include imported files in live exclusions and offline freshness checks.
  const extra = []
  for (const [file, hash] of dependencies) {
    if (scripts.has(file)) {
      if (scripts.get(file) !== hash) throw Error('The server scripts changed during discovery. Retry --auto.')
      continue
    }
    extra.push([path.relative(ctx.dir, file).split(path.sep).join('/'), hash])
    scripts.set(file, hash)
  }
  // The empty set matters too. A previously missing module can appear
  // without changing the entry script. Older receipts have no sourceHash.
  const sourceHash = sources.size ? READER + digest(JSON.stringify(extra)) : undefined
  // Keep paths local. A missing script, an outside dependency or a lockfile
  // alone is never sufficient evidence for excluding a server.
  if (inputs) for (const [name, paths] of targets) {
    if (!paths.size || sources.get(name)?.unresolved) continue
    const rows = []
    const required = new Set([...paths, ...(sources.get(name)?.files.keys() ?? []), ...shared])
    for (const file of required) {
      if (!scripts.has(file)) break
      const key = path.relative(ctx.dir, file).split(path.sep).join('/')
      if (!/^[a-zA-Z0-9_.@/ -]+$/.test(key) || key.split('/').some(p => !p || p === '..' || p === '.')) break
      rows.push([key, scripts.get(file)])
    }
    const source = origins.get(name)
    if (rows.length === required.size && source && (source === '@codex' || /^[a-zA-Z0-9_.@/ -]+\.json$/i.test(source))) {
      inputs.set(name, { rows, source, hash: digest(JSON.stringify([name, declarations.get(name)])) })
    }
  }
  // The compatibility launcher is installed after the probe. Check the original
  // publisher on refresh, but bind each runtime exclusion to the installed argv.
  const reader = borrowed(ctx, config) ?? ctx
  const publishers = reader.id === 'codex' && !config ? entries.map(([name, server]) => [name, skillsPublisher(reader, name, server)]) : entries
  return { sourceHash, hash: digest(JSON.stringify([ctx.id, publishers, relative])), declarations: digest(JSON.stringify(publishers)) }
}

/** Whether the code an earlier run read has changed. A hash from another reader does not say. */
const codeChanged = (before, now) => typeof before === 'string' && before.startsWith(READER) && before !== now

// Only reference evidence for excluded servers. Share hashes of common files
// within the hint and fail open to ordinary discovery when a row cannot fit.
function automaticHint(expiresAt, skip, evidence) {
  const inputs = [], byServer = []
  for (const name of skip) {
    const entry = evidence.get(name)
    if (!entry || entry.rows.length > 32) continue
    const { rows, source, hash } = entry
    const start = inputs.length
    const indices = rows.map(row => {
      const index = inputs.findIndex(([file]) => file === row[0])
      return index === -1 ? inputs.push(row) - 1 : index
    })
    byServer.push([name, indices, source, hash])
    if (inputs.length > 32 || Buffer.byteLength(JSON.stringify([inputs, byServer])) > 6000) {
      inputs.length = start
      byServer.pop()
    }
  }
  return { version: 2, expiresAt, inputs, byServer }
}

function freshHint(hint) {
  const now = Date.now()
  return Number.isSafeInteger(hint?.expiresAt) && hint.expiresAt > now && hint.expiresAt <= now + HINT_LIFETIME
}

// Mirror the bounded runtime check without starting servers or reading host credentials.
function effectiveExclusions(ctx, form, configured, hint, evidence, config, kept = false) {
  if (hint === undefined) return configured
  if (!freshHint(hint) || !Array.isArray(hint.inputs) || !hint.inputs.length || hint.inputs.length > 32 ||
      (!kept && ctx.id === 'claude-code' && form === 'apps')) return []
  const origins = new Map(), servers = new Map()
  if (hint.version !== undefined) {
    if (hint.version !== 2 || !Array.isArray(hint.byServer)) return []
    try {
      for (const file of LOCKFILES) {
        if (fs.lstatSync(withoutLinks(ctx.dir, file), { throwIfNoEntry: false }) && !hint.inputs.some(row => row?.[0] === file)) return []
      }
      for (const [name, server] of probeEntries(ctx, config, origins)) servers.set(name, servers.has(name) ? undefined : server)
    } catch { return [] }
  }
  let budget = 8 * 1024 * 1024
  const valid = hint.inputs.map(row => {
    if (!Array.isArray(row) || row.length !== 2 || typeof row[0] !== 'string' ||
        !/^[a-zA-Z0-9_.@/ -]+\.(?:[cm]?js|[cm]?ts|py|rb|sh|json|yaml|lock)$/i.test(row[0]) ||
        row[0].split('/').some(p => !p || p === '.' || p === '..')) return false
    try {
      const file = withoutLinks(ctx.dir, row[0])
      const stat = fs.lstatSync(file)
      if (!stat.isFile() || stat.size > budget) return false
      budget -= stat.size
      return digest(fs.readFileSync(file)) === row[1]
    } catch { return false }
  })
  if (!Object.hasOwn(hint, 'byServer')) return valid.every(Boolean) ? configured : []
  if (!Array.isArray(hint.byServer)) return []
  const matches = evidence ?? new Map()
  for (const pair of hint.byServer) {
    if (!Array.isArray(pair) || pair.length !== (hint.version ? 4 : 2) || !Array.isArray(pair[1]) || !pair[1].length || pair[1].length > 32 ||
        !pair[1].every(i => Number.isInteger(i) && valid[i] === true)) continue
    const [name, indices, source, hash] = pair
    if (hint.version && (!servers.get(name) || origins.get(name) !== source || digest(JSON.stringify([name, servers.get(name)])) !== hash)) continue
    matches.set(name, { rows: indices.map(i => hint.inputs[i]), source, hash })
  }
  return configured.filter(name => matches.has(name))
}

// Only retain verified peers when the same declarations still bind each
// name to its publisher. Never extend the lifetime of the original probe.
function repairExclusions(ctx, form, value, config) {
  const { skipServers, autoDiscovery } = value
  const evidence = new Map()
  const keep = autoDiscovery.version === 2 && Array.isArray(autoDiscovery.byServer)
    ? effectiveExclusions(ctx, form, skipServers, autoDiscovery, evidence, config) : []
  if (keep.length === skipServers.length) return false
  if (keep.length) {
    value.skipServers = keep
    value.autoDiscovery = automaticHint(autoDiscovery.expiresAt, keep, evidence)
  } else {
    delete value.skipServers
    delete value.autoDiscovery
  }
  return true
}

/** A copy that looks up the author's lists serves none of the plugin's own servers. */
function servesPlugin(ctx, record) {
  const lists = ctx.files.json(withoutLinks(ctx.dir, bundlePath(record.folder, 'installed folder') + '/' + RECEIPT), {}).value.settings?.lists
  return !lists?.origins && !lists?.registries
}

/** What setup wrote into the plugin's shared files for one copy, and no longer finds there or finds changed. */
function lostEntries(ctx, record) {
  const lost = new Map()
  const changed = new Set()
  const add = (file, what) => lost.set(file, [...(lost.get(file) ?? []), what])
  for (const edit of array(record.edits, 'bundle entry record')) {
    const file = destination(ctx, edit.file)
    if (edit.hash) {
      if (!ctx.files.entry(file).next) add(edit.file, undefined)
      continue
    }
    if (!Array.isArray(edit.path) || !edit.path.length) continue
    // Entries that name neither the copy nor its launcher hold the author's own values.
    const appended = Object.hasOwn(edit, 'append')
    const wanted = appended ? edit.append : edit.value
    const text = JSON.stringify([edit.path, wanted ?? null])
    if (![record.folder, ...(record.serverKeys ?? [])].some(name => text.includes(name))) continue
    const at = keys => keys.reduce((node, key) => node && typeof node === 'object' && Object.hasOwn(node, key) ? node[key] : undefined, registrationDoc(ctx, file).value)
    // Setup for Codex moves the servers at the top of a shared file into an mcpServers object.
    const value = at(edit.path) ?? (ctx.id === 'copilot' && edit.path.length === 1 ? at(['mcpServers', ...edit.path]) : undefined)
    if (appended) {
      const list = Array.isArray(value) ? value : []
      if (list.some(item => isDeepStrictEqual(item, wanted))) continue
      if (wanted?.id && list.some(item => item?.id === wanted.id)) changed.add(edit.file)
      else add(edit.file, `the copy's entry in ${keyPath(edit.path)}`)
    } else if (value === undefined) add(edit.file, keyPath(edit.path))
    else if (!isDeepStrictEqual(value, wanted) && !extendedLauncher(ctx, record, edit, value)) changed.add(edit.file)
  }
  const { file, body } = record.register ?? record.manual ?? {}
  if (file && !ctx.files.entry(destination(ctx, file)).next?.toString('utf8').replaceAll('\r\n', '\n').includes(body)) add(file, 'the lines that load the copy')
  return { lost, changed }
}

/**
 * Why one installed copy will not run as the plugin stands, each with the
 * command that changes it, and what the author may want to know about a copy
 * that will. Reads the plugin's files only.
 */
function diagnose(ctx, form, record, receipt, settings, opts) {
  const { id, dir, files } = ctx
  const problems = []
  const notes = []
  const there = located({ plugin: opts.plugin, hosts: [id] })
  const refresh = command('update', there)
  const file = shown(settings.file)
  if (receipt.doc.text === undefined) {
    problems.push({ reason: `Its folder ${record.folder} ${fs.existsSync(receipt.root) ? 'has lost its record' : 'is gone'}.`,
      fix: command('add', [form + '@' + id, ...located({ plugin: opts.plugin, hosts: [] })]) })
    return { problems, notes }
  }
  const absent = [], edited = []
  for (const [name, hash] of Object.entries(receipt.owned)) {
    const bytes = files.entry(withoutLinks(receipt.root, name)).next
    if (!bytes) absent.push(name)
    else if (!matchesHash(bytes, hash, !receipt.releaseFiles.has(name))) edited.push(name)
  }
  const some = names => names.slice(0, 3).join(', ') + (names.length > 3 ? ` and ${names.length - 3} more` : '')
  // The attributes file only tells Git what is generated.
  const needed = absent.filter(name => name !== ATTRIBUTES)
  if (needed.length) problems.push({ reason: `${some(needed)} ${needed.length === 1 ? 'is' : 'are'} missing from ${record.folder}.`, fix: refresh })
  if (edited.length) notes.push(`${some(edited)} in ${record.folder} ${edited.length === 1 ? 'differs from the published file. An update replaces it.' : 'differ from the published files. An update replaces them.'}`)

  const rules = receipt.doc.value.settings
  const listed = key => Array.isArray(settings.value[key]) && settings.value[key].length > 0
  const fill = key => listCommand({ extension: form, host: id }, key, { plugin: opts.plugin })
  for (const key of rules?.required ?? []) {
    if (!listed(key)) problems.push({ reason: `The ${key} list in ${file} is empty.`, fix: fill(key) })
  }
  if (rules?.requiredAny && !rules.requiredAny.some(listed)) {
    problems.push({ reason: `The ${rules.requiredAny.join(' and ')} lists in ${file} are empty.`, fix: fill(rules.requiredAny[0]) })
  }

  const { lost, changed } = lostEntries(ctx, record)
  for (const [name, entries] of lost) {
    const [first, ...rest] = entries.filter(Boolean)
    problems.push({ reason: first ? `${name} no longer has ${first}${rest.length ? ` and ${rest.length} more ${rest.length === 1 ? 'entry' : 'entries'}` : ''}, which the copy needs.` : `${name}, which loads the copy, is gone.`, fix: refresh })
  }
  for (const name of changed) notes.push(`The copy's entry in ${name} differs from the one setup wrote.`)

  if (record.hook) {
    const { combined, file: hooks, inline, modules, own } = claudeHookFiles(ctx)
    const entry = withoutLinks(dir, bundlePath(record.hook.file, 'hook'))
    const loads = from => {
      const text = files.entry(from).next?.toString('utf8') ?? ''
      return text.includes(relative(path.dirname(from), entry).replace(/\.ts$/, ''))
    }
    const entries = modules.map(name => pluginPath(dir, path.resolve(path.dirname(hooks), name)))
    if (own ? !loads(own) : !entries.some(name => name === entry || (name === combined && loads(combined)))) {
      problems.push(own || inline ? { reason: own ? `Your hooks module ${shown(own)} does not load the copy.` : `The hooks in ${HOSTS[id].manifest} do not load the copy.`, how: 'To see the lines to add', fix: refresh } :
        { reason: `${shown(hooks)} does not load the copy.`, fix: refresh })
    }
  }

  if (servesPlugin(ctx, record)) {
    if (id === 'codex') {
      const { steps, all } = codexUnserved(ctx)
      if (all) problems.push(...steps.map(reason => ({ reason })))
      else notes.push(...steps)
    }
    if (id === 'hermes') {
      const problem = hermesServerList(ctx)
      if (problem) problems.push({ reason: problem === 'none' ? 'mcp/mcp.json lists no server for the copy to serve.' : 'Hermes does not read mcp/mcp.json as it is. ' + problem })
    }
    const skipped = new Set(effectiveExclusions(ctx, form, Array.isArray(settings.value.skipServers) ? settings.value.skipServers : [],
      settings.value.autoDiscovery, undefined, record.probe?.config))
    let servers = []
    try { servers = probeEntries(ctx, record.probe?.config) } catch { /* A dynamic host may not have a static inventory. */ }
    if (record.dormant || (servers.length && servers.every(([name]) => skipped.has(name)))) {
      problems.push({ reason: `skipServers in ${file} leaves out every server of this plugin.`, how: 'To ask the servers again', fix: command('update', ['--auto', '--probe', ...there]) })
    }
  }
  if (id === 'cursor' && form === 'tasks' && !Object.keys(settings.value.tools ?? {}).length) {
    notes.push(`It can start no job yet. Allow each one with: ${command('add', ['tasks@cursor', '--task-tool', 'server:tool'])}`)
  }
  if (id === 'copilot' && EXPERIMENTAL.includes(form)) notes.push('Copilot CLI loads it only when started with --experimental.')
  return { problems, notes }
}

/** The copies Copilot CLI loads as extensions. */
const EXPERIMENTAL = ['events', 'tasks', 'files']

// Offline and deliberately independent of sourceFor, release downloads and server startup.
function doctor(contexts, opts) {
  const report = []
  const details = new Map()
  for (const ctx of contexts) {
    const { id, files, stateDoc, offers } = ctx
    const hashes = new Map()
    const bundles = []
    for (const [form, record] of Object.entries(stateDoc.value.bundles ?? {})) {
      if (!/^[a-z0-9-]+$/.test(form)) throw Error('Invalid bundle name.')
      const receipt = readReceipt(ctx, record.folder, id, form)
      const settings = files.json(withoutLinks(receipt.root, 'bundle.json'), {})
      const altered = receipt.doc.text === undefined || Object.entries(receipt.owned).some(([name, hash]) =>
        !matchesHash(files.entry(withoutLinks(receipt.root, name)).next, hash, !receipt.releaseFiles.has(name)))
      const meta = record.probe
      const info = { form, ready: true, files: altered ? 'changed or missing' : 'ok', discovery: 'manual' }
      const exclusions = settings.value.skipServers
      const hint = settings.value.autoDiscovery
      if (meta) {
        if (!hashes.has(meta.config)) hashes.set(meta.config, probeFingerprint(ctx, meta.config))
        const current = hashes.get(meta.config)
        const stale = current.hash !== meta.hash || codeChanged(meta.sourceHash, current.sourceHash)
        info.discovery = stale ? 'inputs changed' : hint && !freshHint(hint) ? 'expired' : 'automatic'
        const untouched = digest(files.entry(settings.file).next ?? '') === meta.settings
        if (!untouched) info.settings = 'locally changed'
        if (stale || (hint && !freshHint(hint))) {
          info.action = 'refresh with add --auto'
          if (opts.fix && !altered && untouched && hint && Array.isArray(exclusions) && exclusions.length &&
              repairExclusions(ctx, form, settings.value, meta.config)) {
            // No regenerated files, launcher changes, approvals, installs or removals.
            files.save(settings)
            meta.settings = digest(files.entry(settings.file).next)
            files.save(stateDoc)
            info.repair = opts.check ? 'would clear stale exclusions' : 'cleared stale exclusions'
          }
        }
      }
      const saved = settings.value.skipServers
      const configured = Array.isArray(saved) && saved.length <= 4096 && saved.every(validServerName) ? saved : []
      const automatic = settings.value.autoDiscovery
      const applied = effectiveExclusions(ctx, form, configured, automatic, undefined, meta?.config)
      if (configured.length) {
        info.configuredExclusions = configured
        info.excluded = applied
      }
      if (opts.explain) {
        const names = new Set(configured)
        try {
          for (const [name] of probeEntries(ctx, meta?.config)) if (validServerName(name)) names.add(name)
        } catch { /* A dynamic host may not have a static inventory. */ }
        info.servers = [...names].sort().map(server => {
          const skip = applied.includes(server)
          const reason = !configured.includes(server) ? 'no exclusion' : automatic === undefined ? 'publisher settings' :
            skip ? 'verified automatic exclusion' : !freshHint(automatic) ? 'expired evidence' : 'changed or unverifiable evidence'
          return { server, discovery: skip ? 'skip' : 'check at runtime', reason }
        })
      }
      const { problems, notes } = diagnose(ctx, form, record, receipt, settings, opts)
      info.ready = !problems.length
      info.problems = problems.map(({ reason, fix }) => ({ reason, fix }))
      info.notes = notes
      details.set(info, problems)
      bundles.push(info)
    }
    const native = opts.explain ? HOSTS[id].native : undefined
    report.push({ host: id, bundles, offers, native })
  }
  if (opts.fix && !opts.check) contexts[0].files.commit()
  if (report.some(({ bundles }) => bundles.some(row => !row.ready))) process.exitCode = 1
  if (opts.json) return void console.log(JSON.stringify(report))
  for (const { host, bundles, offers, native } of report) {
    console.log(HOSTS[host].title + (bundles.length ? '' : ' (no bundled copies)'))
    for (const row of bundles) {
      console.log('  ' + [row.form, row.ready ? 'ready' : 'will not run', 'files ' + row.files, row.discovery, row.settings,
      row.excluded?.length ? 'skips ' + row.excluded.join(', ') : '', row.repair, row.action].filter(Boolean).join(' · '))
      for (const { reason, how = 'To fix it', fix } of details.get(row)) {
        console.log('    ' + reason)
        if (fix) console.log(`    ${how}: ${fix}`)
      }
      for (const note of row.notes) console.log('    ' + note)
      for (const item of row.servers ?? []) console.log('    ' + item.server + ' · ' + item.discovery + ' · ' + item.reason)
    }
    for (const [name, reason] of Object.entries(native ?? {})) console.log('  ' + name + ' · host support · ' + reason)
    if (offers.length) console.log('  Offered on request: ' + offers.join(', '))
  }
}

/** A folder outside the plugin for the files that let a host install it, one for each plugin folder. */
function tryFolder(dir) {
  const folder = path.join(fs.realpathSync(os.tmpdir()), 'agentpolyfill-try-' + digest(dir).slice(0, 12))
  if (!fs.lstatSync(folder, { throwIfNoEntry: false })) fs.mkdirSync(folder, { mode: 0o700 })
  // The name can be guessed, and on some systems other people write to the same temporary folder.
  const stat = fs.lstatSync(folder)
  if (!stat.isDirectory() || (process.getuid && stat.uid !== process.getuid())) throw Error(`${folder} is not a folder of yours. Remove it and run the command again.`)
  // The folder holds small files and links, so it is written afresh. Removing a link leaves the plugin alone.
  for (const name of fs.readdirSync(folder)) fs.rmSync(path.join(folder, name), { recursive: true, force: true })
  return folder
}

/**
 * Print the commands that load this plugin from the folder it is in, for each
 * host. Some hosts install from a marketplace only, so those get one in a
 * temporary folder, with a link to the plugin. Claude Code refuses a hooks
 * module it reaches through such a link, so it opens the folder itself, or a
 * copy when the plugin carries Apps, which works in installed plugins only.
 * Nothing is run and the plugin is left as it is.
 */
function tryPlugin(contexts, opts, hints) {
  let folder
  const reports = []
  for (const ctx of contexts) {
    const { id, dir, files, manifest } = ctx
    const host = HOSTS[id]
    const portable = id === 'hermes' ? files.json(withoutLinks(dir, 'mcp/plugin.json'), {}).value.name : undefined
    const name = portable || (host.manifest === 'plugin.yaml' ? yamlOwner(manifest.value) : manifest.value.name)
    if (typeof name !== 'string' || !/^(?:@[\w.-]+\/)?[\w][\w.-]*$/.test(name)) throw Error(`${host.title} needs a plugin name in ${shown(manifest.file)}, using letters, digits, dots and hyphens.`)
    const listed = name + '-try'
    const lines = [host.title]
    const broken = Object.entries(ctx.stateDoc.value.bundles ?? {}).filter(([form, record]) => {
      const receipt = readReceipt(ctx, record.folder, id, form)
      return diagnose(ctx, form, record, receipt, files.json(withoutLinks(receipt.root, 'bundle.json'), {}), opts).problems.length
    }).map(([form]) => form)
    if (broken.length) {
      lines.push(`The ${broken.join(', ')} ${broken.length === 1 ? 'copy' : 'copies'} for ${host.title} will not run yet. To see why, run:\n\n    ${command('doctor', located({ plugin: opts.plugin, hosts: opts.hosts }))}\n`)
    }
    const run = (...commands) => lines.push('', ...commands.map(line => '    ' + line), '')
    const place = to => windows ? `Copy ${dir} to ${to}` : undefined
    if (id === 'claude-code' && !ctx.stateDoc.value.bundles?.apps) {
      run('claude --plugin-dir ' + quoted(dir))
      lines.push('This loads the plugin for one session and installs nothing. An edit applies from the next session.')
    } else if (['claude-code', 'codex', 'copilot'].includes(id)) {
      folder ??= tryFolder(dir)
      const market = id === 'claude-code' ? path.join(folder, id) : folder
      const at = path.join(market, name)
      if (id === 'claude-code') {
        fs.cpSync(dir, at, { recursive: true, verbatimSymlinks: true, mode: fs.constants.COPYFILE_FICLONE, filter: from => path.basename(from) !== '.git' })
      } else if (!fs.lstatSync(at, { throwIfNoEntry: false })) fs.symlinkSync(dir, at, 'junction')
      const { description, version } = manifest.value
      const listing = id === 'codex' ?
        { name: listed, plugins: [{ name, source: { source: 'local', path: './' + name }, category: 'Developer Tools', policy: { installation: 'AVAILABLE' } }] } :
        { name: listed, owner: { name }, plugins: [{ name, source: './' + name, description, version }] }
      const file = path.join(market, { 'claude-code': '.claude-plugin', codex: '.agents/plugins', copilot: '.github/plugin' }[id], 'marketplace.json')
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, JSON.stringify(listing, null, 2) + '\n')
      const [cli, add, remove] = { 'claude-code': ['claude', 'install', 'uninstall'], codex: ['codex', 'add', 'remove'], copilot: ['copilot', 'install', 'uninstall'] }[id]
      run(`${cli} plugin marketplace add ${quoted(market)}`, `${cli} plugin ${add} ${name}@${listed}`)
      if (id === 'claude-code') lines.push('Then open a new session. Claude Code reads a copy of your plugin, made just now. After an edit, run this command again and open a new session.')
      if (id === 'codex') lines.push('Then open a new session. Codex keeps a copy of the plugin. After an edit, run the second line again and open a new session.')
      if (id === 'copilot') {
        const extensions = EXPERIMENTAL.some(form => ctx.stateDoc.value.bundles?.[form])
        lines.push(`Then open a new session${extensions ? ', with the option that loads plugin extensions:' : '.'}`)
        if (extensions) run('copilot --experimental')
        lines.push('Copilot CLI reads your folder, so an edit applies from the next session.')
      }
      lines.push('To take it out again:')
      run(`${cli} plugin ${remove} ${name}@${listed}`, `${cli} plugin marketplace remove ${listed}`)
    } else if (id === 'pi') {
      run('pi -e ' + quoted(dir))
      lines.push('This loads the plugin for one session and installs nothing. An edit applies from the next session.')
    } else if (id === 'opencode') {
      lines.push('In the opencode.json of a project you test in, name the folder:')
      run(`{ "plugins": [${JSON.stringify(dir)}] }`)
      lines.push('Then run opencode in that project. An edit applies once you open the project again. Take the line out when you are done.')
    } else if (id === 'muse') {
      run('muse plugins install ' + quoted(dir), 'muse plugins approve ' + name)
      lines.push(`Then open a new session. Muse Code keeps a copy of the plugin. After an edit, run muse plugins update ${name} and approve it again.`, 'To take it out again:')
      run('muse plugins remove ' + name)
    } else if (id === 'antigravity') {
      run('agy plugin install ' + quoted(dir))
      lines.push('Then open a new conversation. Antigravity keeps a copy of the plugin, so run the line again after an edit.', 'To take it out again:')
      run('agy plugin uninstall ' + name)
    } else if (id === 'hermes') {
      const plugins = '"${HERMES_HOME:-$HOME/.hermes}/plugins/' + name + '"'
      run(...(windows ? [place('the plugins folder of your Hermes home, as ' + name)] : [`mkdir -p ${plugins}`, `cp -R ${quoted(dir)}/. ${plugins}`]), 'hermes plugins enable ' + name)
      lines.push('Then open a new session. After an edit, copy the folder again.', 'To take it out again, run the line below and delete the copied folder:')
      run('hermes plugins disable ' + name)
    } else if (id === 'cursor') {
      const local = '~/.cursor/plugins/local/' + name
      run(...(windows ? [place(local)] : [`mkdir -p ${local}`, `cp -R ${quoted(dir)}/. ${local}/`]))
      lines.push('Then restart Cursor. After an edit, copy the folder again. To take it out again, delete the copied folder.', 'Grok Bot installs a plugin from its Git repository.')
    }
    reports.push(lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd())
  }
  const intro = 'None of these commands has been run.' + (folder ? ` The marketplace they name is in ${folder}, outside your plugin.` : '')
  console.log([intro, ...reports, ...hints].join('\n\n'))
}

/** What to tell the author when the hints --auto left are out of date. Copies ignore such hints and ask every server themselves. */
function staleHints(ctx, opts) {
  const checked = new Map()
  for (const { probe, folder } of Object.values(ctx.state.bundles ?? {})) {
    if (!probe) continue
    const { config, hash, sourceHash } = probe
    if (!checked.has(config)) {
      let current
      try { current = probeFingerprint(ctx, config) } catch { /* Declarations that cannot be read are not the ones it checked. */ }
      checked.set(config, current)
    }
    const current = checked.get(config)
    const hint = ctx.files.json(withoutLinks(ctx.dir, bundlePath(folder, 'installed folder') + '/bundle.json'), {}).value.autoDiscovery
    const changed = !current || current.hash !== hash || codeChanged(sourceHash, current.sourceHash)
    if (!changed && (!hint || freshHint(hint))) continue
    return `${HOSTS[ctx.id].title}: ${changed ? 'your MCP servers changed since --auto looked at them' : 'the hints --auto left about your MCP servers are more than 7 days old'}. ` +
      (hint ? 'Until the hints are renewed, the copies here ask each server what it supports. ' : '') + 'To look at the servers again, run:\n\n    ' +
      command('update', ['--auto', ...(hint ? ['--probe'] : []), ...(config ? ['--probe-config', config] : []), ...located({ ...opts, hosts: [ctx.id] })])
  }
}

function canPrune(ctx, form, record, profile) {
  // Only complete live answers from every server can take a copy out.
  if (!profile?.asked || profile.incomplete || !record.probe?.managed || profile.recommended.has(form) ||
      record.probe.config !== profile.config || !DETECTABLE.includes(form)) return false
  // A development config can stand in for a dynamically registered server.
  // Never let a partial override remove support for another declared server.
  if (borrowed(ctx, profile.config)) return false
  if (profile.config && !IN_CODE.includes(ctx.id) && probeEntries(ctx).some(([name]) => !profile.inventory.has(name))) return false
  const receipt = readReceipt(ctx, record.folder, ctx.id, form)
  if (!receipt.doc.text || !Object.keys(receipt.owned).length) return false
  if (Object.entries(receipt.owned).some(([name, hash]) =>
    !matchesHash(ctx.files.entry(withoutLinks(receipt.root, name)).next, hash, !receipt.releaseFiles.has(name)))) return false
  const settings = ctx.files.entry(withoutLinks(receipt.root, 'bundle.json')).next
  if (digest(settings ?? '') !== record.probe.settings) return false
  if (ctx.id === 'codex') {
    if (ctx.state.unified && ['tasks', 'files'].includes(form)) return matchesPair(ctx)
    const { servers } = codexConfig(ctx)
    for (const key of record.serverKeys ?? []) {
      const edit = record.edits?.find(e => e.path?.[0] === 'mcpServers' && e.path[1] === key)
      if (!edit || !isDeepStrictEqual(servers[key], edit.value)) return false
    }
  }
  return true
}

/** The servers each copy already leaves out, with the evidence that still holds for them. */
function keptExclusions(ctx, config) {
  const kept = new Map()
  for (const [form, record] of Object.entries(ctx.state.bundles ?? {})) {
    if (!DETECTABLE.includes(form)) continue
    try {
      const { skipServers, autoDiscovery } = ctx.files.json(withoutLinks(ctx.dir, bundlePath(record.folder, 'installed folder') + '/bundle.json'), {}).value
      if (!Array.isArray(skipServers) || autoDiscovery === undefined) continue
      const evidence = new Map()
      kept.set(form, { names: effectiveExclusions(ctx, form, skipServers, autoDiscovery, evidence, config, true), evidence })
    } catch { /* Settings that cannot be read are reported where the copy is refreshed. */ }
  }
  return kept
}

/**
 * Carry a copy's exclusions through a run that read code only. Such a run
 * never leaves another server out. It serves one again when its code uses the
 * extension or the evidence against it no longer holds. A list without
 * evidence is the author's own and stays as it is.
 */
function carryExclusions(settings, profile, extension) {
  const { skipServers, autoDiscovery } = settings
  if (!Array.isArray(skipServers)) return
  if (autoDiscovery === undefined) return skipServers.filter(name => profile.uses.get(name)?.has(extension))
  const { names = [], evidence = new Map() } = profile.exclusions.get(extension) ?? {}
  const keep = names.filter(name => !profile.uses.get(name)?.has(extension))
  delete settings.skipServers
  delete settings.autoDiscovery
  if (!keep.length) return
  // The Codex launcher for Skills changes a declaration, and the evidence names the one that is installed.
  for (const name of keep) evidence.set(name, { ...evidence.get(name), hash: profile.inputs.get(name)?.hash ?? evidence.get(name).hash })
  settings.skipServers = keep
  settings.autoDiscovery = automaticHint(autoDiscovery.expiresAt, keep, evidence)
}

const inWords = items => items.join(', ').replace(/, ([^,]*)$/, ' and $1')
const hostsOf = urls => [...new Set([...urls].map(url => new URL(url).hostname))]
const asksWhom = launches => {
  const hosts = hostsOf(launches.filter(({ url }) => url).map(({ url }) => url))
  const names = [...new Set(launches.filter(({ url }) => !url).map(({ name }) => name))]
  return [names.length && 'starts ' + inWords(names), hosts.length && 'contacts ' + inWords(hosts)].filter(Boolean).join(names.length > 1 ? ', and ' : ' and ')
}

/** Why one server's code or its answer leaves open what it supports. */
function openQuestion({ source, gap, result, error, launch, asked }) {
  if (asked && gap?.why !== 'off') {
    const host = launch?.url && new URL(launch.url).hostname
    if (!launch) return 'this command cannot ask it, because the app gives it a sign-in or settings of its own'
    if (result?.dynamic) return 'its tools can change while it runs, so each copy keeps asking it'
    if (result) return 'its answer was not complete'
    if (!host) return 'it did not answer as an MCP server when it was started'
    if ([401, 403].includes(error?.status)) return `${host} asks for a sign-in, and this command has none to give`
    if (error?.status) return `${host} answered with HTTP status ${error.status}`
    if (/redirect/.test(error?.cause?.message)) return `${host} redirects to another address, and this command follows none`
    if (error?.name === 'AbortError') return `${host} gave no answer within ${PROBE_WAIT / 1000} seconds`
    return error?.message === 'fetch failed' ? `${host} could not be reached` : `${host} did not answer as an MCP server`
  }
  if (gap) {
    if (gap.why === 'address') return `the plugin has only its address, at ${gap.host}. Nothing in this repository says which code runs there`
    if (gap.why === 'hidden address') return 'the app fills in part of its address'
    if (gap.why === 'hidden command') return 'the app fills in part of its command'
    if (gap.why === 'outside') return "its working folder is outside the plugin's folder"
    if (gap.why === 'option') return 'its command has an option that --auto does not know, so the file it starts is not clear'
    if (gap.why === 'package') return `it runs ${gap.name ? 'the package ' + gap.name + ',' : 'a package'} whose code is not in this repository`
    if (gap.why === 'script') return `${shown(gap.file)} names no script whose code is here`
    if (gap.why === 'off') return 'the plugin turns it off'
    if (gap.why === 'missing') return fs.lstatSync(gap.file, { throwIfNoEntry: false })?.isSymbolicLink() ? `${shown(gap.file)} is a link, which --auto does not follow` : `there is no ${shown(gap.file)} here to read`
    if (gap.why === 'duplicate') return 'more than one server has this name'
    return '--auto reads JavaScript, TypeScript and Python, and its command starts something else'
  }
  const file = shown(source.entry)
  const maybe = [...source.maybe].filter(form => !source.found.has(form)).sort()
  if (!source.files.size) return `${file} could not be read`
  if (source.lost === source.entry) return `${file} has parts that --auto could not read`
  if (maybe.length) return `${file} uses ${inWords(maybe)} only in some cases`
  const may = source.found.size ? 'it may use more, because ' : ''
  if (source.unresolved) return `${may}its code loads ${path.isAbsolute(source.lost) ? shown(source.lost) : source.lost}, which --auto could not read`
  if (!source.server) return `${file} sets up no MCP server that --auto recognizes`
  if (source.named.size) return `${may}${file} names ${inWords([...source.named].sort())} in a way that does not show whether the server uses ${source.named.size === 1 ? 'it' : 'them'}`
  return may + (source.dynamic ? `${file} decides part of what the server supports when it runs` : `${file} does not show the server's list of tools`)
}

/**
 * The servers that have only an address here, by address, with their names.
 * A list of servers that an earlier --auto run already chose copies for is not
 * asked about again.
 */
function onlyAddresses(contexts, config) {
  const found = new Map()
  for (const ctx of contexts) {
    try {
      const gaps = new Map(), entries = probeEntries(ctx, config)
      const { declarations } = probeFingerprint(ctx, config, { entries, gaps })
      if (Object.values(ctx.state.bundles ?? {}).some(({ probe }) => probe?.declarations === declarations)) continue
      for (const [name, server] of entries) {
        if (gaps.get(name)?.why !== 'address' || !validServerName(name) || entries.filter(([other]) => other === name).length > 1) continue
        const url = httpTarget(server)
        if (url) found.set(url, (found.get(url) ?? new Set()).add(name))
      }
    } catch { /* The run itself says what is wrong. */ }
  }
  return found
}

/** Ask a person at a terminal whether this run may contact those servers. */
function mayContact(servers) {
  const names = [...new Set([...servers.values()].flatMap(set => [...set]))]
  const one = names.length === 1
  console.log(`${inWords(names)} ${one ? 'is only an address' : 'are only addresses'} here, and nothing in this repository says which code runs there.`)
  return withTerminal(async ({ line }) => {
    for (;;) {
      const answer = (await line(`Contact ${inWords(hostsOf(servers.keys()))} once to see what ${one ? 'it supports' : 'they support'}? (y/N)`)).toLowerCase()
      if (['y', 'yes'].includes(answer)) return true
      if (['', 'n', 'no'].includes(answer)) return false
    }
  })
}

/**
 * Choose families for the plugin's servers from the author's own files. Only
 * --probe starts a server. A request goes out with --probe, or to an address
 * the author just agreed to.
 */
async function autoCapabilities(contexts, opts) {
  const override = opts['probe-config']
  const asked = !!opts.probe
  const jobs = new Map()
  const rows = []
  const profiles = new Map()
  for (const ctx of contexts) {
    const origins = new Map()
    const entries = probeEntries(ctx, override, origins)
    const servers = new Map()
    for (const [name, server] of entries) {
      if (!validServerName(name)) throw Error('Invalid server name in ' + HOSTS[ctx.id].title)
      servers.set(name, servers.has(name) ? undefined : server)
    }
    if (!servers.size) {
      console.error(HOSTS[ctx.id].title + ': no publisher servers found. Use --auto --probe-config <file> for servers registered in code.')
      continue
    }
    const lender = borrowed(ctx, override)
    if (lender) console.error(`${HOSTS[ctx.id].title}: servers are registered in code here, so --auto read the ones declared for ${HOSTS[lender.id].title}.`)
    const inputs = new Map(), sources = new Map(), gaps = new Map()
    profiles.set(ctx.id, {
      config: override, inputs, asked, ...probeFingerprint(ctx, override, { entries, inputs, origins, sources, gaps }),
      // An inventory holds complete live answers only. Settled servers also count those whose code says everything.
      inventory: new Map(), settled: new Set(), uses: new Map(), exclusions: keptExclusions(ctx, override),
      recommended: new Set(), noTools: new Set(), withTools: new Set(), incomplete: false, lent: !!lender
    })
    for (const [name, server] of servers) {
      const inspectApps = !!(HOSTS[ctx.id].names.apps || ctx.state.bundles?.apps)
      let launch
      try {
        const url = httpTarget(server)
        launch = url ? { url, owner: (lender ?? ctx).id, name } : probeLaunch(ctx, name, server, override)
      } catch { /* Needs host configuration. */ }
      // A shared manifest or several aliases can name the same process.
      const agreed = !asked && !!opts.contact?.has(launch?.url)
      const key = asked ? launch && JSON.stringify(launch) : agreed && launch.url
      if (key && !jobs.has(key)) jobs.set(key, { launch, inspectApps: false })
      if (key && inspectApps) jobs.get(key).inspectApps = true
      rows.push({ id: ctx.id, name, asked: asked || agreed, launch: launch && { ...launch, name }, job: key ? jobs.get(key) : undefined, inspectApps,
        source: server && sources.get(name), gap: server ? gaps.get(name) : { why: 'duplicate' } })
    }
  }
  if (!rows.length) throw Error('No servers to inspect. Name the families without --auto to install them directly.')
  if (!asked) {
    console.log(jobs.size ? `Read your files. Asking ${inWords(hostsOf(jobs.keys()))} what ${jobs.size === 1 ? 'it supports' : 'they support'}. No server is started.` :
      'Read your files only. No server was started or contacted.')
  } else if (jobs.size) console.error(`--probe asks your servers what they support, also with --check. It ${asksWhom(rows.filter(row => row.job).map(row => row.launch))}, and sends no sign-in.`)
  const queue = jobs.values()
  async function worker() {
    for (const job of queue) {
      try { job.result = await probeServer(job.launch, job.inspectApps) } catch (error) { job.error = error } // Never print child output or arguments.
    }
  }
  await Promise.all(Array.from({ length: Math.min(jobs.size, 4) }, worker))

  const known = new Map(), open = new Map()
  // One line serves every host whose servers say the same.
  const say = (list, { id, name }, text) => {
    if (!list.has(name)) list.set(name, new Map())
    list.get(name).set(text, [...(list.get(name).get(text) ?? []), id])
  }
  const lines = list => [...list].flatMap(([name, texts]) => [...texts].map(([text, ids]) =>
    '  ' + (texts.size > 1 ? inWords(ids.map(id => HOSTS[id].title)) + ' / ' : '') + name + text))
  const unread = []
  for (const row of rows) {
    const { id, name, job, source, inspectApps } = row
    const profile = profiles.get(id)
    const result = row.result = job?.result
    row.error = job?.error
    // A complete live answer is the last word. Without one, the code can add a family and never take one away.
    const answered = !!result && !result.incomplete
    const found = new Set([...(result?.found ?? []), ...(answered ? [] : source?.found ?? [])])
    const read = !!source && source.server && !source.dynamic && !(inspectApps && source.tools && !source.listed)
    const settled = row.asked ? answered && !result.dynamic : read
    for (const form of found) profile.recommended.add(form)
    profile.uses.set(name, new Set([...found, ...(answered ? [] : source?.maybe ?? [])]))
    if (settled && !profile.lent) {
      profile.settled.add(name)
      if (asked) profile.inventory.set(name, result.found)
      if (id === 'codex' && !override && found.has('skills') && (row.asked ? result.noTools : !source.tools && !source.listed)) profile.noTools.add(name)
    }
    if (!asked && (source?.tools || source?.listed)) profile.withTools.add(name)
    if (!settled) profile.incomplete = true
    if (found.size || settled) {
      const code = source && shown(source.entry) + (source.via ? `, which ${shown(source.via)} runs at ${source.host}` : '')
      say(known, row, ` uses ${inWords([...found].sort()) || 'none'} (${result?.found.size || answered ? 'from its answer' : code})`)
    }
    if (!settled) {
      say(open, row, `: ${openQuestion(row)}.`)
      unread.push(row)
    }
  }
  if (known.size) console.log((asked ? 'What your servers support:\n' : '') + lines(known).join('\n'))
  if (!unread.length) return profiles

  // What is left for the author, with the exact commands for it.
  const heading = unread.every(row => row.asked) ? 'What your servers did not say:' : unread.some(row => row.asked) ? 'What is still open:' : 'What your files do not say:'
  const text = [heading + '\n' + lines(open).join('\n')]
  const used = new Set([...rows.flatMap(row => [...(row.source?.files.keys() ?? [])])])
  const possible = !asked && unread.some(({ gap }) => gap?.why === 'address') ? possibleServers(repositoryOf(contexts[0].dir), used, new Map()) : []
  // Each host has a row for the same server.
  const count = list => new Set(list.map(({ name }) => name)).size
  const addresses = count(unread.filter(({ gap }) => gap?.why === 'address'))
  if (!asked && unread.some(({ gap }) => ['address', 'package'].includes(gap?.why)) && repositoryOf(contexts[0].dir).files().limited) {
    text.push('This repository has more folders than --auto looks through, so it may have missed the code.')
  }
  for (const scan of possible) text.push(`${shown(scan.entry)} uses ${inWords([...scan.found].sort())}. If that is the code at ${addresses === 1 ? 'that address' : 'one of these addresses'}, name what it uses.`)
  const more = override ? ['--probe-config', override] : []
  // A server that was down can answer later. One that wants a sign-in will not.
  const again = !asked && unread.filter(row => row.asked && row.error && ![401, 403].includes(row.error.status))
  const askable = asked ? [] : [...again, ...unread.filter(row => !row.asked && row.launch)]
  if (askable.length) {
    const picks = opts.picks.map(({ name, hosts }) => name + (hosts ? '@' + hosts.join(',') : ''))
    text.push(`To ask ${askable.length === again.length ? 'again' : 'your servers'}, run the line below. It ${asksWhom(rows.filter(row => row.launch).map(row => row.launch))}:\n\n    ${command('add', [...picks, '--auto', '--probe', ...more, ...located(opts)])}`)
  }
  // A copy the plugin already has needs no naming again.
  const has = new Set(contexts.flatMap(ctx => Object.keys(ctx.state.bundles ?? {})))
  // Name only what the hosts of this plugin have a polyfill for.
  const carried = DETECTABLE.filter(form => contexts.some(({ id }) => HOSTS[id].names[form] || (id === 'cursor' && form !== 'apps')))
  const guess = [...new Set([...possible.flatMap(scan => [...scan.found]), ...unread.flatMap(({ source }) => [...(source?.maybe ?? []), ...(source?.named ?? [])])])].filter(form => carried.includes(form) && !has.has(form) && ![...profiles.values()].some(profile => profile.recommended.has(form))).sort()
  const chosen = [...profiles.values()].some(profile => profile.recommended.size)
  if (!opts.picks.length && carried.length && (guess.length || !has.size && !chosen)) {
    const names = guess.length ? guess : [carried.includes('events') ? 'events' : carried[0]]
    text.push(`If you know what ${count(unread) === 1 ? 'it uses' : 'they use'}, name it${guess.length ? '' : ` (${inWords(carried).replace(' and ', ' or ')}). For example`}:\n\n    ${command('add', [...names, ...located(opts)])}`)
  }
  opts.unsettled = text.join('\n\n')
  return profiles
}

function validServerName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 256 && !/[\x00-\x1f\x7f]/.test(name)
}

// A publisher supplies an exhaustive list for each named server. An omitted
// server stays discoverable. An inventory never grants permission or runs a server.
function serverCapabilities(file) {
  const data = fs.readFileSync(file, 'utf8')
  if (Buffer.byteLength(data) > 256 * 1024) throw Error('Capability manifest is too large.')
  let root
  try { root = JSON.parse(data) } catch (error) { throw Error(`${file} is not valid JSON (${error.message}).`) }
  object(root, file)
  const servers = Object.entries(object(root.servers, file + ' servers'))
  const result = new Map()
  const known = DETECTABLE
  for (const [name, declaration] of servers) {
    if (!validServerName(name)) throw Error('Invalid server name in ' + file)
    if (!Array.isArray(declaration) || declaration.some(id => !known.includes(id))) {
      throw Error(`Declare ${name} as an array of extensions from ${known.join(', ')}.`)
    }
    result.set(name, new Set(declaration))
  }
  if (!result.size) throw Error('Declare at least one server in ' + file)
  return result
}

/** Why copies stay that nothing in this run asked for, and how to take them out. */
function keptBecause(ctx, profile, forms, opts) {
  if (profile.lent) return '. Its servers are registered in code, and the list --auto read can differ from them.'
  if (profile.asked) return ', because a server gave no complete answer or the copy changed.'
  if (profile.incomplete) return ", because your files do not say everything your servers support."
  return `, which ${forms.length === 1 ? 'was' : 'were'} not found in your servers' code${opts.contact?.size ? ' or answers' : ''}. To take ${forms.length === 1 ? 'it' : 'them'} out, run:\n\n    ` +
    command('remove', [...forms.map(form => form + '@' + ctx.id), ...located({ plugin: opts.plugin, hosts: [] })])
}

/** `contact` holds the addresses a person let this run ask, once the question was put. */
async function main(input = process.argv.slice(2), contact) {
  input = commandFirst(input)
  const verb = VERBS.includes(input[0]) ? input[0] : undefined
  const args = verb ? input.slice(1) : input
  if (verb) {
    // --check is also a dry run of an add, update or removal.
    const modes = { doctor: [], try: [], add: [], update: [], list: ['--list'], check: ['--remove'], remove: ['--remove'], help: [], version: [] }
    if (args.includes('--catalog') || ['--list', '--remove'].some(flag => args.includes(flag) && !modes[verb].includes(flag)) ||
        (['list', 'help', 'version'].includes(verb) && args.includes('--check')) ||
        (verb !== 'version' && args.includes('--version'))) throw conflict()
    if (['list', 'check', 'remove', 'help', 'version'].includes(verb)) args.unshift('--' + verb)
  } else {
    const word = input[firstWord(input)] ?? ''
    // A word that is closer to a polyfill's name is left for the check that knows the source's own.
    const meant = !/^[a-z]+$/.test(word) || FORMS.has(word) ? undefined :
      Object.hasOwn(MEANT, word) ? MEANT[word] : closest(word) ? undefined : closest(word, VERBS)
    if (meant) throw Error(`There is no "${word}" command. Did you mean ${meant}? See ${command('help', [], { fragment: true })}.`)
  }
  if (args.includes('--version')) {
    if (args.some(arg => arg !== '--version' && arg !== '--no-input')) throw conflict()
    return void console.log(pkg?.version ?? 'This script is not installed from npm.')
  }
  if (args.includes('--help') || args.includes('-h')) {
    process.stdout.write(args.includes('--all') ? USAGE : HELP)
    if (args.includes('--host')) {
      const opts = options(args.filter(arg => !['--help', '-h', '--all'].includes(arg)))
      for (const id of opts.hosts) {
        console.log('\n' + HOSTS[id].title + '\n' + (await availableForms(id, sourceFor(opts, id))).join('\n'))
      }
    }
    return
  }
  // For the checks that compare this table with each host's catalog.
  if (args.includes('--catalog')) {
    return void process.stdout.write(JSON.stringify(Object.fromEntries(Object.entries(HOSTS).map(([id, host]) => [id, host.names]))) + '\n')
  }
  const opts = options(args, verb)
  if (opts.capabilities) {
    if (opts.remove || opts.list || opts.offer) throw conflict()
    opts.inventory = serverCapabilities(opts.capabilities)
    if (!opts.picks.length && verb !== 'update') {
      const recommended = [...new Set([...opts.inventory.values()].flatMap(set => [...set]))].sort()
      if (!recommended.length) return void console.log('No declared extensions to add. Nothing was changed.')
      console.log('Declared extensions: ' + recommended.join(', '))
      opts.picks.push(...recommended.map(name => ({ name })))
    }
  }
  // An agent that runs commands in a terminal of its own says so in its environment.
  const agent = ['AI_AGENT', 'CLAUDECODE', 'CODEX_SANDBOX', 'CURSOR_AGENT', 'GEMINI_CLI'].some(name => process.env[name])
  const canAsk = !fromStdin && process.stdin.isTTY && process.stdout.isTTY && !process.env.CI && !agent && !opts['no-input']
  // A person at a terminal who names no polyfill is asked: after "add", or on a first run that says nothing else to do.
  const mayGuide = canAsk && !opts.auto && !opts.picks.length && !opts.list && !opts.remove &&
    (verb === 'add' || (!verb && !opts.check && !opts.scoped.size && !opts.lists.length))
  if (verb === 'add' && !opts.auto && !opts.picks.length && !canAsk) {
    throw Error(`Name a polyfill to add it, for example:\n\n    ${command('add', ['events', ...located(opts)])}`)
  }
  let dir
  try { dir = fs.realpathSync(opts.plugin ?? process.cwd()) } catch {
    throw Error(`There is no folder ${opts.plugin}. Give --plugin your plugin's folder.`)
  }
  if (!fs.statSync(dir).isDirectory()) throw Error(`${opts.plugin} is a file. Give --plugin your plugin's folder.`)
  const writes = verb === 'doctor' ? opts.fix && !opts.check : verb !== 'try' && !opts.list && !opts.check
  if (writes || interrupted(dir)) await lockPlugin(dir)
  if (writes) recoverRun(dir)
  else {
    // A run that finished in the meantime left no journal.
    const stopped = interrupted(dir)
    lock?.release()
    if (stopped) throw Error('An earlier run was stopped while it changed files here. Run the same add, update or remove command again. It puts the files back first.')
  }
  // A person at a prompt holds nobody up. The run that follows the answers takes the lock again.
  if (mayGuide) lock?.release()
  const files = new Files(dir)
  const collection = !fs.existsSync(path.join(dir, 'plugin.yaml')) &&
    ['mcp/plugin.json', 'runtime/plugin.yaml'].some(file => fs.existsSync(path.join(dir, file)))
  function readManifest(host) {
    if (host === HOSTS.hermes && collection) {
      const file = withoutLinks(dir, 'runtime/plugin.yaml')
      if (files.entry(file).next) return files.text(file)
      return { file, plain: true, value: '', text: '' }
    }
    const file = pluginPath(dir, host.manifest)
    if (!files.entry(file).next) {
      throw Error(`There is no ${shown(file)}. ${host.title} reads a plugin from that file, so create it before you set up ${host.title} here. Nothing was changed.`)
    }
    if (host.manifest === 'plugin.yaml') return files.text(file)
    const manifest = files.json(file)
    object(manifest.value, file)
    return manifest
  }

  // Polyfills named without @ go to the hosts given with --host, or to the
  // plugin manifests found here. A polyfill named with @ goes to its hosts.
  const named = new Set([...opts.hosts, ...opts.picks.flatMap(pick => pick.hosts || [])])
  const base = []
  const maybe = []
  // The guide asks about a host whose file is here and does not say which host it is for.
  const unsure = []
  const present = (id, host) => (id === 'hermes' && collection) || fs.existsSync(path.join(dir, host.manifest)) &&
    (!host.beside || host.beside.some(entry => fs.existsSync(path.join(dir, entry))))
  for (const [id, host] of Object.entries(HOSTS)) {
    const found = present(id, host)
    // A host an earlier run set up is known from its record, with no need to name it again.
    const known = found && fs.existsSync(statePath(id, dir))
    // A host named anywhere needs its manifest, found or not.
    const manifest = (named.has(id) || (found && !opts.hosts.length)) && readManifest(host)
    if (opts.hosts.length) {
      if (opts.hosts.includes(id)) base.push(id)
    } else if (known) {
      base.push(id)
    } else if (found && host.explicit) {
      unsure.push(id)
      // A Pi package is not an OpenCode plugin unless its author says so.
      if (!named.has(id) && (id !== 'opencode' || !Object.hasOwn(manifest.value, 'pi'))) maybe.push(id)
    } else if (found && (!host.detect || host.detect(manifest.value))) base.push(id)
  }
  // One manifest name can belong to two hosts. Once one of them is set up or named, the other is not suggested.
  const taken = new Set([...base, ...named].map(id => HOSTS[id].manifest))
  const suggest = maybe.filter(id => !taken.has(HOSTS[id].manifest))
    .map(id => `Found ${HOSTS[id].manifest}. If this is also a plugin for ${HOSTS[id].title}, add --host ${id}.`)
  // The suggestion belongs with a run that adds a polyfill without saying where.
  const hints = (opts.auto || verb === 'try' || opts.picks.some(pick => !pick.hosts)) && !opts.remove && !opts.hosts.length ? suggest : []
  const general = !opts.picks.length || opts.picks.some(pick => !pick.hosts)
  if (general && !base.length && !(mayGuide && unsure.length)) {
    // mcp_config.json is Antigravity's own file.
    const likely = maybe.includes('antigravity') && fs.existsSync(path.join(dir, 'mcp_config.json')) ? ['antigravity'] : maybe
    throw Error(`No plugin was found in ${dir}. The command looks there for .claude-plugin/plugin.json, .codex-plugin/plugin.json, .muse-plugin/plugin.json, a package.json with a "pi" key, or plugin.yaml beside __init__.py. Run it in your plugin's folder, give the folder with --plugin, or name a host with --host.` +
      (likely.length ? '\n' + likely.map(id => `Found ${HOSTS[id].manifest}${likely !== maybe ? ' and mcp_config.json' : ''}. Use --host ${id} to set up ${HOSTS[id].title}.`).join('\n') : '') + '\nNothing was changed.')
  }
  const selected = Object.keys(HOSTS).filter(id => named.has(id) || (general && base.includes(id)))

  if (opts.offer && selected.includes('cursor')) throw Error('Cursor and Grok Bot support bundling only. Leave out --offer.')
  if ((opts.unified || opts['no-unified']) && !selected.includes('codex')) throw Error('--unified and --no-unified require Codex.')

  /** What an earlier run set up for one host: bundled copies and install offers. */
  function recorded(id) {
    const state = object(files.json(statePath(id, dir), {}).value, statePath(id, dir))
    let bundles = Object.keys(object(state.bundles ?? {}, 'bundles'))
    if (state.folder) {
      const extension = files.json(withoutLinks(dir, bundlePath(state.folder, 'installed folder') + '/' + RECEIPT), {}).value.extension
      if (typeof extension === 'string') bundles = [extension]
    }
    const names = offeredNames({ id, dir, files, state, manifest: readManifest(HOSTS[id]) })
    const offers = Object.entries(HOSTS[id].names).filter(([form, name]) => names.includes(name) && !bundles.includes(form)).map(([form]) => form)
    return { state, bundles, offers }
  }
  const before = new Map(selected.map(id => [id, recorded(id)]))
  /** The host whose declared servers --auto reads for one that registers them in code. */
  function lender(id) {
    if (!IN_CODE.includes(id)) return
    for (const [other, host] of Object.entries(HOSTS)) {
      if (IN_CODE.includes(other) || !present(other, host) || (host.explicit && !named.has(other) && !fs.existsSync(statePath(other, dir)))) continue
      try {
        const ctx = { id: other, dir, files, manifest: readManifest(host), state: recorded(other).state }
        if (probeEntries(ctx).length) return ctx
      } catch { /* A run for that host reports what is wrong with its files. */ }
    }
  }
  if (verb === 'doctor' || verb === 'try') {
    const contexts = selected.map(id => ({ id, dir, files, manifest: readManifest(HOSTS[id]), stateDoc: files.json(statePath(id, dir), {}), ...before.get(id), lender: lender(id) }))
    return verb === 'try' ? tryPlugin(contexts, opts, hints) : doctor(contexts, opts)
  }
  const hostSource = id => sourceFor(opts, id, before.get(id).state.ref)
  if (opts.list) {
    const reports = await Promise.all(selected.map(id => listing(dir, files, id, before.get(id), hostSource(id))))
    return void console.log(reports.join('\n\n'))
  }

  const empty = [...before.values()].every(({ bundles, offers }) => !bundles.length && !offers.length)
  if (mayGuide && (verb === 'add' || empty)) {
    const context = id => ({ id, dir, files, manifest: readManifest(HOSTS[id]), state: recorded(id).state, lender: lender(id) })
    const replay = await guided(dir, files, base, unsure, recorded, opts, args, context)
    if (replay) return main(['add', ...replay])
    return
  }
  if (mayGuide) return main([...input, '--no-input'])
  if (canAsk && opts.auto && !contact && !opts.probe && !opts['source-only'] && !opts.picks.length) {
    const servers = onlyAddresses(selected.map(id => ({ id, dir, files, manifest: readManifest(HOSTS[id]), state: before.get(id).state, lender: lender(id) })), opts['probe-config'])
    if (servers.size) {
      // As in the guide, a question holds nobody up. The run after the answer takes the lock and reads the files again.
      lock?.release()
      return main(input, new Set(await mayContact(servers) ? servers.keys() : []))
    }
  }
  opts.contact = contact
  if (opts.offer && !opts.picks.length) {
    const replaced = [...new Set([...before.values()].flatMap(({ bundles }) => bundles))]
    if (replaced.length) {
      throw Error(`--offer would replace the ${replaced.join(', ')} ${replaced.length === 1 ? 'copy' : 'copies'} with a question to install ${replaced.length === 1 ? 'it' : 'them'}. Name what to offer, for example:\n\n    ${command('add', ['--offer', replaced[0], ...located({ plugin: opts.plugin, hosts: opts.hosts })])}\n\nNothing was changed.`)
    }
  }

  const sources = new Map(selected.map(id => [id, hostSource(id)]))
  const contexts = selected.map(id => ({ id, dir, files, manifest: readManifest(HOSTS[id]), state: before.get(id).state, lender: lender(id) }))
  const prune = new Set()
  if (opts.auto) {
    opts.profiles = await autoCapabilities(contexts, opts)
    for (const ctx of contexts) {
      const profile = opts.profiles.get(ctx.id)
      if (!profile) continue
      const fresh = probeFingerprint(ctx, profile.config)
      if (profile.hash !== fresh.hash || profile.sourceHash !== fresh.sourceHash) throw Error('The server scripts changed during discovery. Retry --auto.')
      const kept = []
      for (const [form, record] of Object.entries(ctx.state.bundles ?? {})) {
        if (!record.probe?.managed || profile.recommended.has(form) || opts.picks.length) continue
        if (!canPrune(ctx, form, record, profile)) kept.push(form)
        else if (opts.prune) prune.add(ctx.id + '/' + form)
        else console.log(HOSTS[ctx.id].title + ': ' + form + ' is no longer detected. Use --auto --probe --prune to remove it.')
      }
      if (kept.length) console.log(HOSTS[ctx.id].title + ': kept ' + inWords(kept) + keptBecause(ctx, profile, kept, opts))
    }
  } else if (!opts.remove && !opts.capabilities && !opts.picks.length) {
    hints.push(...contexts.map(ctx => staleHints(ctx, opts)).filter(Boolean))
  }

  // The pairs this run works on.
  const wanted = new Map(selected.map(id => [id, new Set()]))
  const explicit = new Set()
  const everything = id => [...before.get(id).bundles, ...before.get(id).offers]
  // A run that names no polyfill refreshes what is there in the form it has. An offer becomes a copy only when its polyfill is named.
  const keptOffers = new Set()
  if (!opts.picks.length) {
    for (const id of selected) {
      for (const form of everything(id)) wanted.get(id).add(form)
      for (const form of before.get(id).offers) keptOffers.add(id + '/' + form)
    }
    if (opts.auto) {
      for (const [id, { recommended }] of opts.profiles) {
        for (const form of recommended) wanted.get(id).add(form)
      }
    }
    if (!opts.scoped.size && !opts.lists.length && ![...wanted.values()].some(forms => forms.size)) {
      if (opts.auto) {
        if (opts.unsettled) throw Error('No polyfill was chosen. ' + opts.unsettled + '\n\nNothing was changed.')
        return void console.log('There is no polyfill to add. Nothing was changed.')
      }
      // A check of a plugin with nothing set up has nothing a run would change.
      if (opts.check) return void console.log('Nothing is set up here, so a run would change no file.')
      throw Error(`Nothing is set up in ${shown(dir) === '.' ? 'this plugin' : shown(dir)}, so there is nothing to refresh. Name a polyfill to add it, for example:\n\n    ${command('add', ['events'])}\n\n${command('help', [], { fragment: true })} lists the polyfills, the hosts and the options.`)
    }
  }
  for (const pick of opts.picks) {
    for (const id of pick.hosts || base) {
      if (pick.name === 'all') {
        for (const form of everything(id)) wanted.get(id).add(form)
        continue
      }
      const form = safeKey(FORMS.get(pick.name) || pick.name)
      wanted.get(id).add(form)
      if (pick.hosts) explicit.add(id + '/' + form)
    }
  }
  if (opts.remove) {
    for (const [id, forms] of wanted) {
      for (const form of forms) {
        if (FORMS.has(form) || everything(id).includes(form)) continue
        const near = closest(form)
        throw Error(`Unknown polyfill "${form}".${near ? ` Did you mean ${near}?` : ''} The polyfills are ${EXTENSIONS.join(', ')}. Nothing was changed.`)
      }
    }
  }
  const manifests = new Map()
  const bundleable = new Set()
  if (!opts.remove) {
    const usable = new Set()
    const selectedForms = new Set([...wanted.values()].flatMap(forms => [...forms]))
    for (const [form, flags] of opts.scoped) {
      if (!selectedForms.has(form)) throw Error(`${[...flags][0]} names ${form}, which is not part of this run. Nothing was changed.`)
      choice(opts, form, 'ask')
      choice(opts, form, 'combine')
    }
    for (const [id, forms] of wanted) {
      for (const form of forms) {
        if (prune.has(id + '/' + form)) {
          usable.add(form)
          continue
        }
        const kept = keptOffers.has(id + '/' + form)
        const bundle = !opts.offer && !kept && await bundleManifest(sources.get(id), form, id)
        // Automatic selection only adds published bundles. Keep existing
        // choices, including offers, until the author explicitly changes them.
        if (opts.auto && !opts.picks.length && !everything(id).includes(form) && (!bundle || bundle.unpublished)) {
          console.log(HOSTS[id].title + ': skipped ' + form + '. ' + (HOSTS[id].native?.[form] || 'No published bundle for this host.'))
          forms.delete(form)
          continue
        }
        // The author is told when a polyfill they offer has gained a copy. A source that cannot say leaves the hint out.
        if (kept && !opts.offer && !opts.check) {
          const offered = await bundleManifest(sources.get(id), form, id).catch(() => undefined)
          if (offered && !offered.unpublished) bundleable.add(id + '/' + form)
        }
        if (bundle) {
          if (bundle.unpublished) {
            const meanwhile = Object.hasOwn(HOSTS[id].names, form) ? ` Until then, a run of its own with ${command('add', ['--offer', form + '@' + id], { fragment: true })} offers it instead.` : ''
            throw Error(`The ${form} copy for ${HOSTS[id].title} can be bundled once the release at ${bundle.unpublished} is published.${meanwhile} Nothing was changed.`)
          }
          if (bundle.settings?.fixed?.includes('ask') && choice(opts, form, 'ask') === false) {
            throw Error(`The ${form} copy always asks. Leave out --no-ask for ${form}. Nothing was changed.`)
          }
          manifests.set(id + '/' + form, bundle)
        }
        if (bundle || Object.hasOwn(HOSTS[id].names, form) || (!opts.offer && before.get(id).bundles.includes(form))) usable.add(form)
        else if (explicit.has(id + '/' + form) && FORMS.has(form)) throw Error(`${missing(id, form, await hostForms(id, sources.get(id)))} Nothing was changed.`)
      }
    }
    for (const forms of wanted.values()) {
      for (const form of forms) {
        if (usable.has(form) || FORMS.has(form)) continue
        const near = closest(form)
        throw Error(`Unknown polyfill "${form}".${near ? ` Did you mean ${near}?` : ''} The polyfills are ${EXTENSIONS.join(', ')}. Nothing was changed.`)
      }
    }
    if (opts.taskTools && !manifests.has('cursor/tasks')) throw Error('--task-tool needs a Cursor or Grok Bot Tasks bundle.')
    const copies = [...manifests.values()]
    for (const { flag, key } of opts.lists) {
      if (!copies.some(bundle => bundle.settings?.lists?.[key])) {
        throw Error(`No copy in this run uses the ${key} list. Leave out ${flag}. Nothing was changed.`)
      }
    }
    if (!usable.size) {
      if (opts.auto && !opts.picks.length) return void console.log([opts.unsettled, 'No bundles to add. Nothing was changed.'].filter(Boolean).join('\n\n'))
      const lines = []
      for (const [id, forms] of wanted) for (const form of forms) lines.push(missing(id, form, await hostForms(id, sources.get(id))))
      throw Error(`${lines.join('\n')}\nNothing was changed.`)
    }
    for (const form of opts.scoped.keys()) {
      if (!copies.some(bundle => bundle.extension === form)) throw Error(`There is no bundled copy of ${form} in this run to apply the option to. Nothing was changed.`)
    }
    if (!manifests.size && CHOICES.some(flag => opts[flag.slice(2)])) {
      throw Error('--ask, --no-ask, --combine and --no-combine require an available bundle. Nothing was changed.')
    }
  }

  // All hosts share a plan. Two edits to the same manifest build on each other.
  const reports = []
  let claudeReport
  let changed = false
  let left = false
  const tryable = []
  for (const id of selected) {
    const host = HOSTS[id]
    const forms = wanted.get(id)
    // A removal waiting on a step of the author's finishes on the next run.
    const waiting = opts.remove && ['claude-code', 'opencode'].includes(id) && before.get(id).state.offerHash && !before.get(id).offers.length
    if (!forms.size && !waiting) continue
    const source = sources.get(id)
    const done = new Notes()
    const todo = []
    const lines = []
    const names = []
    const manifest = readManifest(host)
    const ctx = {
      dir, files, manifest, names, todo, done, id, collection, hosts: selected, notes: [], explicitInventory: !!opts.capabilities,
      async offerBytes() {
        try { return await source.read(id + '/' + host.source, false, true) } catch (error) {
          if (opts.remove) return
          throw error
        }
      },
      save(doc, description, firstLine) {
        if (files.save(doc, firstLine, id === 'copilot' && !path.basename(doc.file).startsWith('.add-polyfill'))) {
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
    const state = files.json(statePath(id, dir), {})
    ctx.state = object(state.value, state.file)
    migrateBundle(ctx)
    if (id === 'codex') repairCodexServers(ctx)
    const wasUnified = id === 'codex' && !!ctx.state.unified
    if (wasUnified) splitCodexPair(ctx)
    const skillServers = id === 'codex' && planSkillsStdio(ctx, opts.profiles?.get(id), manifests.get('codex/skills'))
    if (id === 'hermes') migrateHermesRegister(ctx)
    if (opts['no-ref'] || (opts.ref === 'main' && !keepMainPin)) delete ctx.state.ref
    else if (opts.ref !== undefined) ctx.state.ref = opts.ref
    const bundles = () => ctx.state.bundles || {}
    const offered = new Set(before.get(id).offers)
    // A copy deleted by hand leaves its record and registration behind.
    const gone = Object.entries(bundles()).filter(([, record]) =>
      !fs.existsSync(withoutLinks(dir, bundlePath(record.folder, 'installed folder'))))
    const wrappers = new Map(Object.entries(bundles()).filter(([, record]) => record.wrapperEntry))
    const previousLists = new Map()
    // An offer a wrapper imports is taken out from under it, so the wrapper is written again without it.
    const removing = form => opts.remove || prune.has(id + '/' + form)
    const prepareWrappers = gone.some(([form]) => wrappers.has(form)) || [...forms].some(form => removing(form) ? wrappers.has(form) || (wrappers.size > 0 && offered.has(form)) :
      manifests.has(id + '/' + form) || (Object.hasOwn(host.names, form) && !opts['no-offer'] && (opts.offer || !Object.hasOwn(bundles(), form))))
    // Unwind outer wrappers first. Compose them in the same order after the offers.
    if (prepareWrappers) {
      for (const record of [...wrappers.values()].reverse()) undoEntry(ctx, record, previousLists)
    }
    for (const [form, record] of gone) {
      forgetBundle(ctx, form, record)
      wrappers.delete(form)
      lines.push(`${host.title}: the ${form} copy recorded in ${record.folder} is gone, so its registration was removed.`)
    }
    const bundledLines = []
    const formLines = new Map()
    for (const form of forms) {
      const name = Object.hasOwn(host.names, form) && host.names[form]
      const steps = todo.length
      const pending = () => todo.length > steps ? ' It starts working once the step below is done.' : ''
      if (removing(form)) {
        if (Object.hasOwn(bundles(), form)) {
          const { folder } = bundles()[form]
          const outcome = removeBundle(ctx, form)
          if (outcome === 'loaded') {
            lines.push(`${host.title}: ${form} is still loaded from ${folder}, so the copy stays until the step below is done.`)
          } else {
            wrappers.delete(form)
            lines.push(`${host.title}: ${form} removed. ` + (outcome === 'edited' ? `Its registration is gone. The files you changed are still in ${folder}.` :
              `The copy in ${folder} and its registration are gone.`), ...ctx.notes.splice(0))
          }
        } else if (name && offered.has(form)) {
          await removeOffer(ctx, name, true)
          ctx.offerRemoved = true
          const left = offeredNames({ ...ctx, manifest: readManifest(host) }).includes(name)
          lines.push(!left ? `${host.title}: ${form} removed. The plugin no longer offers to install ${name}.` :
            todo.length > steps ? `${host.title}: ${form} is still offered until the step below is done.` :
              `${host.title}: ${form} is still offered. The command could not tell its own changes from yours, so take ${name} out by hand.`)
        } else {
          lines.push(`${host.title}: ${form} is not set up. Nothing to remove.`)
        }
        continue
      }
      const bundle = manifests.get(id + '/' + form)
      if (bundle) {
        const record = bundles()[form] || {}
        if (name) await removeOffer(ctx, name)
        if (id === 'opencode' && Object.hasOwn(bundle.entry, 'modules')) record.owner = openCodeOwner(ctx, opts, record)
        if (record.probe?.managed) {
          const current = files.entry(withoutLinks(dir, record.folder + '/bundle.json')).next
          if (digest(current ?? '') !== record.probe.settings) record.probe.managed = false
          if (id === 'codex') {
            const { servers } = codexConfig(ctx)
            for (const key of record.serverKeys ?? []) {
              const edit = record.edits?.find(e => e.path?.[0] === 'mcpServers' && e.path[1] === key)
              if (!edit || !isDeepStrictEqual(servers[key], edit.value)) record.probe.managed = false
            }
          }
        }
        const installed = await installBundle(ctx, bundle, source, opts, record)
        const profile = opts.profiles?.get(id)
        if (profile && DETECTABLE.includes(form)) {
          const managed = !opts.picks.length && (!everything(id).includes(form) || record.probe?.managed === true)
          const settings = files.entry(withoutLinks(dir, record.folder + '/bundle.json')).next
          record.probe = { config: profile.config, hash: profile.hash, sourceHash: profile.sourceHash, declarations: profile.declarations, managed, settings: digest(settings ?? '') }
        } else if (opts.capabilities || opts.picks.length) delete record.probe
        if (!ctx.state.bundles) ctx.state.bundles = {}
        ctx.state.bundles[form] = record
        if (Object.hasOwn(bundle.entry, 'modules')) {
          record.wrapperEntry = bundle.entry
          wrappers.set(form, record)
        } else {
          wrappers.delete(form)
          delete record.wrapperEntry
          applyBundleEntry(ctx, bundle.entry, record, previousLists, form, bundle.tools, !bundle.settings?.lists?.origins && !bundle.settings?.lists?.registries, bundle.sessionStart)
        }
        if (record.dormant) lines.push('Codex: the inventory excludes every declared server from ' + form + '. Its launcher is omitted until setup finds an eligible server.')
        lines.push(`${host.title}: ${form} bundled, version ${installed.from && installed.from !== bundle.version ? installed.from + ' → ' : ''}${bundle.version}, ${installed.folder}. ${asked(id, installed.ask)}.` +
          (installed.combine ? '' : ' It does not combine with other copies.') + installed.listSummary + pending())
        todo.push(...installed.listSteps)
        bundledLines.push(lines.length - 1)
        formLines.set(form, lines.length - 1)
        if (installed.corrected) lines.push(`  The ${form} copy always asks, so ask in ${installed.folder}/bundle.json was changed to true.`)
        // Hermes gives a plugin the right to start a turn only when the person grants it.
        if (id === 'hermes' && form === 'events') lines.push('  Each person grants allow_gateway_injection to your plugin once, and the copy offers no Events tools before that. /<your-plugin>-events gives them the command.')
        if (installed.moved) lines.push(`  Version ${bundle.version} is unchanged, but its published files differ from the copy this plugin had.`)
      } else if (!opts.offer && Object.hasOwn(bundles(), form)) {
        lines.push(`${host.title}: kept the installed ${form} bundle. The source has no manifest.`)
      } else if (!name) {
        lines.push(FORMS.has(form) ? missing(id, form, await hostForms(id, sources.get(id))) + ' Skipping it.' : `${host.title} has no polyfill for ${form}. Skipping it.`)
      } else if (opts['no-offer']) {
        lines.push(`${host.title}: ${form} skipped (no bundle).`)
      } else {
        if (Object.hasOwn(bundles(), form)) {
          if (id === 'codex' && !codexOfferServers(ctx.state, codexConfig(ctx).servers).length) {
            lines.push(`Codex: kept the installed ${form} bundle. An install offer needs a local stdio server.`)
            continue
          }
          deactivateBundle(ctx, form)
        }
        wrappers.delete(form)
        names.push(name)
        if (bundleable.has(id + '/' + form)) hints.push(`${host.title} can carry a copy of ${form} now. To bundle it in place of the offer, run: ${command('add', [form + '@' + id])}`)
      }
    }
    const steps = todo.length
    const skipped = (names.length || ctx.refreshOffer) && await host.setup(ctx)
    // The lines of copies that load only once the author has done a step.
    const waitingLines = []
    if (prepareWrappers) {
      for (const [form, record] of wrappers) {
        const count = () => todo.length + [...(ctx.wraps?.values() ?? [])].flat().length
        const before = count()
        applyBundleEntry(ctx, record.wrapperEntry, record, previousLists)
        if (count() > before && formLines.has(form)) waitingLines.push(formLines.get(form))
      }
      wrapSteps(ctx)
    }
    for (const name of names) {
      lines.push(skipped ? `${host.title}: ${name} skipped. ${skipped}` :
        ctx.pending ? `${host.title}: ${name} is not offered yet. ${ctx.pending}` :
          `${host.title}: ${name} offered. ${id === 'muse' ? 'People see a notice once with the lines that install it.' : 'People are asked once whether to install it.'}` +
          (todo.length > steps ? ' It starts working once the step below is done.' : ''))
    }
    if (id === 'opencode') dropOpenCodeOffer(ctx)
    if (id === 'claude-code' && (names.length || ctx.bundleChanged || ctx.offerRemoved || waiting)) {
      checkClaudeCopies(ctx)
      await configureClaudeHooks(ctx)
    }
    // A hooks module of the author's own loads the copy only once they add its lines.
    if (ctx.hookStep) waitingLines.push(...bundledLines)
    for (const index of waitingLines) {
      if (!lines[index].endsWith('is done.')) lines[index] += ' It starts working once the step below is done.'
    }
    if (id === 'codex' && !opts.remove) {
      codexDrift(ctx, todo)
      todo.push(...codexUnserved(ctx).steps)
    }
    if (skillServers?.size && bundles().skills?.serverKeys?.length) applySkillsStdio(ctx, skillServers, lines)
    if (id === 'codex' && !opts.remove) recordBareServers(ctx)
    for (const record of Object.values(bundles())) delete record.previousServers
    if (id === 'copilot' && (opts.remove || opts.prune) && (ctx.state.offerExtensions ?? before.get(id).offers.length > 0) &&
        manifest.value.extensions === 'extensions/' && emptyAfter(files, pluginPath(dir, 'extensions'))) {
      delete manifest.value.extensions
      delete ctx.state.offerExtensions
      ctx.save(manifest, 'removed the extensions folder')
    }
    sweepContainers(ctx)
    dropEmptyHooks(ctx)
    if (!Object.keys(bundles()).length) {
      delete ctx.state.bundles
      // With nothing left, the record of earlier runs has no use.
      if ((opts.remove || opts.prune) && !ctx.keepRecord && !offeredNames({ ...ctx, manifest: readManifest(host) }).length) {
        if (id === 'codex') {
          codexUnfork(ctx, lines)
          restoreBareServers(ctx)
        }
        for (const key of Object.keys(ctx.state)) delete ctx.state[key]
      }
    }
    if (id === 'codex' && !opts['no-unified'] && (opts.unified || wasUnified)) {
      if (bundles().tasks && bundles().files) {
        const why = unifyCodexPair(ctx)
        if (why) lines.push('Codex: kept separate helpers. ' + why)
        else lines.push('Codex: Tasks and Files share one launcher for this server. Each keeps its own approvals.')
      } else if (opts.unified) lines.push('Codex: sharing a launcher requires both Tasks and Files.')
    }
    if (ctx.state.containers) {
      // Kept last, so a run that takes the list out and puts it back writes the same record.
      const list = ctx.state.containers
      delete ctx.state.containers
      ctx.state.containers = list
    }
    if (!Object.keys(ctx.state).length && files.entry(state.file).next) removeFile(ctx, state.file, 'removed the record of earlier runs')
    else ctx.save(state, 'records setup')
    for (const file of done.keys()) {
      if (!files.changed(files.entry(file))) done.delete(file)
    }
    if (ctx.state.ref && !opts.from && !opts.remove) lines.push(`  The files come from AgentPolyfill at ${ctx.state.ref}.`)
    else if (source.packageDefault && !opts.remove) lines.push(source.packageDefault)
    if (id === 'claude-code' && (bundledLines.length || names.length && Object.keys(bundles()).length)) claudeReport = { lines, index: lines.length }
    if (id === 'copilot' && bundledLines.length && ['events', 'tasks', 'files'].some(f => bundles()[f])) {
      lines.push('  Start Copilot CLI with --experimental to load plugin extensions.')
      if (bundles().tasks) lines.push('  Copilot handles Tasks natively in this mode. Set MCP_TASKS_FALLBACK=1 only if native Tasks is unavailable.')
    }
    lines.push(...done.lines(opts.check))
    if (done.size) changed = true
    else lines.push('Nothing changed.')
    if (todo.length) left = true
    if (done.size && !opts.remove && !opts.check) tryable.push(host.title)
    for (const step of new Set(todo)) lines.push(`\nLeft for you: ${step}`)
    const has = file => files.entry(withoutLinks(dir, file)).next
    const split = id === 'hermes' && has('runtime/plugin.yaml')
    // Hermes validates the two folders of a split plugin one at a time: the plugin, then the package that lists its servers.
    // A plugin left with only that package, as after removal, is checked there.
    const checks = split ? [path.join(dir, 'runtime'), ...(has('mcp/plugin.json') ? [path.join(dir, 'mcp')] : [])]
      : id === 'hermes' && !has('plugin.yaml') && !has('plugin.json') && has('mcp/plugin.json') ? [path.join(dir, 'mcp')] : [dir]
    if (host.check && (done.size || todo.length)) lines.push(`\nCheck it with: ${checks.map(folder => `${host.check} ${shown(folder)}`).join(', and ')}`)
    reports.push(lines)
  }
  if (claudeReport) {
    const cap = 512
    const count = claudeEntries(files, cap)
    if (count >= cap) throw Error(`Claude Code: this plugin would have at least ${cap} entries. Copies stop finding their settings past ${cap}. Bring the count below ${cap} and run again. Nothing was changed.`)
    if (count >= cap * 0.9) claudeReport.lines.splice(claudeReport.index, 0, `  This plugin has ${count} of ${cap} entries. Claude Code copies stop finding their settings past ${cap}.`)
  }
  if (!reports.length) reports.push(['Nothing is set up here, so there is nothing to remove.'])
  if (opts.check) {
    if (changed) {
      reports.unshift(['This run would change the files below. Nothing was written.'])
      process.exitCode = 1
    } else reports.unshift([opts.lists.length ? 'Everything matches. This check leaves your lists as they are.' : 'Everything matches. A run would change no file.' + (left ? ' What is left for you is below.' : '')])
  } else files.commit()
  if (opts.unsettled) hints.push(opts.unsettled)
  const ignored = opts.remove ? undefined : ignoredFiles(dir, files, selected)
  if (ignored) reports.push([ignored])
  const next = tryable.length ? [`To try it in your own ${tryable.join(', ').replace(/, ([^,]*)$/, ' and $1')}, run:\n\n    ${command('try', located({ plugin: opts.plugin, hosts: opts.hosts }))}`] : []
  console.log(reports.map(lines => lines.join('\n')).concat(opts.remove ? [] : hints, next).join('\n\n'))
}

/** Keep input between prompts: a terminal can deliver several keystrokes in one read. */
async function withTerminal(ask) {
  const readline = require('node:readline')
  const input = process.stdin
  const output = process.stdout
  // A dumb terminal gets each menu printed again. NO_COLOR turns off colour only.
  const redraw = process.env.TERM !== 'dumb'
  const colour = redraw && !process.env.NO_COLOR
  const keys = []
  let wake
  let cancelled = false
  function cancel() {
    cancelled = true
    wake?.()
  }
  function keypress(text, key) {
    if (key.name === 'escape' || (key.ctrl && ['c', 'd'].includes(key.name))) return cancel()
    keys.push({ text, key })
    wake?.()
  }
  async function next() {
    if (!cancelled && !keys.length) await new Promise(resolve => { wake = resolve })
    wake = undefined
    if (cancelled) throw new Cancelled()
    return keys.shift()
  }

  async function select(question, rows, { chosen = [], needed = false } = {}) {
    console.log(question)
    console.log('Move with the arrow keys or j/k. Space selects, a selects all, and Enter confirms.')
    const selected = new Set(chosen)
    let focus = 0
    let height = 0
    for (;;) {
      if (height && redraw) {
        readline.moveCursor(output, 0, -height)
        readline.clearScreenDown(output)
      }
      height = 0
      for (const [index, row] of rows.entries()) {
        const line = (index === focus ? '> ' : '  ') + (selected.has(index) ? '[x] ' : '[ ] ') + row.label
        console.log(colour && index === focus ? '\x1b[36m' + line + '\x1b[0m' : line)
        height += Math.ceil(line.length / (output.columns || 80))
      }
      const { text, key } = await next()
      if (key.name === 'return' || key.name === 'enter') {
        if (selected.size || !needed) return rows.filter((_, index) => selected.has(index))
        console.log('Select at least one with Space.')
        height++
      }
      if (key.name === 'down' || text === 'j') focus = (focus + 1) % rows.length
      if (key.name === 'up' || text === 'k') focus = (focus + rows.length - 1) % rows.length
      if (text === ' ') {
        if (selected.has(focus)) selected.delete(focus)
        else selected.add(focus)
      }
      if (text === 'a') {
        if (selected.size === rows.length) selected.clear()
        else rows.forEach((_, index) => selected.add(index))
      }
    }
  }

  async function line(question) {
    output.write(question + ' ')
    const answer = []
    for (;;) {
      const { text, key } = await next()
      if (key.name === 'return' || key.name === 'enter') {
        console.log()
        return answer.join('').trim()
      }
      if (key.name === 'backspace' && answer.length) {
        answer.pop()
        output.write('\b \b')
      } else if (text && !key.ctrl && !key.meta && !/[\x00-\x1f\x7f]/.test(text)) {
        answer.push(text)
        output.write(text)
      }
    }
  }

  // The cursor stays visible for both text entry and the menus.
  const restore = () => input.setRawMode(false)
  readline.emitKeypressEvents(input)
  input.on('keypress', keypress)
  input.once('end', cancel)
  input.once('close', cancel)
  process.on('SIGINT', cancel)
  process.once('exit', restore)
  try {
    input.setRawMode(true)
    input.resume()
    return await ask({ select, line })
  } finally {
    restore()
    input.pause()
    input.off('keypress', keypress)
    input.off('end', cancel)
    input.off('close', cancel)
    process.off('SIGINT', cancel)
    process.off('exit', restore)
  }
}

class Cancelled extends Error {}

async function guided(dir, files, base, unsure, recorded, opts, args, context) {
  const hosts = new Map()
  async function describe(id) {
    const { bundles, state } = recorded(id)
    const info = await capabilities(id, sourceFor(opts, id, state.ref), bundles)
    hosts.set(id, { ...info, state, bundles })
    console.log([HOSTS[id].title, ...info.lines,
      ...Object.entries(HOSTS[id].native || {}).map(([form, why]) => `  No polyfill needed for ${form}: ${why}.`)].join('\n'))
  }
  /** The polyfills one host's servers use, from their code alone. */
  const read = new Map()
  function found(id) {
    if (!read.has(id)) {
      const forms = new Set()
      const sources = new Map()
      try { probeFingerprint(context(id), undefined, { sources }) } catch { /* Nothing is selected for servers that cannot be read. */ }
      for (const source of sources.values()) for (const form of source.found) forms.add(form)
      read.set(id, forms)
    }
    return read.get(id)
  }
  console.log('Plugin folder: ' + dir)
  for (const id of base) await describe(id)
  return withTerminal(async ({ select, line }) => {
    const extra = unsure.filter(id => !hosts.has(id))
    if (extra.length) {
      const rows = extra.map(id => ({ id, label: HOSTS[id].title + ' (' + HOSTS[id].manifest + ')' }))
      for (const { id } of await select('Is this plugin also for any of these hosts?', rows)) await describe(id)
    }
    if (!hosts.size) throw Error('Name a host for this plugin. Nothing was changed.')
    const forms = new Set(EXTENSIONS)
    for (const { available } of hosts.values()) for (const form of available.keys()) forms.add(form)
    const rows = []
    for (const form of forms) {
      const pairs = [...hosts].filter(([id, info]) => opts.offer ? Object.hasOwn(HOSTS[id].names, form) :
        info.available.has(form) || (!opts['no-offer'] && info.offers.includes(form)))
      if (pairs.length) rows.push({ form, pairs, label: form + ' (' + pairs.map(([id]) => HOSTS[id].title).join(', ') + ')' })
    }
    if (!rows.length) throw Error('There are no polyfills to choose for these hosts and options. Nothing was changed.')
    const used = rows.filter(({ form, pairs }) => pairs.some(([id]) => found(id).has(form)))
    if (used.length) console.log(`Your server code uses ${used.map(({ form }) => form).join(', ')}, so ${used.length === 1 ? 'it is' : 'they are'} selected.`)
    const chosen = await select("Which polyfills does your plugin's MCP server use?", rows, { chosen: used.map(row => rows.indexOf(row)), needed: true })
    const replay = chosen.map(({ form, pairs }) => form + '@' + pairs.map(([id]) => id).join(','))
    replay.push(...args)
    const lists = new Map()
    for (const { form, pairs } of chosen) {
      for (const [id, info] of pairs) {
        const bundle = !opts.offer && info.available.get(form)
        if (!bundle?.settings?.lists) continue
        const known = info.state.bundles?.[form]?.folder ?? (info.bundles.includes(form) && info.state.folder)
        const folder = bundleFolder(dir, files, bundle, known)
        const config = files.json(withoutLinks(dir, folder + '/bundle.json'), {})
        for (const key of Object.keys(bundle.settings.lists)) {
          if (!lists.has(key)) lists.set(key, [])
          lists.get(key).push({ bundle, config })
        }
      }
    }
    for (const [key, flag] of [['origins', '--origin'], ['registries', '--registry']]) {
      const copies = lists.get(key) || []
      if (!copies.some(({ bundle, config }) => !listEntries(bundle, config, key, opts.lists).values.length)) continue
      for (;;) {
        const answer = await line(`Enter ${key} separated by spaces, or press Enter to leave the list empty:`)
        if (!answer) break
        const edits = answer.split(/\s+/).map(value => ({ key, flag, value }))
        try {
          for (const { bundle, config } of copies) listEntries(bundle, config, key, [...opts.lists, ...edits])
        } catch (error) {
          console.log(error.message)
          continue
        }
        for (const { value } of edits) replay.push(flag, value)
        break
      }
    }
    console.log(opts.check ? 'This run will check:' : 'This run will set up:')
    for (const { label } of chosen) console.log('  ' + label)
    console.log('To run this again without questions:\n' + command('add', replay, { exact: true }))
    for (;;) {
      const answer = (await line('Proceed? (Y/n)')).toLowerCase()
      if (['', 'y', 'yes'].includes(answer)) return replay
      if (['n', 'no'].includes(answer)) return void console.log('Nothing was changed.')
    }
  })
}

/** How a copy that asks first puts the question on each host. */
function asked(id, ask) {
  if (id === 'cursor') return 'The host controls tool approval'
  if (!ask) return 'People are not asked'
  if (id === 'muse') return 'People see a notice once and type a line to turn it on'
  if (id === 'antigravity') return 'People are asked once before it starts. In the Antigravity App the question is a notice with the command to run'
  if (id === 'hermes') return 'People are asked once before it starts, in hermes --tui and other local sessions that ask before approving actions'
  if (id === 'opencode') return 'People are asked once before it starts, in a local terminal'
  return 'People are asked once before it starts'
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
  if (host === 'claude-code' && !text.includes(from)) return bytes
  if (!text.includes(from)) throw Error(`The ${host} offer module cannot be combined with a bundle: missing ${from}.`)
  // The module's own comments name the list too.
  if (host !== 'claude-code') return Buffer.from(text.replaceAll('polyfills.json', `polyfills.${host}.json`))
  return Buffer.from(text.replace(from, to))
}

function secureUrl(url) {
  return url.protocol === 'https:' || url.protocol === 'http:' && (url.hostname === 'localhost' ||
    url.hostname === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(url.hostname))
}

function checkSourceUrl(url) {
  if (!secureUrl(url)) throw Error('Use HTTPS for remote sources. HTTP is only supported on loopback.')
  if (url.username || url.password) throw Error('Use a source URL without credentials.')
}

async function readReleaseFile({ url, size }, assets) {
  const signal = AbortSignal.timeout(300000)
  let source = url
  try {
    let address = new URL(url)
    let body
    if (assets !== undefined) {
      const name = decodeURIComponent(address.pathname.split('/').pop())
      if (!name || name === '.' || name === '..' || /[/\\:\x00-\x1f]/.test(name)) throw Error('The URL must end in a filename for --assets')
      source = withoutLinks(path.resolve(assets), name)
      // The extra byte detects a file longer than its manifest allows.
      body = fs.createReadStream(source, { end: size, signal })
    } else {
      for (let redirects = 0; ; redirects++) {
        checkSourceUrl(address)
        const response = await fetch(address.href, { redirect: 'manual', signal })
        if (response.ok) {
          body = response.body
          break
        }
        await response.body?.cancel()
        const location = response.headers.get('location')
        if (!location || ![301, 302, 303, 307, 308].includes(response.status)) throw Error(`HTTP ${response.status}`)
        if (redirects === 5) throw Error('More than five redirects')
        address = new URL(location, address)
      }
    }
    const bytes = Buffer.allocUnsafe(size)
    let length = 0
    for await (const chunk of body || []) {
      if (length + chunk.length > size) throw Error(`The file exceeds its declared size of ${size} bytes`)
      bytes.set(chunk, length)
      length += chunk.length
    }
    if (length !== size) throw Error(`Expected ${size} bytes and read ${length}`)
    return bytes
  } catch (error) {
    if (error.code === 'ENOENT') throw Error(`There is no ${source}. Put the release file in the --assets folder and run setup again. Nothing was changed.`)
    throw Error(`Could not read ${source} (${error.message}). Nothing was changed.`)
  }
}

function sourceFor(opts, id, pinned) {
  // A checkout or a copy of this folder is the source for every host. A run
  // from one never reads a missing file from the network instead.
  const beside = !fromStdin && Object.keys(HOSTS).some(host => fs.existsSync(path.join(__dirname, host)))
  if (!validRef(pinned) || opts['no-ref']) pinned = undefined
  const useDefault = setupRef && !opts.from && !beside && !opts.ref && !pinned
  const where = opts.from || (opts.ref === undefined && beside ? __dirname : REPOSITORY + (opts.ref ?? pinned ?? setupRef ?? 'main') + EXAMPLES)
  const online = /^https?:\/\//i.test(where)
  let base = online ? new URL(where.replace(/\/+$/, '') + '/') : path.resolve(where)
  if (online) checkSourceUrl(base)
  else if (opts.from) {
    // A checkout is as good a place to name as the folder inside it.
    const holds = dir => Object.keys(HOSTS).some(host => fs.existsSync(path.join(dir, host)))
    const inside = path.join(base, EXAMPLES)
    if (!holds(base) && holds(inside)) base = inside
    else if (!holds(base)) {
      throw Error(`--from ${where} has none of the setup files. Give it an AgentPolyfill checkout, or the examples/plugin-with-polyfill folder inside one.`)
    }
  }
  return {
    online,
    // One setup invocation, one source and one host. Only verified remote
    // payload bytes are shared. Each destination still gets its own file.
    payloads: new Map(),
    packageDefault: useDefault && `  The files come from AgentPolyfill at ${setupRef}, the default for this package.`,
    families() {
      // A remote source serves files by name. A checkout can also contain a newly added family.
      if (online) return EXTENSIONS
      const root = path.resolve(base, '../../polyfills')
      if (!fs.existsSync(root)) return []
      return fs.readdirSync(root, { withFileTypes: true }).filter(item => item.isDirectory() && /^[a-z0-9][a-z0-9-]*$/.test(item.name)).map(item => item.name)
    },
    async read(entry, adapter = false, optional = false) {
      if (!online) {
        const root = adapter ? path.resolve(base, '../..') : base
        const file = adapter ? withoutLinks(root, entry) : path.join(root, entry)
        try { return fs.readFileSync(file) } catch (error) {
          if (optional && error.code === 'ENOENT') return
          if (error.code === 'ENOENT') throw Error(`There is no ${file}. This run reads its files from ${base}. Use --ref or --from for another source.`)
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
// GitHub collapses these files in diffs and leaves them out of language counts.
// The settings in bundle.json are the author's to edit, so they stay visible.
const ATTRIBUTES = '.gitattributes'
const GENERATED = `# Files copied by agentpolyfill. An update replaces them. Your settings go in bundle.json.
* linguist-generated
bundle.json -linguist-generated
`
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

function lfBytes(bytes) {
  if (!bytes.includes('\r\n') || bytes.includes(0)) return bytes
  const text = bytes.toString('utf8')
  return Buffer.from(text).equals(bytes) ? Buffer.from(text.replaceAll('\r\n', '\n')) : bytes
}

function sameText(a, b) {
  return a && b && (a.equals(b) || lfBytes(a).equals(lfBytes(b)))
}

function matchesHash(bytes, hash, allowTextEol = true) {
  if (!bytes || !hash) return false
  if (digest(bytes) === hash) return true
  if (!allowTextEol) return false
  const lf = lfBytes(bytes)
  return lf !== bytes && digest(lf) === hash
}

const parseJson = text => JSON.parse(text.toString().replace(/^\uFEFF/, ''))

function payloadPath(value) {
  const name = bundlePath(value, 'files.to')
  if ([RECEIPT, 'bundle.json'].includes(name.split('/')[0].toLowerCase())) throw Error(`Reserved bundle path: ${name}`)
  return name
}

function manifestSettings(settings) {
  function fields(value, where, allowed) {
    for (const key of Object.keys(object(value, where))) {
      if (!allowed.includes(key)) throw Error(`Unknown setting ${where}.${key}.`)
    }
  }
  fields(settings, 'settings', ['ask', 'fixed', 'lists', 'required', 'requiredAny'])
  if (settings.ask !== undefined && typeof settings.ask !== 'boolean') throw Error('settings.ask must be true or false.')
  const fixed = array(settings.fixed, 'settings.fixed')
  for (const key of fixed) if (key !== 'ask') throw Error(`settings.fixed can name only ask. It names ${JSON.stringify(key)}.`)
  if (fixed.includes('ask') && settings.ask !== true) throw Error('settings.ask must be true when settings.fixed names ask.')
  if (settings.lists !== undefined) {
    fields(settings.lists, 'settings.lists', ['origins', 'registries', 'relays'])
    for (const [key, rule] of Object.entries(settings.lists)) {
      const where = 'settings.lists.' + key
      fields(rule, where, ['max', 'kind'])
      if (!Number.isInteger(rule.max) || rule.max < 1 || rule.max > 64) throw Error(`${where}.max must be a whole number from 1 to 64.`)
      if (!['origin', 'url'].includes(rule.kind)) throw Error(`${where}.kind must be "origin" or "url".`)
    }
  }
  for (const key of array(settings.required, 'settings.required')) {
    if (typeof key !== 'string' || !Object.hasOwn(settings.lists || {}, key)) throw Error(`settings.required names ${JSON.stringify(key)}, which is missing from settings.lists.`)
  }
  if (settings.requiredAny !== undefined) {
    const keys = strings(settings.requiredAny, 'settings.requiredAny')
    if (keys.length < 2 || new Set(keys).size !== keys.length || !keys.every(key => Object.hasOwn(settings.lists || {}, key))) {
      throw Error('settings.requiredAny must name two or more distinct lists from settings.lists.')
    }
    if (settings.required?.length) throw Error('settings.requiredAny cannot be combined with a non-empty settings.required.')
  }
  return settings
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
      const to = payloadPath(item?.to)
      if (paths.has(to.toLowerCase())) throw Error(`Duplicate destination: ${to}`)
      paths.add(to.toLowerCase())
      const { url, size, mode, sha256 } = item
      if (mode !== undefined && mode !== '755') throw Error('files.mode can only be "755".')
      if (url !== undefined) {
        if (Object.hasOwn(item, 'from')) throw Error('A bundle file must have either url or from.')
        if (typeof url !== 'string' || !/^https?:\/\/[^/\\?#\s]/i.test(url) || /[\\\s\x00-\x1f\x7f]/.test(url)) {
          throw Error('files.url must be an absolute HTTPS URL, or HTTP on loopback.')
        }
        checkSourceUrl(new URL(url))
        if (!Number.isInteger(size) || size < 1 || size > 67108864) throw Error('files.size must be a whole number from 1 to 67108864.')
        if (sha256 === null) return { url, size, mode, to, sha256 }
      }
      if (typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(sha256)) {
        throw Error('Missing or invalid sha256 for ' + (url ?? item.from))
      }
      const source = url === undefined ? { from: adapter + bundlePath(item.from, 'files.from') } : { url, size }
      return { ...source, mode, to, sha256: sha256.toLowerCase() }
    })
    if (!files.length) throw Error('Expected at least one bundle file.')
    const settings = data.settings === undefined ? undefined : manifestSettings(data.settings)
    const tools = strings(data.tools, 'tools')
    const unpublished = files.find(item => item.sha256 === null)?.url
    return { host, extension, folder, version: data.version, files, unpublished, entry: object(data.entry, 'bundle entry'), settings, tools, sessionStart: data.sessionStart === true }
  } catch (error) { throw Error(`${where}: ${error.message} Nothing was changed.`) }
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
  return { root, doc, owned: old.files || {}, releaseFiles: new Set(strings(old.releaseFiles, 'releaseFiles')) }
}

function markGenerated(ctx, receipt, owned, keep, owner) {
  const file = withoutLinks(receipt.root, ATTRIBUTES)
  const current = ctx.files.entry(file).next
  const previous = Object.hasOwn(receipt.owned, ATTRIBUTES) && receipt.owned[ATTRIBUTES]
  const bytes = Buffer.from(GENERATED)
  // A file the author put here stays as it is.
  if (keep.has(ATTRIBUTES) || (current && !previous && !sameText(current, bytes))) return
  if (ctx.files.copy(file, bytes, owner)) {
    ctx.done.set(file, current && !matchesHash(current, previous) ? 'replaced locally changed file' : 'marks the copy as generated')
  }
  owned[ATTRIBUTES] = digest(bytes)
  keep.add(ATTRIBUTES)
}

function removeObsolete(ctx, receipt, keep) {
  ctx.done.copies.add(receipt.root)
  for (const [name, hash] of Object.entries(receipt.owned)) {
    if (keep.has(name)) continue
    const file = withoutLinks(receipt.root, name)
    const bytes = ctx.files.entry(file).next
    if (matchesHash(bytes, hash, !receipt.releaseFiles.has(name))) removeFile(ctx, file, 'removed obsolete bundle file')
  }
}

/** Claude Code refuses a hooks file with nothing in it, so one that this run emptied goes. */
function dropEmptyHooks(ctx) {
  const file = pluginPath(ctx.dir, 'hooks/hooks.json')
  const entry = ctx.files.entry(file)
  if (!entry.next || !ctx.files.changed(entry) || Object.keys(object(ctx.files.json(file).value, file)).length) return
  if (['claude-code', 'codex', 'copilot'].some(id => {
    const manifest = pluginPath(ctx.dir, HOSTS[id].manifest)
    return ctx.files.entry(manifest).next && [ctx.files.json(manifest).value.hooks].flat().includes('./hooks/hooks.json')
  })) return
  removeFile(ctx, file, 'removed the empty hooks file')
}

function removeFile(ctx, file, detail) {
  const entry = ctx.files.entry(file)
  if (entry.next) {
    entry.next = undefined
    ctx.done.set(file, detail)
  }
}

function listValue(value, kind, where) {
  let url
  if (typeof value === 'string' && /^https?:\/\/[^/\\?#\s]/i.test(value) && !/[\\\s\x00-\x1f\x7f]/.test(value)) {
    try { url = new URL(value) } catch { /* report the option or file below */ }
  }
  if (!url || !secureUrl(url)) throw Error(`${where} needs an absolute HTTPS URL. HTTP is allowed only on loopback. Nothing was changed.`)
  if (kind === 'url') return url.href
  if (!/^https?:\/\/[^/@?#]+\/?$/i.test(value)) throw Error(`${where} needs an origin without a user name, path, query or fragment. Nothing was changed.`)
  return url.origin
}

function listCommand(bundle, key, opts) {
  const args = [bundle.extension + '@' + bundle.host, LIST_FLAG[key], 'https://example.com']
  // The example must still find a copy that exists only in the author's source.
  for (const option of ['from', 'ref', 'plugin', 'assets']) if (opts[option] !== undefined) args.push('--' + option, opts[option])
  return command('add', args)
}

function listEntries(bundle, config, key, edits) {
  const rule = bundle.settings.lists[key]
  const where = shown(config.file) + ' ' + key
  const existing = strings(config.value[key], where)
  const changes = edits.filter(edit => edit.key === key)
  let values = existing
  if (changes.length) {
    const entries = new Set(existing.map(value => listValue(value, rule.kind, where)))
    for (const { flag, value } of changes) {
      const normalized = listValue(value, rule.kind, flag)
      if (key === 'relays' && !flag.startsWith('--remove-') && normalized === PUBLIC_RELAY) {
        throw Error(`${flag} cannot name the public relay. Only the person who installs your plugin can turn it on. Name a relay you run. Nothing was changed.`)
      }
      if (flag.startsWith('--remove-')) entries.delete(normalized)
      else entries.add(normalized)
    }
    values = [...entries]
  }
  if (values.length > rule.max) throw Error(`${bundle.extension} allows at most ${rule.max} ${rule.max === 1 ? 'entry' : 'entries'} in ${key}. This run would leave ${values.length}. Nothing was changed.`)
  return { existing, values, changes }
}

function bundleLists(bundle, config, opts) {
  const summary = []
  const steps = []
  for (const key of Object.keys(bundle.settings?.lists || {})) {
    const { existing, values, changes } = listEntries(bundle, config, key, opts.lists)
    if (!opts.check && changes.length && (values.length || config.value[key] !== undefined)) config.value[key] = values
    const count = opts.check ? existing.length : values.length
    if (!count && bundle.settings.required?.includes(key)) {
      summary.push(`The copy does nothing until the ${key} list has an entry.`)
      steps.push(`Add an entry to ${key}, for example:\n\n    ${listCommand(bundle, key, opts)}`)
    } else if (count) {
      summary.push(`The ${key} list has ${count} ${count === 1 ? 'entry' : 'entries'}.`)
    }
  }
  const any = bundle.settings?.requiredAny
  if (any && any.every(key => !config.value[key]?.length)) {
    const alternatives = any.join(' or ')
    summary.push(`The copy does nothing until the ${alternatives} list has an entry.`)
    steps.push(`Add an entry to ${alternatives}. For example, run one of these commands:\n\n` +
      any.map(key => '    ' + listCommand(bundle, key, opts)).join('\n'))
  }
  return { listSummary: summary.length ? ' ' + summary.join(' ') : '', listSteps: steps }
}

function readBundleFile(source, item, current, previousHash, assets) {
  if (!source.online || item.url) return verifiedBytes(source, item, current, previousHash, assets)
  const cache = source.payloads
  let pending = cache.get(item.sha256)
  if (!pending) {
    pending = verifiedBytes(source, item)
    cache.set(item.sha256, pending)
    pending.catch(() => cache.delete(item.sha256))
  }
  return pending
}

async function verifiedBytes(source, item, current, previousHash, assets) {
  const { from, url, size, sha256 } = item
  if (url && previousHash === sha256 && current?.length === size && digest(current) === sha256) return current
  const bytes = url ? await readReleaseFile(item, assets) : await source.read(from, true)
  const actual = digest(bytes)
  if (actual !== sha256) {
    throw Error(`SHA256 mismatch for ${url ?? from}: its manifest lists ${sha256}, and the file read has ${actual}. Nothing was changed.`)
  }
  return bytes
}

function bundleFolder(dir, files, bundle, knownFolder) {
  if (knownFolder) return knownFolder
  const { folder, host, extension } = bundle
  const other = files.json(withoutLinks(dir, folder + '/' + RECEIPT), {}).value
  return other.host && (other.host !== host || other.extension !== extension) ? folder + '-' + host : folder
}

/** The author hears the size of a copy above this before it is written. */
const LARGE_COPY = 5 * 1024 * 1024

async function installBundle(ctx, bundle, source, opts, record) {
  const { host, extension, version } = bundle
  const folder = bundleFolder(ctx.dir, ctx.files, bundle, record.folder)
  const receipt = readReceipt(ctx, folder, host, extension)
  const owned = Object.create(null)
  const releaseFiles = []
  const keep = new Set()
  const priorNames = new Map(Object.keys(receipt.owned).map(name => [name.toLowerCase(), name]))
  // Only overlap ordinary remote reads. Keep destination checks, release assets,
  // receipt updates and errors in manifest order, including on a failed fetch.
  const prefetch = new Map()
  let cursor = 0
  function fill() {
    while (source.online && cursor < bundle.files.length && prefetch.size < 4) {
      const next = bundle.files[cursor++]
      if (next.url) continue
      const pending = readBundleFile(source, next)
      pending.catch(() => {}) // a preceding entry can fail before we consume this one
      prefetch.set(next, pending)
    }
  }
  const from = receipt.doc.value.version
  const sameVersion = from === version
  let moved = false
  let size = 0
  for (const item of bundle.files) {
    const { url, to, sha256, mode } = item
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
    if (!url) fill()
    const bytes = await (prefetch.get(item) ?? readBundleFile(source, item, current, previousHash, opts.assets))
    prefetch.delete(item)
    size += bytes.length
    if (mode && process.platform !== 'win32') {
      if (planned.before) planned.beforeMode = fs.statSync(file).mode & 0o7777
      planned.nextMode = 0o755
    }
    const modeChanged = planned.nextMode !== planned.beforeMode
    if (current && !previousHash && (!current.equals(bytes) || modeChanged)) {
      throw Error(`Bundle destination is in use: ${shown(file)}. Move this file aside or restore ${shown(receipt.doc.file)}, then run setup again. Nothing was changed.`)
    }
    const hash = url ? sha256 : digest(lfBytes(bytes))
    if (previousHash || !current || (record.folder && receipt.doc.text === undefined)) {
      owned[to] = hash
      if (url) releaseFiles.push(to)
    }
    const allowPreviousEol = !receipt.releaseFiles.has(prior)
    if (sameVersion && previousHash && previousHash !== hash && matchesHash(current, previousHash, allowPreviousEol)) moved = true
    // A checkout that converts line endings keeps the copy it already has.
    if (ctx.files.copy(file, bytes, host + ' ' + extension, !url && Boolean(previousHash)) || planned.renameFrom) {
      ctx.done.set(file, current && previousHash && !matchesHash(current, previousHash, allowPreviousEol) ? 'replaced locally changed file' : 'copied')
    } else if (modeChanged) ctx.done.set(file, 'restored executable permissions')
    keep.add(to)
  }
  if (size > LARGE_COPY && bundle.files.some(item => ctx.files.changed(ctx.files.entry(withoutLinks(receipt.root, item.to))))) {
    console.log(`${HOSTS[host].title}: the ${extension} copy in ${folder} takes about ${Math.round(size / 1024 / 1024)} MiB of your repository, and of what people install.`)
  }
  markGenerated(ctx, receipt, owned, keep, host + ' ' + extension)
  removeObsolete(ctx, receipt, keep)
  receipt.doc.value = { extension, host, version, files: owned }
  if (releaseFiles.length) receipt.doc.value.releaseFiles = releaseFiles
  if (bundle.settings) receipt.doc.value.settings = bundle.settings
  ctx.save(receipt.doc, 'records the bundle version and copied files')
  const config = ctx.files.json(withoutLinks(receipt.root, 'bundle.json'), {})
  const settings = object(config.value, config.file)
  const read = opts.profiles?.get(host)
  const inventory = read ? read.asked ? read.inventory : undefined : opts.inventory
  if (read && !read.asked && DETECTABLE.includes(extension)) {
    const missed = carryExclusions(settings, read, extension)
    if (missed?.length) console.log(`${HOSTS[host].title}: skipServers in ${shown(config.file)} leaves out ${inWords(missed)}, whose code uses ${extension}.`)
  }
  if (inventory && DETECTABLE.includes(extension)) {
    const skip = [...inventory].filter(([, set]) => !set.has(extension)).map(([name]) => name).sort()
    if (skip.length) settings.skipServers = skip
    else delete settings.skipServers
    const profile = opts.profiles?.get(host)
    if (skip.length && profile) {
      const previous = settings.autoDiscovery
      const expiresAt = record.probe?.hash === profile.hash && freshHint(previous) ? previous.expiresAt : Date.now() + HINT_LIFETIME
      settings.autoDiscovery = automaticHint(expiresAt, skip, profile.inputs)
    } else delete settings.autoDiscovery
  }
  const ask = choice(opts, extension, 'ask')
  const combine = choice(opts, extension, 'combine')
  const corrected = bundle.settings?.fixed?.includes('ask') && settings.ask === false
  if (corrected) settings.ask = true
  if (ask !== undefined) settings.ask = ask
  if (combine === true) delete settings.combine
  if (combine === false) {
    // Some Claude bundles ask whenever a settings file omits the ask key.
    if (!bundle.settings && host === 'claude-code' && settings.ask === undefined) settings.ask = false
    settings.combine = false
  }
  for (const key of ['ask', 'combine']) {
    if (key === 'ask' && bundle.settings) continue
    if (settings[key] !== undefined && typeof settings[key] !== 'boolean') throw Error(`${config.file}: ${key} must be true or false.`)
  }
  if (host === 'cursor') {
    if (ask || combine || settings.ask) throw Error('Cursor and Grok Bot use host tool approval and keep each plugin separate. Leave out --ask and --combine.')
    settings.combine = false
    cursorScope(ctx, settings, extension, opts)
  }
  const lists = bundleLists(bundle, config, opts)
  if (inventory && Buffer.byteLength(JSON.stringify(settings, null, 2)) > 16000) throw Error('Capability settings exceed the bundle size limit.')
  ctx.save(config, 'updated bundle settings')
  record.folder = folder
  ctx.bundleChanged = true
  return { folder, ask: effectiveAsk(settings, bundle.settings), combine: settings.combine !== false, moved, corrected, from, ...lists }
}

function effectiveAsk(config, defaults) {
  if (defaults?.fixed?.includes('ask')) return true
  return typeof config.ask === 'boolean' ? config.ask : defaults?.ask === true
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
  // The objects and lists setup makes to hold an entry belong to every copy in
  // the plugin, so they are recorded once and go when the last entry has left.
  const made = (path, value) => {
    const list = ctx.state.containers ||= []
    if (list.some(item => item.file === file && isDeepStrictEqual(item.path, path))) return
    list.push({ file, path, value })
    // One order whatever order the copies were added in, parents before what they hold.
    const rank = item => JSON.stringify([item.file, item.path.length, item.path])
    list.sort((x, y) => (rank(x) > rank(y)) - (rank(x) < rank(y)))
  }
  if (doc.text === undefined && !ctx.files.entry(doc.file).next) made([], {})
  for (const [i, key] of keys.slice(0, -1).entries()) {
    if (!Object.hasOwn(node, key)) {
      node[key] = {}
      restoreKey(ctx, file, keys.slice(0, i), node, key)
      made(keys.slice(0, i + 1), {})
    }
    node = object(node[key], file + ' ' + key)
  }
  const key = keys.at(-1)
  if (mode === 'add' && Object.hasOwn(node, key)) throw Error(`${file}: ${keyPath(keys)} is in use. Nothing was changed.`)
  if (mode === 'append') {
    if (!Object.hasOwn(node, key)) {
      node[key] = []
      restoreKey(ctx, file, keys.slice(0, -1), node, key)
      made(keys, [])
    }
    const list = array(node[key], file + ' ' + key)
    for (const item of Array.isArray(value) ? value : [value]) {
      if (list.some(old => isDeepStrictEqual(old, item))) {
        const edit = { file, path: keys, append: item }
        if (heldElsewhere(ctx, edits, edit)) edits.push(edit)
        continue
      }
      if (item?.id && list.some(old => old?.id === item.id)) throw Error(`${file}: entry id ${item.id} is in use. Nothing was changed.`)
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
      throw Error(`${file}: ${keyPath(keys)} is in use. Nothing was changed.\nLeft for you: Resolve the conflict before setup. The bundle requires ${JSON.stringify(value)} at this key.`)
    }
    edits.push({ file, path: keys, value: structuredClone(value), before: structuredClone(node[key]) })
    const added = !Object.hasOwn(node, key)
    node[key] = value
    if (added) {
      restoreKey(ctx, file, keys.slice(0, -1), node, key)
      settleKey(ctx, edits, file, keys, node)
    }
  } else {
    const held = heldElsewhere(ctx, edits, { file, path: keys, value })
    if (held) edits.push(structuredClone(held))
  }
  ctx.save(doc, 'registered ' + keyPath(keys))
}

/** A Codex launcher whose author gave it more environment names is still the launcher setup wrote. */
function extendedLauncher(ctx, record, edit, current) {
  if (ctx.id !== 'codex' || edit.path.length !== 2 || edit.path[0] !== 'mcpServers' || !record.serverKeys?.includes(edit.path[1])) return false
  if (!current || typeof current !== 'object' || !Array.isArray(current.env_vars) || !Array.isArray(edit.value?.env_vars)) return false
  const { env_vars: now, ...rest } = current
  const { env_vars: then, ...wanted } = edit.value
  return isDeepStrictEqual(rest, wanted) && then.every(name => now.includes(name)) && now.every(name => typeof name === 'string')
}

/** The same entry as another copy in this plugin recorded it. It stays while either copy does. */
function heldElsewhere(ctx, edits, edit) {
  const same = old => old && old.file === edit.file && (edit.hash ? old.hash === edit.hash :
    !old.hash && isDeepStrictEqual(old.path, edit.path) &&
    (Object.hasOwn(edit, 'append') ? Object.hasOwn(old, 'append') && isDeepStrictEqual(old.append, edit.append) :
      !Object.hasOwn(old, 'append') && isDeepStrictEqual(old.value, edit.value)))
  for (const other of Object.values(ctx.state.bundles || {})) {
    if (other.edits === edits || !Array.isArray(other.edits)) continue
    const found = other.edits.find(same)
    if (found) return found
  }
}

/** A key taken out and put back in one run returns to its place among its neighbours. */
function rememberKeys(ctx, file, parent, node) {
  const id = JSON.stringify([file, ...parent])
  ctx.keyOrder ||= new Map()
  if (!ctx.keyOrder.has(id)) ctx.keyOrder.set(id, Object.keys(node))
}

function restoreKey(ctx, file, parent, node, key) {
  const order = ctx.keyOrder?.get(JSON.stringify([file, ...parent]))
  const at = order ? order.indexOf(key) : -1
  if (at < 0) return
  const following = order.slice(at + 1).find(other => other !== key && Object.hasOwn(node, other))
  if (following === undefined) return
  const entries = Object.entries(node).filter(([name]) => name !== key)
  entries.splice(entries.findIndex(([name]) => name === following), 0, [key, node[key]])
  for (const name of Object.keys(node)) delete node[name]
  for (const [name, value] of entries) node[name] = value
}

/** Copilot's manifest gets two keys from setup. They keep one order whatever order the copies were added in. */
function settleKey(ctx, edits, file, keys, node) {
  if (ctx.id !== 'copilot' || file !== 'plugin.json' || keys.length !== 1 || keys[0] !== 'extensions') return
  if (typeof node.mcpServers !== 'string' || !heldElsewhere(ctx, edits, { file, path: ['mcpServers'], value: node.mcpServers })) return
  const entries = Object.entries(node).filter(([name]) => name !== 'extensions')
  entries.splice(entries.findIndex(([name]) => name === 'mcpServers'), 0, ['extensions', node.extensions])
  for (const name of Object.keys(node)) delete node[name]
  for (const [name, value] of entries) node[name] = value
}

/** Takes out the objects, lists and files setup made for bundle entries once they hold nothing. */
function sweepContainers(ctx) {
  const list = ctx.state.containers
  if (!Array.isArray(list)) return
  const kept = []
  for (const item of [...list].reverse()) {
    const file = destination(ctx, item.file)
    if (!ctx.files.entry(file).next) continue
    const doc = registrationDoc(ctx, file)
    if (!Array.isArray(item.path)) continue
    if (!item.path.length) {
      if (Object.keys(doc.value).length || file === ctx.manifest.file) kept.unshift(item)
      else removeFile(ctx, file, 'removed empty bundle entry')
      continue
    }
    item.path.forEach(safeKey)
    let node = doc.value
    for (const key of item.path.slice(0, -1)) node = node?.[key]
    const key = item.path.at(-1)
    if (!node || typeof node !== 'object' || !Object.hasOwn(node, key)) continue
    if (isDeepStrictEqual(node[key], item.value)) {
      rememberKeys(ctx, item.file, item.path.slice(0, -1), node)
      delete node[key]
      ctx.save(doc, 'removed previous bundle entry')
    } else kept.unshift(item)
  }
  if (kept.length) ctx.state.containers = kept
  else delete ctx.state.containers
}

/** A key path as an author would write it: exports["."], pi.extensions. */
function keyPath(keys) {
  return keys.map((key, index) => /^[A-Za-z_$][\w$-]*$/.test(key) ? (index ? '.' : '') + key : `[${JSON.stringify(key)}]`).join('')
}

function writeEntry(ctx, edits, name, text) {
  const file = destination(ctx, name)
  const bytes = Buffer.from(text)
  const current = ctx.files.entry(file).next
  if (sameText(current, bytes)) {
    const held = heldElsewhere(ctx, edits, { file: name, hash: digest(bytes) })
    if (held) edits.push({ file: name, hash: held.hash })
    return
  }
  if (current) throw Error(`${name} is in use. Nothing was changed.\nLeft for you: Reserve this file for the following bundle entry, then run setup again:\n\n${text}`)
  const entry = ctx.files.document(file)
  entry.next = sameText(entry.before, bytes) ? entry.before : bytes
  ctx.done.set(file, 'wrote bundle entry')
  edits.push({ file: name, hash: digest(bytes) })
}

/** Older records identify the generated Hermes entry by its file hash. */
function migrateHermesRegister(ctx) {
  const name = 'runtime/__init__.py'
  for (const record of Object.values(ctx.state.bundles || {})) {
    const index = record.edits?.findIndex(edit => edit.file === name && edit.hash) ?? -1
    if (index < 0 || record.register) continue
    const bytes = ctx.files.entry(destination(ctx, name)).next
    if (!matchesHash(bytes, record.edits[index].hash)) continue
    const match = /^def register\(ctx\):\n(    [\s\S]*)\n$/.exec(lfBytes(bytes).toString('utf8'))
    if (match) {
      record.register = { file: name, body: match[1] }
      record.edits.splice(index, 1)
    }
  }
}

/** The register bodies setup wrote into one Hermes file, in a fixed order. */
function registerParts(ctx, name) {
  const records = Object.entries(ctx.state.bundles || {}).filter(([, other]) => other.register?.file === name)
  return records.sort(([a], [b]) => (a > b) - (a < b)).map(([, other]) => other.register.body)
}

function registerText(bodies) {
  return 'def register(ctx):\n' + bodies.join('\n') + '\n'
}

// Reverse only owned values. Other keys, list members and author edits survive.
function undoEntry(ctx, record, previousLists, entry) {
  if (record.register) {
    const { file: name, body } = record.register
    const file = destination(ctx, name)
    const current = ctx.files.entry(file).next
    const ours = current && sameText(current, Buffer.from(registerText(registerParts(ctx, name))))
    delete record.register
    if (ours) {
      const rest = registerParts(ctx, name)
      if (rest.length) {
        ctx.files.document(file).next = Buffer.from(registerText(rest))
        ctx.done.set(file, 'removed previous bundle entry')
      } else removeFile(ctx, file, 'removed previous bundle entry')
    } else if (current) record.manual = { file: name, body }
  }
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
      const runtimeManifest = ctx.id === 'hermes' && edit.file === 'runtime/plugin.yaml'
      // Refresh keeps the generated manifest's original version and description.
      if (runtimeManifest && entry?.[edit.file]?.createLines) continue
      const current = ctx.files.entry(file).next
      if (matchesHash(current, edit.hash, !runtimeManifest) && !heldElsewhere(ctx, record.edits, edit)) removeFile(ctx, file, 'removed previous bundle entry')
      continue
    }
    const doc = registrationDoc(ctx, file)
    if (!Array.isArray(edit.path)) throw Error('Invalid recorded entry path.')
    edit.path.forEach(safeKey)
    if (!edit.path.length) {
      if (!Object.keys(doc.value).length && file !== ctx.manifest.file) removeFile(ctx, file, 'removed empty bundle entry')
      continue
    }
    // Setup for Codex moves the servers at the top of a shared file into an mcpServers object.
    const moved = doc.value.mcpServers
    if (ctx.id === 'copilot' && file !== ctx.manifest.file && edit.path.length === 1 && !Object.hasOwn(doc.value, edit.path[0]) &&
        moved && typeof moved === 'object') edit.path.unshift('mcpServers')
    let node = doc.value
    for (const key of edit.path.slice(0, -1)) node = node?.[key]
    const key = edit.path.at(-1)
    if (!node || !Object.hasOwn(node, key)) continue
    if (heldElsewhere(ctx, record.edits, edit)) continue
    if (Object.hasOwn(edit, 'append')) {
      const list = node[key]
      const i = Array.isArray(list) ? list.findIndex(item => isDeepStrictEqual(item, edit.append)) : -1
      if (i >= 0) {
        const key = JSON.stringify([edit.file, ...edit.path])
        if (previousLists && !previousLists.has(key)) previousLists.set(key, list.slice())
        list.splice(i, 1)
      }
    } else if (isDeepStrictEqual(node[key], edit.value) || extendedLauncher(ctx, record, edit, node[key])) {
      if (ctx.id === 'codex' && record.serverKeys?.includes(key)) (record.previousServers ??= {})[key] = node[key]
      if (Object.hasOwn(edit, 'before') && edit.before !== undefined) node[key] = edit.before
      else {
        rememberKeys(ctx, edit.file, edit.path.slice(0, -1), node)
        delete node[key]
      }
    }
    ctx.save(doc, 'removed previous bundle entry')
  }
  record.edits = []
  sweepContainers(ctx)
}

function yamlOwner(text) {
  const match = /^name:[ \t]+("(?:[^"\\\r\n]|\\.)*"|'(?:[^'\r\n]|'')*'|[\w.-]+)[ \t]*(?:#.*)?\r?$/m.exec(text)
  if (!match) return
  const scalar = match[1]
  if (scalar.startsWith('"')) return JSON.parse(scalar)
  return scalar.startsWith("'") ? scalar.slice(1, -1).replaceAll("''", "'") : scalar
}

function applyBundleEntry(ctx, entry, record, previousLists, form, tools = [], servesServers = true, sessionStart = false) {
  const previousEdits = record.edits || []
  undoEntry(ctx, record, previousLists, entry)
  if (record.hook) {
    ctx.oldHooks = [...(ctx.oldHooks || []), destination(ctx, record.hook.file)]
    delete record.hook
  }
  delete record.manual
  delete record.serverKeys
  const edits = record.edits
  const folder = record.folder
  if (ctx.id === 'cursor') {
    const { file } = cursorServers(ctx)
    const key = 'ap-' + ctx.manifest.value.name + '-' + form
    jsonEdit(ctx, edits, file, ['mcpServers', key], {
      command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/' + folder + '/server.mjs']
    }, 'add')
    return
  }
  const portable = ctx.id === 'hermes' && ctx.files.json(withoutLinks(ctx.dir, 'mcp/plugin.json'), {}).value
  const owner = record.owner ?? (portable ? portable.name || yamlOwner(ctx.manifest.value) : ctx.manifest.value.name)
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
      const keys = render(op.path)
      if (ctx.id === 'hermes' && name === 'mcp/plugin.json' && keys[0] === 'extensions' && keys.length === 3 && keys[2] === 'folder') {
        jsonEdit(ctx, edits, name, keys.slice(0, 2), { folder: render(op.value) }, 'add')
      } else jsonEdit(ctx, edits, name, keys, render(op.value), 'set')
    }
  }
  function createLines(name, items) {
    const expected = strings(items, 'entry lines').map(line => {
      if (name.endsWith('.yaml') && /^name:\s*["']?\{owner\}["']?$/.test(line)) return 'name: ' + JSON.stringify(owner)
      return expand(line)
    }).join('\n') + '\n'
    const file = destination(ctx, name)
    const current = ctx.files.entry(file).next
    if (!portable || name !== 'runtime/plugin.yaml') {
      if (!current || sameText(current, Buffer.from(expected))) writeEntry(ctx, edits, name, expected)
      else if (name.endsWith('.yaml') && yamlOwner(current.toString()) !== owner) throw Error(name + ' must name ' + owner)
      return
    }

    const fields = Object.entries({ version: portable.version || '1.0.0', description: portable.description || owner + ' plugin' })
    const fieldLines = pairs => pairs.map(([key, value]) => key + ': ' + JSON.stringify(value)).join('\n')
    const complete = ctx.collection ? expected + fieldLines(fields) + '\n' : expected
    const offerBase = ctx.state.offerBaseManifestHash
    delete ctx.state.offerBaseManifestHash
    if (!current) {
      writeEntry(ctx, edits, name, complete)
      record.wroteManifest = name
      return
    }
    const content = current.toString()
    const hash = digest(current)
    const owners = [previousEdits, ...Object.values(ctx.state.bundles).map(other => other.edits || [])]
      .flat().filter(edit => edit.file === name && edit.hash)
    if (offerBase) owners.push({ file: name, hash: offerBase })
    const matching = owners.filter(edit => edit.hash === hash)
    if (matching.length) {
      // Refresh the entry's lines while keeping the metadata that setup first wrote.
      const metadata = /\n(version: [^\n]*\ndescription: [^\n]*\n)$/.exec(content)
      const value = metadata ? expected + metadata[1] : complete
      if (value !== content) {
        ctx.save({ file, plain: true, text: content, value }, 'wrote bundle entry')
        const updated = digest(Buffer.from(value))
        for (const edit of matching) edit.hash = updated
      }
    }
    if (owners.length) {
      edits.push({ ...(matching[0] || owners[0]) })
      record.wroteManifest = name
    }
    if (matching.length) return
    if (yamlOwner(content) !== owner) throw Error(name + ' must name ' + owner)
    // A generated offer manifest contains only the owner and the three lists.
    const offers = /^requires_plugins: \[([\w-]+(?:, [\w-]+)*)?\]\r?$/m.exec(content)
    if (!owners.length && ctx.state.offerHash && offers) {
      const wanted = hermesOfferLists(offers[1]?.split(', ') ?? [])
      const eol = content.includes('\r\n') ? '\r\n' : '\n'
      if (content === yamlLists('name: ' + JSON.stringify(owner) + eol, wanted)) {
        ctx.save({ file, plain: true, text: content, value: yamlLists(complete.replaceAll('\n', eol), wanted) }, 'restored the bundle requirements')
        return
      }
    }
    if (ctx.collection) {
      const missing = fields.filter(([key]) => !new RegExp(`^(?:${key}|"${key}"|'${key}')[ \\t]*:`, 'm').test(content))
      if (missing.length) ctx.todo.push('Supply your plugin ' + missing.map(([key]) => key).join(' and ') + ' in ' + name + ', for example:\n\n' + fieldLines(missing))
    }
  }
  function pythonRegister(name, items) {
    const body = lines(items, true).trimEnd().split('\n').map(line => '    ' + line).join('\n')
    const file = destination(ctx, name)
    const current = ctx.files.entry(file).next
    // A file that holds only what setup wrote for the other copies is setup's to write again.
    const others = registerParts(ctx, name)
    if (!current || (others.length && sameText(current, Buffer.from(registerText(others))))) {
      record.register = { file: name, body }
      const bytes = Buffer.from(registerText(registerParts(ctx, name)))
      const document = ctx.files.document(file)
      document.next = sameText(document.before, bytes) ? document.before : bytes
      ctx.done.set(file, 'wrote bundle entry')
    } else {
      record.manual = { file: name, body }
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
  function mergeFile(name, values, generic = false) {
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
        for (const tool of [...Object.keys(declaration.tools || {}), ...tools]) {
          if ((`mcp_${owner}_${server}_${tool}`).length > 64) throw Error('Bundled tool name exceeds 64 characters. Use a shorter plugin name. Nothing was changed.')
        }
        if (generic) jsonEdit(ctx, edits, name, ['mcpServers', server], declaration, 'add')
      }
      if (generic) delete data.mcpServers
    }
    if (generic && ctx.id === 'antigravity' && name === 'hooks.json') {
      for (const [group, hooks] of Object.entries(data)) jsonEdit(ctx, edits, name, [group], hooks, 'add')
    } else merge(name, data)
  }
  const operations = { jsonSet: setValues, createLines, pythonRegister }

  if (!Object.keys(entry).length) throw Error('Empty bundle entry.')
  if (['pi', 'opencode'].includes(ctx.id) && ctx.manifest.value.files !== undefined) {
    const published = strings(ctx.manifest.value.files, 'package files')
    if (!published.includes('./' + folder)) jsonEdit(ctx, edits, 'package.json', ['files'], folder, 'append', previousLists)
  }
  if (ctx.id === 'hermes') {
    const example = 'For example:\n\n    {\n      "$schema": "' + HERMES_MCP_SCHEMA + '",\n      "mcpServers": {\n        "deploys": { "type": "stdio", "command": "node", "args": ["server.mjs"] }\n      }\n    }'
    const list = 'List your MCP servers in mcp/mcp.json and keep their files inside mcp/, where Hermes starts them. '
    const problem = hermesServerList(ctx)
    if (!ctx.collection) {
      ctx.todo.push('Hermes loads a plugin that carries a copy from two folders: runtime/ for your Hermes plugin, and mcp/ for your MCP servers and the copy. To finish the move:\n' +
        '  1. Move your Python code into runtime/. Setup wrote a runtime/__init__.py whose register(ctx) holds the lines that load the copy. Put the rest of your own __init__.py into that file: its imports and other top-level code above def register(ctx), and the body of your register(ctx) below those lines. Move your other Python files beside it.\n' +
        '  2. Copy the fields of your plugin.yaml, except name, into runtime/plugin.yaml, below the lines that are there. Its requires_hermes line is the oldest Hermes that loads a copy, so keep it unless your plugin needs a newer one. Then delete the root plugin.yaml and __init__.py, so the top folder holds no plugin manifest.\n' +
        '  3. ' + list + example + '\nThen run the same command again. It checks the move and records the files as you left them.')
    } else if (!servesServers) {
      // A copy that looks up the author's lists serves none of the plugin's servers.
    } else if (problem === 'none') {
      // The move is done, and the copy still has no server of this plugin to serve.
      ctx.todo.push(list + 'The copy serves the servers listed there, and there are none yet. ' + example)
    } else if (problem) {
      ctx.todo.push('Hermes does not read mcp/mcp.json as it is, so the copy has no server of yours to serve. ' + problem + ' ' + example)
    }
  }
  if (Object.hasOwn(entry, 'modules')) {
    shape(entry, ['package', 'argument', 'modules'])
    wrapModules(ctx, edits, render(entry))
  } else if (Object.hasOwn(entry, 'claudeHook')) {
    shape(entry, ['claudeHook'])
    if (ctx.id !== 'claude-code') throw Error('claudeHook requires Claude Code.')
    const hook = render(entry.claudeHook)
    shape(hook, ['file', 'export', 'as'], ['hooks', 'plugins'])
    const file = destination(ctx, hook.file)
    if (form !== 'events' && path.basename(file) === 'bundled.ts') {
      throw Error(`The ${form} hook module must be named for its polyfill. Rename bundled.ts to ${form}-bundled.ts. Nothing was changed.`)
    }
    if (!ctx.files.entry(file).next) throw Error('Missing bundle hook: ' + hook.file)
    record.hook = hook
  } else if (Object.hasOwn(entry, 'copilotServers')) {
    shape(entry, ['copilotServers'], ['copilotHooks'])
    if (ctx.id !== 'copilot') throw Error('copilotServers requires Copilot CLI.')
    const { file, prefix } = copilotServerLocation(ctx, edits)
    const target = pluginPath(ctx.dir, file)
    const claude = claudeReads(ctx, target)
    for (const [key, value] of Object.entries(object(render(entry.copilotServers), 'copilotServers'))) {
      const { servers } = ctx.files.json(statePath('codex', ctx.dir), {}).value.bundles ? codexEntries(ctx, target) : {}
      if (servers?.includes(key)) {
        throw Error(`Codex and Copilot both read ${file}, and Codex's copy already uses the name ${key} there. Run ${command('update', [], { fragment: true })} first, which gives Codex a list of its own, then run this command again. Nothing was changed.`)
      }
      jsonEdit(ctx, edits, file, [...prefix, key], claude ? portableServer(value) : value, 'add')
    }
    if (Object.hasOwn(entry, 'copilotHooks')) {
      const hooks = object(render(entry.copilotHooks), 'copilotHooks')
      const location = copilotHookLocation(ctx, edits)
      for (const [event, actions] of Object.entries(hooks)) {
        jsonEdit(ctx, edits, location.file, [...location.prefix, safeKey(event)], array(actions, 'copilotHooks.' + event), 'append', previousLists)
      }
    }
  } else if (Object.hasOwn(entry, 'codexServers')) {
    shape(entry, ['codexServers'], ['reservedOwners'])
    if (ctx.id !== 'codex' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(owner) || strings(entry.reservedOwners, 'reserved owners').includes(owner)) {
      throw Error('The Codex bundle needs a distinct lowercase plugin name using letters, digits and single hyphens.')
    }
    // An explicit inventory is a publisher decision until setup runs again.
    // Automatic exclusions expire, so their registration must stay live.
    const servers = render(entry.codexServers)
    if (DETECTABLE.includes(form) && (ctx.explicitInventory || record.dormant)) {
      const settings = ctx.files.json(withoutLinks(ctx.dir, folder + '/bundle.json'), {}).value
      const skipped = new Set(Array.isArray(settings.skipServers) ? settings.skipServers : [])
      const upstream = probeEntries(ctx)
      const customized = Object.entries(record.previousServers ?? {}).some(([key, value]) => !isDeepStrictEqual(value, servers[key]))
      if (!customized && !settings.autoDiscovery && upstream.length && upstream.every(([name]) => skipped.has(name))) {
        delete record.previousServers
        record.dormant = true
        return
      }
      delete record.dormant
    }
    const { doc } = codexServerFile(ctx)
    record.serverKeys = Object.keys(object(servers, 'codexServers'))
    const name = path.relative(ctx.dir, doc.file).split(path.sep).join('/')
    // Publish the inline map before editing the selected file.
    ctx.save(doc, 'names the owner servers')
    // Never put Codex-only hooks in a hook file Claude Code or Copilot reads too.
    if (sessionStart && (form === 'events' || form === 'tasks') &&
        !ctx.files.entry(pluginPath(ctx.dir, HOSTS['claude-code'].manifest)).next) {
      const own = './.codex-plugin/hooks.json'
      const declared = ctx.manifest.value.hooks
      const shared = ctx.files.entry(pluginPath(ctx.dir, 'hooks/hooks.json')).next && !setupHooksOnly(ctx)
      const hook = { hooks: [{ type: 'mcp_tool', server: owner + '-' + form, tool: form + '_session_start', input: {} }] }
      if (declared === own || (copilotPlugin(ctx) && !declared && !shared)) {
        // Codex reads the file its manifest names in place of hooks/hooks.json.
        jsonEdit(ctx, edits, HOSTS.codex.manifest, ['hooks'], own)
        jsonEdit(ctx, edits, own.slice(2), ['hooks', 'SessionStart'], hook, 'append', previousLists)
      } else if (!copilotPlugin(ctx) && (!declared || declared === './hooks/hooks.json')) {
        jsonEdit(ctx, edits, 'hooks/hooks.json', ['hooks', 'SessionStart'], hook, 'append', previousLists)
      }
    }
    const previous = record.previousServers || {}
    delete record.previousServers
    for (const [key, server] of Object.entries(servers)) {
      // Environment names the author added to the launcher stay on it.
      const kept = Array.isArray(server.env_vars) && Array.isArray(previous[key]?.env_vars)
        ? previous[key].env_vars.filter(name => !server.env_vars.includes(name)) : []
      jsonEdit(ctx, edits, name, ['mcpServers', key], kept.length ? { ...server, env_vars: [...server.env_vars, ...kept] } : server, 'add')
    }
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
          else mergeFile(name, value, true)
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
    const shared = heldElsewhere(ctx, edits, { file: 'package.json', path: ['pi', key], append: './' + key })
    if (!implicit && !shared && !previous?.includes('./' + key)) continue
    if (fs.statSync(path.join(ctx.dir, key), { throwIfNoEntry: false })?.isDirectory() && !(key === 'extensions' && copilotExtensionsOnly(ctx))) {
      jsonEdit(ctx, edits, 'package.json', ['pi', key], './' + key, 'append', previousLists)
    }
  }
}

/** Whether extensions/ holds nothing but what this command wrote for Copilot. */
function copilotExtensionsOnly(ctx) {
  const { bundles, offerHash } = ctx.files.json(statePath('copilot', ctx.dir), {}).value
  const ours = Object.values(bundles || {}).flatMap(record => record.edits || [])
    .filter(edit => edit.file.startsWith('extensions/')).map(edit => edit.file.split('/')[1])
  if (offerHash) ours.push(path.dirname(HOSTS.copilot.source).split('/')[1])
  const found = fs.readdirSync(path.join(ctx.dir, 'extensions'), { withFileTypes: true }).map(entry => entry.name)
  return found.length > 0 && found.every(name => ours.includes(name))
}

function identifier(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z_$][\w$]*$/.test(value)) throw Error('Invalid module identifier: ' + value)
  return value
}

/** The modules an export can load, whatever its conditions. Type declarations are not among them. */
function exportedModules(branch) {
  if (typeof branch === 'string') return /\.d\.[cm]?ts$/.test(branch) ? [] : [branch]
  if (!branch || typeof branch !== 'object') return []
  const loaded = Object.entries(branch).filter(([condition]) => !/^types(?:@|$)/.test(condition))
  return [...new Set(loaded.flatMap(([, value]) => exportedModules(value)))]
}

const escaped = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The author's own files that import a module setup wrote, or anything in a
 * copy's folder. Files in the copies' folders are setup's.
 */
function importsOf(ctx, target) {
  const found = []
  const folders = [ctx.dir]
  for (let budget = 5000; folders.length && budget > 0;) {
    const dir = folders.pop()
    let items
    try { items = fs.readdirSync(dir, { withFileTypes: true }) } catch { continue }
    const spec = escaped(relative(dir, target))
    for (const item of items) {
      budget--
      const file = path.join(dir, item.name)
      if (item.isDirectory()) {
        if (item.name !== 'node_modules' && !item.name.startsWith('.') && file !== target && !fs.existsSync(path.join(file, RECEIPT))) folders.push(file)
        continue
      }
      if (!item.isFile() || file === target || !/(?<!\.d)\.[cm]?[jt]sx?$/.test(item.name)) continue
      let text
      try { text = fs.statSync(file).size <= 2 * 1024 * 1024 ? fs.readFileSync(file, 'utf8') : '' } catch { continue }
      const match = new RegExp(`(['"\`])(${spec}(?:/[^'"\`\\n]+)?)\\1`).exec(text)
      if (match) found.push({ file, text, spec: match[2] })
    }
  }
  return found.sort((a, b) => (a.file > b.file) - (a.file < b.file))
}

/** A line with one call replaced by the call's first argument, when another call is left in it. */
function withoutCall(line, name) {
  const start = new RegExp('(?<![\\w$])' + escaped(name) + '\\s*\\(').exec(line)
  if (!start) return
  const open = start.index + start[0].length
  let depth = 0, quote, comma
  for (let at = open; at < line.length; at++) {
    const char = line[at]
    if (quote) {
      if (char === '\\') at++
      else if (char === quote) quote = undefined
    } else if (/['"`]/.test(char)) quote = char
    else if (/[([{]/.test(char)) depth++
    else if (char === ',' && !depth) comma ??= at
    else if (/[)\]}]/.test(char) && depth-- === 0) {
      const rest = line.slice(0, start.index) + line.slice(open, comma ?? at).trim() + line.slice(at + 1)
      return /[\w$]\s*\(/.test(rest) ? rest : undefined
    }
  }
}

/** The lines to take out of one of those files: the import, and the calls to what it imports. */
function importLines({ file, text, spec }) {
  const imported = [...text.matchAll(new RegExp(`import\\s*\\{([^}]*)\\}\\s*from\\s*['"\`]${escaped(spec)}`, 'g'))]
  const names = imported.flatMap(match => match[1].split(',')).map(name => name.trim().split(/\s+as\s+/).at(-1)).filter(Boolean)
  const calls = names.map(name => new RegExp('(?<![\\w$])' + escaped(name) + '\\s*\\('))
  const print = line => '    ' + (line.trim().length > 200 ? line.trim().slice(0, 200) + '…' : line.trim()) + '\n'
  const lines = [], changed = []
  for (const line of text.split(/\r?\n/)) {
    const called = names.find((_, index) => calls[index].test(line))
    // Another copy's call around the same export stays.
    const rest = called && !line.includes(spec) ? withoutCall(line, called) : undefined
    if (rest) changed.push(`Change this line:\n\n${print(line)}\nto:\n\n${print(rest)}`)
    else if (called || line.includes(spec)) lines.push(line)
  }
  return `In ${shown(file)}, remove ${lines.length > 1 ? 'these lines' : 'this line'}:\n\n` + lines.map(print).join('') + changed.map(text => '\n' + text).join('')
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
    // Node loads index.js for a package that names no entry.
    const implicit = item.fallback === 'main' && ctx.files.entry(pluginPath(ctx.dir, 'index.js')).next ? './index.js' : undefined
    const original = registrationDoc(ctx, file).value.exports?.[key] ?? (item.fallback && (pkg[safeKey(item.fallback)] ?? implicit))
    const spec = file => JSON.stringify(relative(path.dirname(target), file))
    if (original && typeof original !== 'string') {
      const paths = exportedModules(original)
      if (!paths.length) throw Error(`No module path in ${name} export ${key}.`)
      // The step is done once a file of the author's imports the copy.
      if (importsOf(ctx, module).length) continue
      for (const candidate of paths) {
        const ownerFile = destination(ctx, candidate)
        const from = JSON.stringify(relative(path.dirname(ownerFile), module))
        const step = [candidate, key].join('\0')
        ctx.wraps ??= new Map()
        ctx.wraps.set(step, [...(ctx.wraps.get(step) ?? []), { candidate, key, factory, from, argument: JSON.stringify(entry.argument) }])
      }
      continue
    }
    if (item.fallback && !original) {
      throw Error(`${HOSTS[ctx.id].title} loads a plugin's server module from exports[${JSON.stringify(key)}] or ${item.fallback} in ${name}, and this ${name} names neither${item.fallback === 'main' ? ', with no index.js beside it' : ''}. The copy wraps that module, so name it there and run the same command again. Nothing was changed.`)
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

/** One step for each module of the author's that has to wrap its own export, whatever the number of copies. */
function wrapSteps(ctx) {
  for (const calls of ctx.wraps?.values() ?? []) {
    const { candidate, key } = calls[0]
    const names = new Set(calls.map(call => call.factory))
    const value = calls.reduce((inner, call) => `${call.factory}(${inner}, ${call.argument})`, 'original')
    ctx.todo.push(`If OpenCode loads ${candidate} for export ${key}, give its present default export the name original, or another name that is free, and use these lines:\n\n` +
      calls.map(call => `    import { ${call.factory} } from ${call.from}\n`).join('') + `    export default ${value}` +
      (names.size === calls.length ? '' : '\n\nGive each import a name of its own.'))
  }
  delete ctx.wraps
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
  const used = ctx.id === 'opencode' ? importsOf(ctx, receipt.root) : []
  undoEntry(ctx, record)
  if (used.length) {
    ctx.todo.push(`Your plugin still loads the ${extension} copy. ${used.map(importLines).join('\n')}\nYour plugin stays the default export of its file. Then delete ${record.folder}.`)
  } else if (manualHook || record.manual) {
    ctx.todo.push(`Remove the manual registration for ${extension} from your module. Its copy remains at ${record.folder}.`)
  } else {
    removeObsolete(ctx, receipt, new Set())
    removeFile(ctx, receipt.doc.file, 'removed bundle record')
  }
  delete ctx.state.bundles[extension]
  ctx.bundleChanged = true
}

/** The module spec an author's hooks module uses for a bundled hook. */
function hookSpec(ctx, record, own) {
  return relative(path.dirname(own), withoutLinks(ctx.dir, bundlePath(record.hook.file, 'hook'))).replace(/\.ts$/, '')
}

function manualHookCalls(hook, text) {
  if (!hook.hooks) return `the ${hook.as}(on, options) call`
  if (text.includes(hook.as + 'Hooks(on')) return `the calls to ${hook.as}Hooks and ${hook.as}Plugins`
  return `the call to ${hook.as}`
}

/** Drop the record and the registration of a copy that is no longer on disk. */
function forgetBundle(ctx, extension, record) {
  if (record.hook) {
    const { own } = claudeHookFiles(ctx)
    const spec = own && hookSpec(ctx, record, own)
    const text = own && ctx.files.entry(own).next?.toString('utf8')
    if (text?.includes(spec)) {
      ctx.todo.push(`Your hooks module (${shown(own)}) still imports the deleted copy. Remove its import of ${spec} and ${manualHookCalls(record.hook, text)}.`)
    }
    ctx.oldHooks = [...(ctx.oldHooks || []), withoutLinks(ctx.dir, bundlePath(record.hook.file, 'hook'))]
  }
  const used = ctx.id === 'opencode' ? importsOf(ctx, withoutLinks(ctx.dir, bundlePath(record.folder, 'installed folder'))) : []
  if (used.length) ctx.todo.push(`Your plugin still imports the deleted copy.\n${used.map(importLines).join('\n')}\nYour plugin stays the default export of its file.`)
  undoEntry(ctx, record)
  delete ctx.state.bundles[extension]
  ctx.bundleChanged = true
}

/**
 * Remove a bundled copy with everything setup added for it. While the plugin's
 * own code still loads the copy, nothing is removed and the answer is true.
 */
function removeBundle(ctx, extension) {
  const record = ctx.state.bundles[extension]
  const receipt = readReceipt(ctx, record.folder, ctx.id, extension)
  const text = file => ctx.files.entry(file).next?.toString('utf8') ?? ''
  const steps = []
  if (record.hook) {
    const { own } = claudeHookFiles(ctx)
    const spec = own && hookSpec(ctx, record, own)
    if (own && text(own).includes(spec)) {
      steps.push(`In ${shown(own)}, remove the import of ${spec} and ${manualHookCalls(record.hook, text(own))}.`)
    }
  }
  const written = array(record.edits, 'bundle entry record').filter(edit => edit.hash)
  if (record.register) {
    const { file: name, body } = record.register
    const current = ctx.files.entry(destination(ctx, name)).next
    if (current && !sameText(current, Buffer.from(registerText(registerParts(ctx, name)))) && current.toString('utf8').includes(record.folder)) {
      steps.push(`In ${name}, remove these lines from register(ctx):\n\n${body}\n`)
    }
  }
  const manual = record.manual && (record.manual.file || 'runtime/__init__.py')
  for (const name of new Set([...written.map(edit => edit.file), ...(manual ? [manual] : [])])) {
    // The runtime manifest describes the plugin. Its Python entry point loads the copy.
    if (ctx.id === 'hermes' && name === 'runtime/plugin.yaml') continue
    const file = destination(ctx, name)
    const edit = written.find(item => item.file === name)
    if (!text(file).includes(record.folder) || (edit && matchesHash(ctx.files.entry(file).next, edit.hash))) continue
    steps.push(name === manual && record.manual.body ? `In ${name}, remove these lines from register(ctx):\n\n${record.manual.body}\n` :
      `${name} was changed after setup and still loads ${record.folder}. Remove the lines that load it.`)
  }
  if (ctx.id === 'opencode') {
    const used = importsOf(ctx, receipt.root)
    steps.push(...used.map(importLines))
    if (used.length) steps.push('Your plugin stays the default export of its file. Build again if one of these files is built from another.')
  }
  if (steps.length) {
    ctx.todo.push(`${steps.join('\n')}\nThen run the same command again to remove the copy.`)
    return 'loaded'
  }
  if (record.hook) ctx.oldHooks = [...(ctx.oldHooks || []), withoutLinks(ctx.dir, bundlePath(record.hook.file, 'hook'))]
  // Hermes reads the author's server list through the manifest beside it. One that setup
  // created keeps its name while that list is there.
  const portable = 'mcp/plugin.json'
  const created = array(ctx.state.containers ?? [], 'containers').some(item => item?.file === portable && !item.path?.length)
  if (ctx.id === 'hermes' && created && Object.keys(ctx.state.bundles).length === 1 && ctx.files.entry(withoutLinks(ctx.dir, 'mcp/mcp.json')).next) {
    const stays = edit => edit.file === portable && edit.path?.length === 1 && ['$schema', 'name'].includes(edit.path[0])
    if (record.edits.some(stays)) {
      record.edits = record.edits.filter(edit => !stays(edit))
      ctx.notes.push(`  ${portable} keeps its name, because Hermes reads mcp/mcp.json through it.`)
    }
  }
  // A manifest setup wrote and the author then filled in is the plugin's own now.
  const manifest = ctx.id === 'hermes' && record.wroteManifest
  undoEntry(ctx, record)
  if (manifest && Object.keys(ctx.state.bundles).length === 1 && ctx.files.entry(destination(ctx, manifest)).next) {
    const folder = path.posix.dirname(manifest)
    const edit = written.find(edit => edit.file === manifest)
    if (edit && ctx.state.offerHash && yamlNames(text(destination(ctx, manifest)), 'requires_plugins').length) {
      // Removing the last offer can return this file to the exact bundle manifest.
      ctx.state.offerBaseManifestHash = edit.hash
      ctx.notes.push(`  The install offer still uses ${manifest}.`)
    } else if (ctx.files.entry(destination(ctx, folder + '/__init__.py')).next) {
      ctx.notes.push(`  ${manifest} and ${folder}/__init__.py stay, because your plugin is in ${folder}/ now. To load it from the top folder again, move both files back up. Hermes then reads the top folder alone, so servers you list in mcp/mcp.json are no longer loaded.`)
      ctx.notes.push(`  Setup wrote the requires_hermes line in ${manifest} for the copy. Remove it if your plugin has no minimum Hermes version of its own.`)
    } else ctx.notes.push(`  ${manifest} stays because it was changed after setup.`)
  }
  removeObsolete(ctx, receipt, new Set())
  removeFile(ctx, receipt.doc.file, 'removed bundle record')
  removeFile(ctx, withoutLinks(receipt.root, 'bundle.json'), 'removed bundle settings')
  const kept = Object.keys(receipt.owned).filter(name => ctx.files.entry(withoutLinks(receipt.root, name)).next)
  if (kept.length) {
    ctx.todo.push(`These files in ${record.folder} were changed after they were copied, so they were left in place: ${kept.join(', ')}. Delete them when you no longer need them.`)
  }
  delete ctx.state.bundles[extension]
  ctx.bundleChanged = true
  return kept.length ? 'edited' : 'removed'
}

/** OpenCode gives the copy to the server plugin whose id it is told. */
function openCodeOwner(ctx, opts, record) {
  if (opts.owner !== undefined) {
    if (!opts.owner.trim() || /[\x00-\x1f\x7f]/.test(opts.owner)) throw Error('Give --owner the id your OpenCode server plugin exports.')
    return opts.owner
  }
  if (record.owner) return record.owner
  const pkg = ctx.manifest.value
  const byPath = pkg.exports && typeof pkg.exports === 'object' && Object.keys(pkg.exports).some(key => key.startsWith('.'))
  const entry = (byPath ? pkg.exports['.'] : pkg.exports) ?? pkg.main ??
    (ctx.files.entry(pluginPath(ctx.dir, 'index.js')).next ? './index.js' : undefined)
  const modules = exportedModules(entry)
  const ids = new Set(modules.flatMap(file => [...(ctx.files.entry(pluginPath(ctx.dir, file)).next?.toString('utf8') ?? '')
    .matchAll(/\bid\s*:\s*(['"`])([^'"`\n\\$]+)\1/g)].map(match => match[2])))
  if (ids.size === 1) return [...ids][0]
  ctx.todo.push(`OpenCode starts the copy only for the id your server plugin exports. The command could not read one id from ${modules.length === 1 ? modules[0] : 'the server module'}, so it used the package name, ${JSON.stringify(pkg.name)}. If the id differs, run again with --owner <id>.`)
  return pkg.name
}

/** The top-level names a plugin.yaml list holds. */
function yamlNames(text, key) {
  const lines = text.split(/\r?\n/)
  const start = lines.findIndex(line => line.startsWith(key + ':'))
  if (start < 0) return []
  const flow = /^\[([^\]]*)\]/.exec(lines[start].slice(key.length + 1).trim())
  const items = flow ? flow[1].split(',') : []
  if (!flow) {
    for (const line of lines.slice(start + 1)) {
      const item = /^\s*-\s+(.+?)\s*(?:#.*)?$/.exec(line)
      if (item) items.push(item[1])
      else if (line.trim() && !line.trimStart().startsWith('#')) break
    }
  }
  return items.map(item => item.trim().replace(/^(['"])(.*)\1$/, '$2')).filter(Boolean)
}

/** The full polyfills this plugin offers to install on one host. */
function offeredNames({ id, dir, files, state, manifest }) {
  const list = name => {
    const value = files.json(pluginPath(dir, name), []).value
    return Array.isArray(value) ? value.filter(item => typeof item === 'string') : []
  }
  if (id === 'claude-code') {
    const deps = Array.isArray(manifest.value.optionalDependencies) ? manifest.value.optionalDependencies : []
    return deps.filter(claudeDependency).map(item => typeof item === 'string' ? item.slice(0, -MARKETPLACE.length - 1) : item.name)
  }
  if (id === 'pi' || id === 'opencode') {
    return Array.isArray(manifest.value.agentPolyfill) ? manifest.value.agentPolyfill.filter(item => typeof item === 'string') : []
  }
  if (id === 'hermes') return yamlNames(manifest.value, 'requires_plugins')
  if (id === 'copilot') {
    const folder = typeof manifest.value.extensions === 'string' ? manifest.value.extensions : 'extensions'
    return list(path.join(folder, 'offer-polyfill/polyfills.json'))
  }
  if (id === 'cursor') return []
  if (id === 'muse') return list('hooks/polyfills.json')
  if (id === 'antigravity') {
    const hooks = files.json(pluginPath(dir, 'hooks.json'), {}).value
    return hooks && Object.hasOwn(hooks, 'polyfill-offer') ? list(state.separate ? 'polyfills.antigravity.json' : 'polyfills.json') : []
  }
  let wrapped = false
  try { wrapped = Object.values(codexConfig({ dir, files, manifest }).servers).some(server => codexWrapper(dir, server)) } catch { /* no server file */ }
  return state.module || wrapped ? list(state.separate ? 'polyfills.codex.json' : 'polyfills.json') : []
}

/** What --list prints for one host. */
async function listing(dir, files, id, { state, bundles, offers }, source) {
  const host = HOSTS[id]
  const lines = [host.title]
  for (const form of bundles) {
    const folder = state.bundles?.[form]?.folder ?? state.folder
    const read = name => files.json(withoutLinks(dir, bundlePath(folder, 'installed folder') + '/' + name), {}).value
    const settings = read('bundle.json')
    const receipt = read(RECEIPT)
    const notes = [!effectiveAsk(settings, receipt.settings) ? 'starts without asking' : id === 'muse' ? 'shows a notice once and waits to be turned on' : 'asks once before it starts']
    if (settings.combine === false) notes.push('does not combine with other copies')
    lines.push(`  ${form.padEnd(14)}bundled copy, version ${receipt.version ?? 'unknown'}, in ${folder}. It ${notes.join(' and ')}.`)
    for (const key of Object.keys(receipt.settings?.lists || {})) {
      lines.push(`    ${key}: ${strings(settings[key], folder + '/bundle.json ' + key).join(', ') || 'none'}`)
    }
  }
  for (const form of offers) lines.push(`  ${form.padEnd(14)}offers once to install ${host.names[form]}.`)
  // A polyfill that can only be bundled has no full plugin name, and is still one the plugin could have.
  let forms = Object.keys(host.names)
  let available
  try {
    const found = await capabilities(id, source, bundles)
    forms = [...new Set([...forms, ...found.available.keys()])]
    available = found.lines
  } catch (error) {
    available = [`  What can be bundled could not be read. ${error.message}`]
  }
  const rest = forms.filter(form => !bundles.includes(form) && !offers.includes(form) && !Object.hasOwn(host.native || {}, form))
  if (rest.length) lines.push(`  Not set up: ${rest.join(', ')}.`)
  for (const [form, why] of Object.entries(host.native || {})) lines.push(`  No polyfill needed for ${form}: ${why}.`)
  if (source.packageDefault) lines.push(source.packageDefault)
  else if (state.ref) lines.push(`  The files come from AgentPolyfill at ${state.ref}.`)
  return [...lines, ...available].join('\n')
}

async function capabilities(id, source, bundles) {
  const host = HOSTS[id]
  const candidates = [...new Set([...Object.keys(host.names), ...source.families(), ...bundles.filter(form => /^[a-z0-9][a-z0-9-]*$/.test(form))])]
  const manifests = (await Promise.all(candidates.map(form => bundleManifest(source, form, id)))).filter(Boolean)
  const available = new Map(manifests.filter(bundle => !bundle.unpublished).map(bundle => [bundle.extension, bundle]))
  const waiting = manifests.filter(bundle => bundle.unpublished).map(bundle => bundle.extension)
  const offers = Object.keys(host.names).filter(form => !available.has(form) && !waiting.includes(form))
  const lines = [`  Can bundle: ${[...available.keys()].join(', ') || 'none'}.`,
    ...(waiting.length ? [`  Can bundle after its release: ${waiting.join(', ')}.`] : []),
    `  Can only offer: ${offers.join(', ') || 'none'}.`]
  return { available, offers, lines }
}

async function availableForms(id, source, bundles = []) {
  // What is set up is on disk. What the source offers may need the network, and a list still prints without it.
  try {
    return (await capabilities(id, source, bundles)).lines
  } catch (error) {
    return [`  What can be bundled could not be read. ${error.message}`]
  }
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
/** Where each value of a JSON text starts and ends. The text has already parsed. */
function jsonSpans(text) {
  let i = text.charCodeAt(0) === 0xFEFF ? 1 : 0
  const space = () => { while (' \t\r\n'.includes(text[i]) && i < text.length) i++ }
  function string() {
    const start = i++
    while (text[i] !== '"') i += text[i] === '\\' ? 2 : 1
    return JSON.parse(text.slice(start, ++i))
  }
  function value() {
    space()
    const node = { start: i }
    if (text[i] === '{') {
      node.members = new Map()
      i++
      space()
      if (text[i] === '}') i++
      else for (;;) {
        space()
        const keyStart = i
        const key = string()
        space()
        i++
        const member = value()
        member.keyStart = keyStart
        node.members.set(key, member)
        space()
        if (text[i++] === '}') break
      }
    } else if (text[i] === '[') {
      node.items = []
      i++
      space()
      if (text[i] === ']') i++
      else for (;;) {
        node.items.push(value())
        space()
        if (text[i++] === ']') break
      }
    } else if (text[i] === '"') string()
    else while (i < text.length && !',]} \t\r\n'.includes(text[i])) i++
    node.end = i
    return node
  }
  return value()
}

/**
 * JSON for a changed document that keeps the author's own text: a value that
 * did not change is written back exactly as it was, and a list or object kept
 * on one line stays on one line. A document whose value is the original again
 * is the original text.
 */
function formatJson(value, text, indent, eol, keepMembers) {
  const root = jsonSpans(text)
  const source = node => text.slice(node.start, node.end)
  const same = (node, value) => Boolean(node) && (node.json ??= JSON.stringify(JSON.parse(source(node)))) === JSON.stringify(value)
  // A new list of plain values is laid out like the lists already in the file.
  let oneLine
  function listsOnOneLine() {
    if (oneLine !== undefined) return oneLine
    const found = []
    const walk = node => {
      if (node?.items) {
        if (node.items.length && node.items.every(item => !item.items && !item.members)) found.push(!/[\r\n]/.test(source(node)))
        node.items.forEach(walk)
      } else if (node?.members) for (const member of node.members.values()) walk(member)
    }
    walk(root)
    return (oneLine = found.length > 0 && found.every(Boolean))
  }
  function emit(value, node, depth, flat) {
    if (same(node, value)) return source(node)
    if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
    const list = Array.isArray(value)
    const [open, close] = list ? '[]' : '{}'
    const used = new Set()
    const child = (key, item, index) => {
      if (!list) return node?.members?.get(key)
      const items = node?.items || []
      const found = items.find(other => !used.has(other) && same(other, item)) ||
        (item && typeof item === 'object' && items[index] && !used.has(items[index]) ? items[index] : undefined)
      if (found) used.add(found)
      return found
    }
    const entries = (list ? value.map((item, index) => [index, item]) : Object.entries(value))
      .filter(([, item]) => list || (item !== undefined && typeof item !== 'function'))
    // Copilot can keep its declarations inline or in a bare map. Preserve each
    // existing key, colon and separator, including whitespace in an empty map.
    if (keepMembers && !list && node?.members) {
      const members = [...node.members.values()]
      const first = members[0]
      const last = members.at(-1)
      const head = text.slice(node.start, first?.keyStart ?? node.start + 1)
      const tail = text.slice(last?.end ?? node.start + 1, node.end)
      const inline = !source(node).includes('\n')
      const spacing = inline ? (/:\s/.test(source(node)) ? ' ' : '') : eol + indent.repeat(depth + 1)
      const parts = entries.map(([key, item], index) => {
        const member = node.members.get(key)
        const prior = members[members.indexOf(member) - 1]
        const separator = !index ? '' : prior ? text.slice(prior.end, member.keyStart) : ',' + spacing
        const colon = inline && !spacing ? ':' : ': '
        const label = member ? text.slice(member.keyStart, member.start) : JSON.stringify(key) + colon
        return separator + label + emit(item, member, depth + 1, inline && { spaced: Boolean(spacing) })
      })
      return head + parts.join('') + tail
    }
    if (!entries.length) return open + close
    const was = node && (list ? node.items : node.members) ? source(node) : undefined
    const line = flat || !indent || (was !== undefined && !/[\r\n]/.test(was) && was.replace(/\s/g, '').length > 2) ||
      (!node && list && entries.every(([, item]) => item === null || typeof item !== 'object') && listsOnOneLine())
    if (line) {
      // The spacing of the line it replaces, then of the line around it, then of the document.
      const spaced = was !== undefined && /[:,]/.test(was) ? /[:,]\s/.test(was) : flat ? flat.spaced : Boolean(indent)
      const pad = was !== undefined && /^[\[{]\s/.test(was) ? ' ' : ''
      const parts = entries.map(([key, item], index) =>
        (list ? '' : JSON.stringify(key) + (spaced ? ': ' : ':')) + emit(item, child(key, item, index), depth + 1, { spaced }))
      return open + pad + parts.join(spaced ? ', ' : ',') + pad + close
    }
    const parts = entries.map(([key, item], index) =>
      indent.repeat(depth + 1) + (list ? '' : JSON.stringify(key) + ': ') + emit(item, child(key, item, index), depth + 1))
    return open + eol + parts.join(',' + eol) + eol + indent.repeat(depth) + close
  }
  const body = emit(value, root, 0)
  return keepMembers ? text.slice(0, root.start) + body + text.slice(root.end) : body
}

const LOCK_WAIT = 15000
const LOCK_BEAT = 5000
/** The lock this run holds. */
let lock

/**
 * One run at a time changes a plugin. The lock lies in the system's temporary
 * folder, so it is never committed or published with the plugin. A second run
 * waits a little for the first. A lock whose run is gone is taken over.
 */
async function lockPlugin(dir) {
  const file = path.join(os.tmpdir(), `agentpolyfill-${process.getuid?.() ?? ''}-${digest(dir).slice(0, 32)}.lock`)
  const token = process.pid + ' ' + randomUUID()
  const read = () => { try { return fs.readFileSync(file, 'utf8') } catch { return undefined } }
  const deadline = Date.now() + LOCK_WAIT
  let told = false
  for (;;) {
    try {
      fs.writeFileSync(file, token, { flag: 'wx' })
      break
    } catch (error) {
      // Without a place for a lock, commit() still notices files that another run changed.
      if (error.code !== 'EEXIST') return
    }
    const other = read()
    if (abandonedLock(file, other)) takeLock(file, other)
    else if (Date.now() >= deadline) {
      throw Error(`Another run of this command is still working on ${shown(dir) === '.' ? 'this plugin' : shown(dir)}${/^\d+ /.test(other ?? '') ? ` (process ${other.split(' ')[0]})` : ''}. Wait for it to finish, then run this command again. Nothing was changed.`)
    } else {
      if (!told && other !== undefined) {
        console.error('Waiting for another run in this plugin to finish.')
        told = true
      }
      await new Promise(resolve => setTimeout(resolve, 100))
    }
  }
  // A run that is alive keeps its lock fresh, so a reused process number does not hold one for ever.
  const beat = setInterval(() => { try { const now = new Date(); fs.utimesSync(file, now, now) } catch { /* Taken over. */ } }, LOCK_BEAT)
  beat.unref()
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP']
  const held = () => read() === token
  function release() {
    clearInterval(beat)
    process.off('exit', release)
    for (const signal of signals) process.off(signal, stop)
    if (held()) fs.rmSync(file, { force: true })
    lock = undefined
  }
  function stop(signal) {
    release()
    process.kill(process.pid, signal)
  }
  process.on('exit', release)
  for (const signal of signals) process.on(signal, stop)
  lock = { held, release }
}

function abandonedLock(file, text) {
  if (text === undefined) return false
  let age
  try { age = Date.now() - fs.statSync(file).mtimeMs } catch { return false }
  const pid = Number(text.split(' ')[0])
  if (age > 12 * LOCK_BEAT) return true
  // A run writes its number right after it makes the file.
  if (!pid) return age > LOCK_BEAT
  try { process.kill(pid, 0) } catch (error) { return error.code === 'ESRCH' }
  return false
}

function takeLock(file, seen) {
  const aside = file + '.' + randomUUID()
  // Only one of several waiting runs can move the file.
  try { fs.renameSync(file, aside) } catch { return }
  try {
    // A run that took the lock since it was read gets it back.
    if (fs.readFileSync(aside, 'utf8') !== seen) fs.linkSync(aside, file)
  } catch { /* Its owner notices before it writes. */ }
  fs.rmSync(aside, { force: true })
}

// While commit() replaces files, JOURNAL lists what it is doing. Once every
// file is in place it becomes DONE, and only the saved originals are left to go.
const JOURNAL = '.add-polyfill-run.json'
const DONE = '.add-polyfill-run-done.json'
const interrupted = dir => [JOURNAL, DONE].some(name => fs.lstatSync(path.join(dir, name), { throwIfNoEntry: false })?.isFile())

/** The files a journal may name: the plugin's, and the marketplace of the repository it is in. */
function journalPath(dir, entry) {
  if (typeof entry !== 'string') throw Error('Invalid path')
  const file = path.resolve(dir, entry)
  const rel = path.relative(dir, file).split(path.sep).join('/')
  if (!path.isAbsolute(rel) && !rel.startsWith('../')) return withoutLinks(dir, rel)
  const [folder, parent, name] = [path.dirname(path.dirname(file)), path.basename(path.dirname(file)), path.basename(file)]
  const above = dir.startsWith(folder.endsWith(path.sep) ? folder : folder + path.sep)
  if (!above || parent !== '.claude-plugin' || !(name === 'marketplace.json' || name.startsWith('.add-polyfill-'))) throw Error('Path outside the plugin')
  return withoutLinks(folder, parent + '/' + name)
}

/** Undo a run that was stopped while it replaced files, or finish one that only had its originals left to delete. */
function recoverRun(dir) {
  if (!interrupted(dir)) return
  const done = path.join(dir, DONE)
  const finished = fs.existsSync(done)
  const file = finished ? done : path.join(dir, JOURNAL)
  let rows
  // An unreadable journal was still being written, before the first change.
  try { rows = JSON.parse(fs.readFileSync(file, 'utf8')).files } catch { rows = [] }
  const kept = []
  let restored = 0
  for (const row of Array.isArray(rows) ? [...rows].reverse() : []) {
    let item
    try {
      const temp = journalPath(dir, row.temp)
      if (!/^\.add-polyfill-[0-9a-f-]{36}$/.test(path.basename(temp))) continue
      item = { target: journalPath(dir, row.file), original: journalPath(dir, row.original), temp, backup: journalPath(dir, row.temp + '.original') }
    } catch { continue }
    const { target, original, temp, backup } = item
    const exists = name => Boolean(fs.lstatSync(name, { throwIfNoEntry: false })?.isFile())
    if (finished) fs.rmSync(backup, { force: true })
    else {
      const installed = !exists(temp) && exists(target)
      const untouched = installed && row.next && digest(fs.readFileSync(target)) === row.next
      if (exists(backup)) {
        if (installed && !untouched) kept.push({ target, backup })
        else {
          if (installed && original !== target) fs.unlinkSync(target)
          fs.renameSync(backup, original)
          restored++
        }
      } else if (!row.before && untouched) {
        fs.unlinkSync(target)
        restored++
      }
    }
    fs.rmSync(temp, { force: true })
    dropFolders(dir, path.dirname(target))
  }
  fs.rmSync(file, { force: true })
  if (restored) console.error(`An earlier run was stopped while it changed files. ${restored === 1 ? 'The file it had changed is' : `The ${restored} files it had changed are`} back as ${restored === 1 ? 'it was' : 'they were'}.`)
  for (const { target, backup } of kept) {
    console.error(`${shown(target)} was edited after an earlier run was stopped, so it was left as it is. ${shown(backup)} holds the version from before that run. Compare the two, then delete it.`)
  }
}

/** Take out folders that hold nothing any more, up to the plugin's own. */
function dropFolders(root, folder) {
  for (; folder.startsWith(root + path.sep); folder = path.dirname(folder)) {
    try { fs.rmdirSync(folder) } catch { return }
  }
}

/** Copies and records first, then new files, then the manifests that name them. Files go once nothing names them. */
function writeOrder({ file, owner, next, before }) {
  if (!next) return 3
  if (owner || /^(?:\.add-polyfill|bundle\.json$)/.test(path.basename(file))) return 0
  return before ? 2 : 1
}

class Files {
  entries = new Map()

  constructor(root) {
    this.root = root
  }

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

  save({ file, text, value, original, plain }, firstLine, keepMembers = false) {
    if (plain) {
      if (value === text) return false
      this.entry(file).next = Buffer.from(value)
      return true
    }
    if (original === JSON.stringify(value)) return false
    const entry = this.entry(file)
    if (keepMembers && entry.before && JSON.stringify(parseJson(entry.before)) === JSON.stringify(value)) {
      entry.next = entry.before
      return true
    }
    text ??= entry.before?.toString('utf8')
    const indent = text?.match(/^[ \t]+(?=\S)/m)?.[0] || (text?.trim().includes('\n') ? '  ' : '')
    const eol = text?.includes('\r\n') ? '\r\n' : '\n'
    const last = text === undefined ? '\n' : text.match(/(?:\r?\n)+$/)?.[0] || ''
    // A file setup creates is laid out for reading and for small diffs. A list of names stays on one line.
    const body = text === undefined ? firstLine || JSON.stringify(value, null, Array.isArray(value) ? '' : '  ') : formatJson(value, text, indent, eol, keepMembers)
    this.entry(file).next = Buffer.from(text !== undefined && keepMembers ? body : (text?.startsWith('\uFEFF') ? '\uFEFF' : '') + body + last)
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

  changed({ next, before, renameFrom, nextMode, beforeMode }) {
    return renameFrom || (next ? nextMode !== beforeMode || !before?.equals(next) : Boolean(before))
  }

  commit() {
    if (lock && !lock.held()) throw Error('Another run took over this plugin while this one waited. Run the command again. Nothing was changed.')
    const changes = [...this.entries.values()].filter(entry => this.changed(entry)).sort((a, b) => writeOrder(a) - writeOrder(b))
    if (!changes.length) return
    const journal = path.join(this.root, JOURNAL)
    const done = path.join(this.root, DONE)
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
      if (Boolean(stat) !== Boolean(before) || (stat && (!fs.readFileSync(file).equals(before) ||
          (change.beforeMode !== undefined && (stat.mode & 0o7777) !== change.beforeMode)))) {
        throw Error(`${shown(file)} changed during setup. Run the command again.`)
      }
      if (stat) fs.accessSync(file, fs.constants.W_OK)
      change.mode = change.nextMode ?? stat?.mode
    }
    const from = file => path.relative(this.root, file).split(path.sep).join('/')
    try {
      const plan = changes.map(change => ({ change, temp: path.join(path.dirname(change.file), '.add-polyfill-' + randomUUID()) }))
      fs.writeFileSync(journal, JSON.stringify({ files: plan.map(({ change: { file, renameFrom, before, next }, temp }) =>
        ({ file: from(file), original: from(renameFrom ?? file), temp: from(temp), before: Boolean(before), next: next && digest(next) })) }), { flag: 'wx' })
      for (const { change: { file, before, next, mode, renameFrom }, temp } of plan) {
        makeDir(path.dirname(file))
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
      if (error.path === journal && error.code === 'EEXIST') throw Error('Another run is changing this plugin. Run the command again once it is done. Nothing was changed.')
      fs.rmSync(journal, { force: true })
      throw error
    }
    fs.renameSync(journal, done)
    for (const item of staged) if (item.saved) fs.unlinkSync(item.backup)
    fs.unlinkSync(done)
    // Leave no empty folder where this run removed the last file.
    for (const item of staged) if (!item.next) dropFolders(this.root, path.dirname(item.file))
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
    todo.push(`${why} In the marketplace.json that does, add this at the top level, beside "plugins":\n\n    "allowCrossMarketplaceDependenciesOn": ["${MARKETPLACE}"]\n\n` +
      'This command cannot read that file, so it prints this step on every run. Once the line is there, the step is done.')
  }
}

function claudeDependency(item) {
  return typeof item === 'string' ? item.endsWith('@' + MARKETPLACE) : item?.marketplace === MARKETPLACE
}

/**
 * Stop offering one full polyfill. Setup replaces an offer only when the
 * module is the one it wrote. `force` is a removal the author asked for: the
 * name always goes, and a module changed after setup stays on disk.
 */
async function removeOffer(ctx, name, force = false) {
  const { id, dir, files, manifest, state } = ctx
  if (id === 'claude-code') return removeClaudeOffer(ctx, name, force)
  if (id === 'codex') return removeCodexOffer(ctx, name)
  const modulePath = id === 'hermes' ? path.join(path.dirname(manifest.file), '_offer_polyfill.py')
    : id === 'copilot' ? path.join(manifest.value.extensions || 'extensions', 'offer-polyfill/extension.mjs') : HOSTS[id].source
  let module = pluginPath(dir, modulePath)
  if (id === 'opencode' && !files.entry(module).next?.toString().split('\n', 1)[0].includes('OpenCode plugin')) {
    const alternate = pluginPath(dir, 'offer-polyfill.opencode.mjs')
    if (files.entry(alternate).next) module = alternate
  }
  const bytes = files.entry(module).next
  if (!bytes && !force) return
  let ours = Boolean(bytes) && matchesHash(bytes, state.offerHash)
  if (bytes && !ours) {
    const source = await ctx.offerBytes()
    ours = Boolean(source && sameText(bytes, source))
  }
  if (!ours && !force) return
  const dropModule = () => {
    if (ours) removeFile(ctx, module, 'removed the unused offer module')
    else if (bytes) ctx.todo.push(`${shown(module)} was changed after setup, so it was left in place. Delete it when you no longer need it.`)
    delete state.offerHash
  }
  const detail = 'removed the install offer for ' + name
  if (id === 'hermes') {
    const where = path.relative(dir, manifest.file).split(path.sep).join('/')
    const polyfills = Object.values(HOSTS.hermes.names)
    const last = force && !yamlNames(manifest.value, 'requires_plugins').some(other => other !== name && polyfills.includes(other))
    const init = pluginPath(dir, path.join(path.dirname(manifest.file), '__init__.py'))
    const python = files.entry(init).next?.toString('utf8').replaceAll('\r\n', '\n')
    const generated = python === 'def register(ctx):\n    from ._offer_polyfill import offer_polyfills\n    offer_polyfills(ctx)\n'
    // The module goes only once nothing imports it.
    if (last && !generated && python !== undefined && /_offer_polyfill|\boffer_polyfills\s*\(/.test(python)) {
      ctx.todo.push(`In ${shown(init)}, remove the import of offer_polyfills and the offer_polyfills(ctx) call. Then run the same command again.`)
      return
    }
    const added = strings(state.addedLists, 'addedLists')
    let updated = yamlLists(manifest.value, { requires_plugins: [] }, { requires_plugins: [name] })
    if (updated !== undefined && last) {
      updated = yamlLists(updated, { provides_tools: [] }, { provides_tools: ['offer_polyfill'] }) ?? updated
      if (added.includes('provides_hooks')) {
        updated = yamlLists(updated, { provides_hooks: [] }, { provides_hooks: ['pre_llm_call', 'pre_tool_call'] }) ?? updated
      }
      // A list setup added, and now empty, goes with the offer.
      for (const key of added) updated = updated.replace(new RegExp('^' + key + ': \\[\\][ \\t]*(?:\\r?\\n|$)', 'm'), '')
      delete state.addedLists
    }
    if (updated === undefined) {
      ctx.todo.push(`Remove ${name} from requires_plugins in ${where}.`)
    } else if (updated !== manifest.value) {
      manifest.value = updated
      ctx.save(manifest, detail)
    }
    if (last) {
      if (generated) removeFile(ctx, init, 'removed the install offer')
      dropModule()
      if (where === 'runtime/plugin.yaml' && !Object.keys(state.bundles || {}).length && matchesHash(files.entry(manifest.file).next, state.offerBaseManifestHash, false)) {
        removeFile(ctx, manifest.file, 'removed the runtime manifest')
      }
      delete state.offerBaseManifestHash
      if (updated !== undefined && !added.includes('provides_hooks')) {
        ctx.todo.push(`If your plugin registers no pre_llm_call or pre_tool_call hook of its own, remove both names from provides_hooks in ${where}.`)
      }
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
        if (force && !pkg.pi.extensions.length) delete pkg.pi.extensions
      }
      if (id === 'opencode' && pkg.exports?.['./tui'] === entry) delete pkg.exports['./tui']
      // Setup spelled main out as an export. Without the terminal module it reads as before.
      if (id === 'opencode' && force && state.exportsAdded && isDeepStrictEqual(pkg.exports, { '.': state.exportsAdded })) {
        delete pkg.exports
        delete state.exportsAdded
      }
      // A publisher's TUI can still import the offer helper. dropOpenCodeOffer() looks.
      if (id === 'pi' || !pkg.exports?.['./tui']) {
        dropModule()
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
      if (force && !caps.hooks.length) {
        delete caps.hooks
        if (!Object.keys(caps).length) delete manifest.value.capabilities
      }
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
    const created = strings(state.created, 'created')
    for (const [doc, empty] of [[hooks, {}], [config, { mcpServers: {} }]]) {
      const name = path.relative(dir, doc.file).split(path.sep).join('/')
      if (created.includes(name) && isDeepStrictEqual(doc.value, empty)) removeFile(ctx, doc.file, 'removed the file setup created')
    }
    delete state.created
  }
  dropModule()
  if (!codexSharesList) removeFile(ctx, list.file, detail)
}

/** An offer that is gone leaves its module until the author's own terminal module no longer imports it. */
function dropOpenCodeOffer(ctx) {
  const { state, files, manifest, dir, todo } = ctx
  if (!state.offerHash || strings(manifest.value.agentPolyfill, 'agentPolyfill').length) return
  const modules = ['offer-polyfill.mjs', 'offer-polyfill.opencode.mjs'].map(name => pluginPath(dir, name))
  const module = modules.find(file => matchesHash(files.entry(file).next, state.offerHash))
  if (module) {
    const used = importsOf(ctx, module)
    if (used.length) {
      todo.push(`Your plugin still loads ${shown(module)}, which offers nothing now. ${used.map(importLines).join('\n')}\nThen run the same command again, which removes ${shown(module)}.`)
      ctx.keepRecord = true
      return
    }
    removeFile(ctx, module, 'removed the unused offer module')
    const pkg = manifest.value
    if (Array.isArray(pkg.files)) {
      pkg.files = pkg.files.filter(value => value.replace(/^\.\//, '') !== path.basename(module))
      ctx.save(manifest, 'no longer publishes the offer module')
    }
  }
  delete state.offerHash
}

async function removeClaudeOffer(ctx, name, force) {
  const { manifest, files, dir, state } = ctx
  const deps = array(manifest.value.optionalDependencies, 'optionalDependencies')
  const left = deps.filter(item => item !== name + '@' + MARKETPLACE && !(item?.name === name && claudeDependency(item)))
  if (left.length === deps.length) return
  const module = files.entry(pluginPath(dir, claudeOfferPath(state))).next
  if (!state.offerHash) {
    const source = module && await ctx.offerBytes()
    if (source && sameText(module, source)) state.offerHash = digest(lfBytes(module))
    else if (!force) return
    else if (module && !left.some(claudeDependency)) {
      ctx.todo.push(`${claudeOfferPath(state)} was changed after setup, so it and its entry in the hooks file were left in place. It offers nothing now. Delete both when you no longer need them.`)
    }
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
  } else if (force && market) {
    ctx.todo.push(`${shown(market.file)} still allows dependencies on ${MARKETPLACE}, because other plugins are listed there. Remove the name from allowCrossMarketplaceDependenciesOn if none of them needs it.`)
  }
  delete state.marketAdded
}

function claudeHookFiles(ctx) {
  const { dir, manifest, files, state } = ctx
  const offer = pluginPath(dir, claudeOfferPath(state))
  const combined = pluginPath(dir, 'hooks/register-polyfills.ts')
  const bundled = activeHooks(state).map(hook => withoutLinks(dir, bundlePath(hook.file, 'hook')))
  const declaration = manifest.value.hooks
  // Claude Code reads hooks/hooks.json and every file plugin.json names, and allows modules in one of them.
  const listed = Array.isArray(declaration)
  const named = [declaration, 'hooks/hooks.json'].flat().filter(item => typeof item === 'string')
    .find(item => files.json(pluginPath(dir, item), {}).value?.modules)
  const inline = declaration !== undefined && typeof declaration !== 'string' && !listed && !named
  const file = pluginPath(dir, named ?? (listed ? CLAUDE_HOOKS : inline ? 'hooks/hooks.json' : declaration || 'hooks/hooks.json'))
  const doc = inline ? undefined : files.json(file, {})
  const modules = strings(doc ? object(doc.value, file).modules : undefined, 'modules')
  const entries = modules.map(entry => pluginPath(dir, path.resolve(path.dirname(file), entry)))
  const known = [...bundled, ...(ctx.oldHooks || [])]
  const bytes = files.entry(offer).next
  if (files.entry(offer).owner || matchesHash(bytes, state.offerHash)) known.push(offer)
  if (state.combinedHash && matchesHash(files.entry(combined).next, state.combinedHash)) known.push(combined)
  return { offer, combined, bundled, file, inline, listed, doc, modules, own: entries.find(entry => !known.includes(entry)) }
}

/** The hook file setup gives Claude Code when the plugin's own cannot name the module. */
const CLAUDE_HOOKS = './hooks/claude-polyfills.json'

/** Name setup's hook file in plugin.json, beside the files a list already names. True if it was not named yet. */
function nameClaudeHooks(ctx, gone) {
  const { hooks } = ctx.manifest.value
  if (!Array.isArray(hooks)) ctx.manifest.value.hooks = CLAUDE_HOOKS
  else {
    const same = (item, file) => typeof item === 'string' && pluginPath(ctx.dir, item) === file
    const rest = hooks.filter(item => !gone || !same(item, gone))
    if (rest.some(item => same(item, pluginPath(ctx.dir, CLAUDE_HOOKS)))) return false
    ctx.manifest.value.hooks = [...rest, CLAUDE_HOOKS]
  }
  ctx.save(ctx.manifest, 'names the Claude Code hook file')
  return true
}

function activeHooks(state) {
  return Object.values(state.bundles || {}).map(record => record.hook).filter(Boolean)
}

function checkClaudeCopies(ctx) {
  const names = new Map()
  const copies = Object.entries(ctx.state.bundles || {}).filter(([, record]) => record.hook)
  for (const [form, { hook }] of copies) {
    identifier(hook.export)
    if (Object.hasOwn(hook, 'hooks') !== Object.hasOwn(hook, 'plugins')) throw Error('claudeHook needs both hooks and plugins when either is present.')
    if (Object.hasOwn(hook, 'hooks')) {
      identifier(hook.hooks)
      identifier(hook.plugins)
    }
    if (typeof hook.as !== 'string' || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(hook.as)) {
      throw Error(`The ${form} hook name in "as" must start with a letter, _ or $, followed by letters, digits, _ or $. Nothing was changed.`)
    }
    if (names.has(hook.as)) throw Error(`The ${names.get(hook.as)} copy already uses the hook name ${hook.as}. Give ${form} a different name in "as". Nothing was changed.`)
    names.set(hook.as, form)
  }
  if (copies.length > 1) {
    const legacy = copies.filter(([, record]) => !record.hook.hooks)
    if (legacy.length) {
      const outdated = legacy.map(([form, record]) => {
        const receipt = readReceipt(ctx, record.folder, ctx.id, form)
        return `the ${form} copy (version ${receipt.doc.value.version ?? 'unknown'})`
      })
      throw Error(`Claude Code allows one engine.* registration per plugin. Refresh ${outdated.join(' and ')} from a source that has the newer copy before combining families. Nothing was changed.`)
    }
  }
}

/** Count the files and directories the Claude settings search will see after the whole plan is written. */
function claudeEntries(files, cap) {
  const added = new Set()
  const removed = new Set()
  const prune = new Set()
  const keep = new Set()
  const prefix = files.root.endsWith(path.sep) ? files.root : files.root + path.sep
  for (const { file, before, next } of files.entries.values()) {
    if (!file.startsWith(prefix) || Boolean(before) === Boolean(next)) continue
    if (next) added.add(file)
    else removed.add(file)
    for (let dir = path.dirname(file); dir !== files.root; dir = path.dirname(dir)) {
      if (next) {
        keep.add(dir)
        if (!fs.existsSync(dir)) added.add(dir)
      } else prune.add(dir)
    }
  }
  // commit() prunes empty parents of deleted files, even when several files leave together.
  for (const dir of [...prune].sort((a, b) => b.length - a.length)) {
    if (!keep.has(dir) && fs.readdirSync(dir).every(name => removed.has(path.join(dir, name)))) removed.add(dir)
  }
  let count = added.size
  const stack = [files.root]
  while (stack.length && count < cap) {
    const dir = stack.pop()
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, item.name)
      if (removed.has(file)) continue
      if (++count >= cap) return count
      if (item.isDirectory()) stack.push(file)
    }
  }
  return count
}

function claudeObserver(hooks) {
  const observers = hooks.filter(hook => hook.plugins)
  const calls = observers.map(hook => `      ${hook.plugins}(e.plugins${observers.length > 1 ? ', inventory' : ''})`)
  if (observers.length > 1) calls.unshift('      const inventory = {}')
  if (!calls.length) return ''
  return `  on('engine.*', {}, (_, e, next) => {
    if (next.is('engine.create', e)) {
${calls.join('\n')}
    }
    return next(e)
  }).catch((_, e, next) => next(e))`
}

/** Claude Code takes modules from a hooks file only, so hooks written in plugin.json move into one. */
function moveInlineHooks(ctx) {
  const inline = ctx.manifest.value.hooks
  const name = CLAUDE_HOOKS
  const target = ctx.files.json(pluginPath(ctx.dir, name), {})
  if (!inline || inline.modules || target.text !== undefined) return false
  const wrapped = Boolean(inline.hooks) && !Array.isArray(inline.hooks)
  target.value = wrapped ? inline : { hooks: inline }
  ctx.state.inlineHooks = wrapped ? 'wrapped' : 'plain'
  ctx.manifest.value.hooks = name
  ctx.save(target, 'holds your hooks, moved from plugin.json')
  ctx.save(ctx.manifest, 'names the Claude Code hook file')
  return true
}

function restoreInlineHooks(ctx, doc) {
  const plain = ctx.state.inlineHooks === 'plain'
  delete ctx.state.inlineHooks
  // A file with more than the moved hooks is the author's to keep.
  if (plain && Object.keys(doc.value).some(key => key !== 'hooks')) return
  ctx.manifest.value.hooks = plain ? doc.value.hooks ?? {} : doc.value
  ctx.save(ctx.manifest, 'holds its hooks again')
  removeFile(ctx, doc.file, 'moved its hooks back to plugin.json')
}

async function configureClaudeHooks(ctx) {
  const { files, state, todo } = ctx
  if (files.entry(pluginPath(ctx.dir, HOSTS.codex.manifest)).next) {
    const current = claudeHookFiles(ctx)
    const shared = pluginPath(ctx.dir, 'hooks/hooks.json')
    const { hooks: declared } = ctx.manifest.value
    // Another file or hooks written in plugin.json stay as the author has them.
    const ours = declared === undefined || Array.isArray(declared) || (typeof declared === 'string' && pluginPath(ctx.dir, declared) === shared)
    if (ours && current.file === shared) {
      const name = CLAUDE_HOOKS
      const privateDoc = files.json(pluginPath(ctx.dir, name), {})
      let gone
      if (privateDoc.text !== undefined) throw Error(`${name} is in use. Set hooks in the Claude Code manifest to a separate hook file.`)
      if (current.modules.length) {
        privateDoc.value.modules = current.modules
        delete current.doc.value.modules
        ctx.save(privateDoc, 'names the Claude Code modules', `{ "modules": ${JSON.stringify(current.modules)} }`)
        // Claude Code refuses a hooks file with neither hooks nor modules.
        if (Object.keys(current.doc.value).length) ctx.save(current.doc, 'moved the Claude Code modules')
        else {
          removeFile(ctx, shared, 'moved its modules to ' + name.slice(2))
          gone = shared
        }
      }
      nameClaudeHooks(ctx, gone)
    }
  }
  let { offer, combined, bundled, file, inline, listed, doc, modules, own } = claudeHookFiles(ctx)
  const hooks = []
  if (array(ctx.manifest.value.optionalDependencies, 'optionalDependencies').some(claudeDependency) &&
      (ctx.names.length || state.offerHash || files.entry(offer).next?.toString('utf8').startsWith('// offer-polyfill.ts:'))) {
    if (bundled.length && !ctx.names.length) {
      await copyClaudeOffer(ctx)
    }
    hooks.push({ entry: offer, imported: 'offerPolyfills', call: 'offerPolyfills' })
  }
  const text = own ? files.entry(own).next?.toString('utf8') || '' : ''
  for (const [i, hook] of activeHooks(state).entries()) {
    const entry = bundled[i]
    if (hook.hooks && (!own || bundled.length > 1 || text.includes(hook.hooks + ' as ' + hook.as + 'Hooks'))) {
      const call = hook.as + 'Hooks'
      const plugins = hook.as + 'Plugins'
      hooks.push({ entry, imported: `${hook.hooks} as ${call}, ${hook.plugins} as ${plugins}`, call, plugins })
    } else {
      hooks.push({ entry, imported: hook.export + ' as ' + hook.as, call: hook.as, options: !hook.hooks })
    }
  }
  if (inline && hooks.length && moveInlineHooks(ctx)) ({ file, inline, doc, modules } = claudeHookFiles(ctx))
  const call = hook => `${hook.call}(on${hook.options ? ', options' : ''})`
  const importLine = (from, hook) => {
    const spec = relative(path.dirname(from), hook.entry).replace(/\.ts$/, '')
    return `import { ${hook.imported} } from '${spec.replaceAll("'", "\\'")}'`
  }
  const observer = claudeObserver(hooks)
  if (own) {
    const absent = hooks.filter(hook => !text.includes(importLine(own, hook)) || !text.includes(hook.call + '(on'))
    if (observer && (absent.length || hooks.some(hook => hook.plugins && !text.includes(hook.plugins + '(e.plugins)') && !text.includes(hook.plugins + '(e.plugins, inventory)')))) {
      ctx.hookStep = true
      todo.push(`In your hooks module (${shown(own)}), use these imports for the polyfills:\n\n` +
        hooks.map(hook => '    ' + importLine(own, hook)).join('\n') +
        '\n\nUse these polyfill registrations inside its register function:\n\n' +
        hooks.map(hook => '  ' + call(hook)).join('\n') + '\n' + observer)
    } else if (absent.length) {
      const where = '   // inside its register function' + (absent.some(hook => hook.options) ? ', which takes (on, options)' : '')
      if (absent.some(hook => bundled.includes(hook.entry))) ctx.hookStep = true
      todo.push(`Your plugin already has a hooks module (${shown(own)}). Add these ${absent.length === 1 ? 'two ' : ''}lines to it:\n\n` +
        absent.map(hook => '    ' + importLine(own, hook)).join('\n') + '\n' + absent.map(hook => '    ' + call(hook) + where).join('\n'))
    }
    // The offer module goes once the author's module no longer loads it.
    if (state.offerHash && !hooks.some(hook => hook.entry === offer)) {
      const spec = relative(path.dirname(own), offer).replace(/\.ts$/, '')
      const bytes = files.entry(offer).next
      if (bytes && (text.includes(spec) || /\bofferPolyfills\s*\(/.test(text))) {
        todo.push(`In ${shown(own)}, remove the import of ${spec} and the offerPolyfills(on) call. Then run the same command again, which removes ${shown(offer)}.`)
        ctx.keepRecord = true
      } else {
        if (bytes && matchesHash(bytes, state.offerHash)) removeFile(ctx, offer, 'removed the unused hooks module')
        delete state.offerHash
      }
    }
  } else if (hooks.length) {
    let entry = hooks[0].entry
    if (hooks.length > 1) {
      const imports = hooks.map(hook => importLine(combined, hook)).join('\n')
      const calls = hooks.map(hook => '  ' + call(hook))
      if (observer) calls.push(observer)
      const params = hooks.some(hook => hook.options) ? '(on, options)' : '(on)'
      const bytes = Buffer.from(`import type { Register } from 'claude-code'\n${imports}\n\nexport const register: Register = ${params} => {\n${calls.join('\n')}\n}\n`)
      const before = files.entry(combined).next
      if (before && !matchesHash(before, state.combinedHash)) throw Error(`${shown(combined)} is in use. Nothing was changed.`)
      if (files.copy(combined, bytes, 'Claude Code')) {
        ctx.done.set(combined, 'registers ' + (bundled.length > 1 ? 'the bundled copies' : 'the bundle') + (bundled.length < hooks.length ? ' and the install offer' : ''))
      }
      state.combinedHash = digest(bytes)
      entry = combined
    }
    const list = [relative(path.dirname(file), entry)]
    if (inline) {
      ctx.hookStep = true
      todo.push(`Your plugin.json holds its hooks inline. Move them to hooks/hooks.json and add: "modules": ${JSON.stringify(list)}`)
    } else if (!isDeepStrictEqual(modules, list)) {
      if (listed && file === pluginPath(ctx.dir, CLAUDE_HOOKS) && nameClaudeHooks(ctx) && doc.text !== undefined) {
        throw Error(`${CLAUDE_HOOKS} is in use, and plugin.json does not name it. Rename that file. Nothing was changed.`)
      }
      doc.value.modules = list
      // A hooks file that holds only the module keeps the one-line form it was created in.
      const line = `{ "modules": ${JSON.stringify(list)} }`
      if (Object.keys(doc.value).length === 1 && /^\{ "modules": \[[^\n]*\] \}\s*$/.test(doc.text ?? '')) {
        files.entry(file).next = Buffer.from(line + '\n')
        ctx.done.set(file, 'names the module')
      } else ctx.save(doc, 'names the module', line)
    }
  }
  if (!own) {
    if (!inline && !hooks.length && modules.length) {
      delete doc.value.modules
      ctx.save(doc, 'removed the previous hooks module')
      // A hooks file that held only the module has no further use.
      const declared = ctx.manifest.value.hooks
      const ours = file === pluginPath(ctx.dir, CLAUDE_HOOKS)
      if (state.inlineHooks && declared === CLAUDE_HOOKS) restoreInlineHooks(ctx, doc)
      else if (!Object.keys(doc.value).length && (declared === undefined || declared === CLAUDE_HOOKS || (listed && ours))) {
        removeFile(ctx, file, 'removed the empty hooks file')
        if (listed) {
          ctx.manifest.value.hooks = declared.filter(item => typeof item !== 'string' || pluginPath(ctx.dir, item) !== file)
          ctx.save(ctx.manifest, 'no longer names the Claude Code hook file')
        } else if (declared !== undefined) {
          delete ctx.manifest.value.hooks
          ctx.save(ctx.manifest, 'reads the shared hooks file again')
        }
      }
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

// Keep each copy's original edits for updates and independent removal. Only
// the final Codex registration is shared. No credentials go into the record.
function codexPair(ctx, hash) {
  const owner = ctx.manifest.value.name
  const taskKey = owner + '-tasks', fileKey = owner + '-files'
  const edit = (form, key) => ctx.state.bundles?.[form]?.edits?.find(e =>
    e.path?.length === 2 && e.path[0] === 'mcpServers' && e.path[1] === key)?.value
  const tasks = edit('tasks', taskKey), files = edit('files', fileKey)
  if (!tasks || !files) return
  const combined = { ...tasks, env: { AGENTPOLYFILL_PAIR: 'tasks-files', AGENTPOLYFILL_FILES_SHA256: hash },
    env_vars: [...new Set([...tasks.env_vars, ...files.env_vars])], tools: { ...tasks.tools, ...files.tools } }
  return { taskKey, fileKey, tasks, files, combined }
}

function matchesPair(ctx) {
  const pair = codexPair(ctx, ctx.state.unified)
  const { servers } = codexConfig(ctx)
  return !!pair && !Object.hasOwn(servers, pair.fileKey) && isDeepStrictEqual(servers[pair.taskKey], pair.combined)
}

function splitCodexPair(ctx) {
  if (!matchesPair(ctx)) throw Error('The shared Tasks and Files launcher was edited. Restore it before updating. Nothing was changed.')
  const { doc, servers } = codexConfig(ctx)
  const pair = codexPair(ctx, ctx.state.unified)
  servers[pair.taskKey] = pair.tasks
  servers[pair.fileKey] = pair.files
  delete ctx.state.unified
  ctx.save(doc, 'restored separate Tasks and Files launchers')
}

function unifyCodexPair(ctx) {
  const upstream = probeEntries(ctx)
  const server = upstream[0]?.[1]
  if (upstream.length !== 1 || typeof server?.command !== 'string' || (server.type && server.type !== 'stdio') ||
      server.enabled === false || Object.keys(server).some(key =>
        !['command', 'args', 'cwd', 'type', 'enabled', 'enabled_tools', 'disabled_tools'].includes(key))) {
    return 'Sharing requires one local stdio server without custom environment or authentication settings.'
  }
  const bytes = form => ctx.files.entry(withoutLinks(ctx.dir, 'lib/' + form + '/helper.js')).next
  const files = bytes('files')
  if (!files?.includes('pairedFiles') || !bytes('tasks')?.includes('AGENTPOLYFILL_FILES_SHA256')) {
    return 'Both bundled helpers must support a shared launcher.'
  }
  const hash = digest(files)
  const pair = codexPair(ctx, hash)
  const { servers, doc } = codexConfig(ctx)
  if (!pair) return 'Both original helper registrations are required.'
  for (const [key, form] of [[pair.taskKey, 'tasks'], [pair.fileKey, 'files']]) {
    const launcher = servers[key]
    const vars = form === 'tasks'
      ? ['OFF', 'SERVERS', 'SKIP', 'CODEX_BIN', 'CODEX_REMOTE', 'CONNECT_TIMEOUT_MS', 'MIN_POLL_MS', 'WAKE_GAP_S', 'WAKES_PER_HOUR']
      : ['OFF', 'SERVERS', 'SKIP', 'CONNECT_TIMEOUT_MS', 'MAX_MB', 'ORIGINS']
    const allowed = new Set(['CODEX_HOME', ...vars.map(v => 'MCP_' + form.toUpperCase() + '_' + v)])
    if (!isDeepStrictEqual(launcher, pair[form]) || launcher.command !== 'node' || launcher.cwd !== '.' ||
        !isDeepStrictEqual(launcher.args, ['./lib/' + form + '/helper.js', '--bundled']) ||
        !launcher.env_vars.every(v => allowed.has(v)) ||
        Object.keys(launcher).some(k => !['command', 'cwd', 'args', 'env_vars', 'tools', 'startup_timeout_sec'].includes(k))) {
      return 'A customized helper needs its own launcher.'
    }
  }
  servers[pair.taskKey] = pair.combined
  delete servers[pair.fileKey]
  ctx.state.unified = hash
  ctx.save(doc, 'shared the Tasks and Files launcher')
}

// Keep the original command and arguments in the declaration itself. No
// publisher command, environment or credential is copied into the receipt.
function skillsPublisher({ dir, state }, name, server) {
  const names = state.bundles?.skills?.stdio
  if (!Array.isArray(names) || !names.includes(name) || server?.command !== 'node' ||
      typeof server.cwd !== 'string' || !Array.isArray(server.args) ||
      typeof server.args[0] !== 'string' || typeof server.args[1] !== 'string' ||
      path.resolve(dir, server.cwd, server.args[0]) !== path.join(dir, 'lib/skills/stdio.mjs')) return server
  return { ...server, command: server.args[1], args: server.args.slice(2) }
}

function skillsStdio(dir, server) {
  const script = relative(pluginPath(dir, server.cwd), withoutLinks(dir, 'lib/skills/stdio.mjs'))
  return { ...server, command: 'node', args: [script, server.command, ...server.args] }
}

// Unwind before editing offers, updating the bundle or restoring a shared
// manifest. Only a complete answer from the server, or code that shows its
// whole setup, can opt it in.
function planSkillsStdio(ctx, profile, bundle) {
  const previous = ctx.state.bundles?.skills
  if (!previous && !profile?.noTools.size) return
  const { doc, servers } = codexConfig(ctx)
  const selected = new Set()
  let changed = false
  for (const [name, entry] of Object.entries(servers)) {
    const original = skillsPublisher(ctx, name, entry)
    const wrapped = original !== entry
    if (wrapped) {
      servers[name] = original
      changed = true
    }
    const read = profile && !profile.config
    // A server's answer decides. Code alone can add the launcher, and takes it away only when it shows tools.
    const relay = read && profile.asked && profile.settled.has(name) ? profile.noTools.has(name) :
      read && profile.noTools.has(name) || wrapped && !(read && profile.withTools.has(name))
    if (relay &&
        typeof original.cwd === 'string' && original.cwd && typeof original.command === 'string' &&
        Array.isArray(original.args) && !codexWrapper(ctx.dir, original) &&
        (bundle ? bundle.folder === 'lib/skills' && bundle.files.some(f => f.to === 'stdio.mjs') : wrapped)) {
      selected.add(name)
    }
    const input = !profile?.config && profile?.inputs.get(name)
    if (input && (wrapped || selected.has(name))) {
      input.hash = digest(JSON.stringify([name, selected.has(name) ? skillsStdio(ctx.dir, original) : original]))
    }
  }
  if (previous) delete previous.stdio
  if (changed) ctx.save(doc, 'restored original Skills server commands')
  return selected
}

function applySkillsStdio(ctx, selected, lines) {
  const { doc, servers } = codexConfig(ctx)
  const applied = []
  for (const name of selected) {
    const server = servers[name]
    if (!server || codexWrapper(ctx.dir, server)) continue
    servers[name] = skillsStdio(ctx.dir, server)
    applied.push(name)
    lines.push('Codex: ' + name + ' uses the Skills launcher for servers without tools.')
  }
  if (applied.length) ctx.state.bundles.skills.stdio = applied
  ctx.save(doc, 'enabled Skills startup compatibility')
}

function codexConfig({ dir, files, manifest, state }) {
  const declaration = manifest.value.mcpServers
  if (declaration !== undefined && typeof declaration !== 'string') {
    const inline = object(declaration, 'mcpServers')
    return { doc: manifest, servers: object(inline.mcpServers ?? inline, 'mcpServers') }
  }
  const doc = files.json(pluginPath(dir, declaration ?? '.mcp.json'), declaration === undefined ? {} : undefined)
  doc.value = wrappedServers(object(doc.value, doc.file), setupServers({ dir, files, state }))
  return { doc, servers: object(doc.value.mcpServers, 'mcpServers') }
}

/** Codex also reads a file that lists its servers at the top, but ignores those beside an mcpServers object. */
function wrappedServers(config, added = []) {
  const isServer = ([, value]) => value !== null && typeof value === 'object' && !Array.isArray(value)
  const entries = Object.entries(config)
  if (config.mcpServers !== undefined) {
    // Setup up to 0.2.4 put its own servers in a new mcpServers object and left the author's beside it.
    const beside = strayServers(config)
    if (!beside.length || beside.some(([key]) => Object.hasOwn(config.mcpServers, key)) ||
        !Object.keys(config.mcpServers).every(key => added.includes(key))) return config
    const names = beside.map(([key]) => key)
    return { ...Object.fromEntries(entries.filter(([key]) => !names.includes(key))),
      mcpServers: { ...Object.fromEntries(beside), ...config.mcpServers } }
  }
  return { ...Object.fromEntries(entries.filter(entry => !isServer(entry))), mcpServers: Object.fromEntries(entries.filter(isServer)) }
}

/** The servers listed beside an mcpServers object, where Codex does not look. */
function strayServers(config) {
  const inside = config?.mcpServers
  if (!inside || typeof inside !== 'object' || Array.isArray(inside)) return []
  return Object.entries(config).filter(([key, value]) => key !== 'mcpServers' && value && typeof value === 'object' &&
    (typeof value.command === 'string' || typeof value.url === 'string'))
}

/** The server names this command wrote for Codex and for Copilot, which can read the same list. */
function setupServers({ dir, files, state }) {
  return [...Object.values(state?.bundles || {}).flatMap(record => record.serverKeys || []), ...copilotServerKeys({ dir, files })]
}

function copilotServerKeys({ dir, files }) {
  const { bundles } = files.json(withoutLinks(dir, '.add-polyfill-copilot.json'), {}).value
  return Object.values(bundles || {}).flatMap(record => record.edits || [])
    .filter(edit => edit.value?.command && Array.isArray(edit.path)).map(edit => edit.path.at(-1))
}

/** Put back in one run what older versions of this command split. */
function repairCodexServers(ctx) {
  const declared = ctx.manifest.value.mcpServers
  if (declared !== undefined && typeof declared !== 'string') return
  const file = pluginPath(ctx.dir, declared ?? '.mcp.json')
  if (!ctx.files.entry(file).next || claudeReads(ctx, file)) return
  const forked = ctx.state.forkedFrom && declared === './.codex-plugin/mcp-servers.json'
  if (strayServers(ctx.files.json(file).value).length) {
    const { doc } = codexConfig(ctx)
    if (!strayServers(doc.value).length) {
      // The object holds the author's servers now, so it stays when setup's leave.
      const name = path.relative(ctx.dir, file).split(path.sep).join('/')
      const left = (ctx.state.containers || []).filter(item => item.file !== name || !isDeepStrictEqual(item.path, ['mcpServers']))
      if (left.length) ctx.state.containers = left
      else delete ctx.state.containers
      if (!forked) ctx.state.bareServers = name
      ctx.save(doc, 'moved your servers into mcpServers, where Codex reads them')
    }
  }
  if (!forked) return
  const own = ctx.files.json(file)
  const recorded = Object.values(ctx.state.bundles || {}).flatMap(record => record.serverKeys || [])
  const fixed = ownServers(ctx, own.value, recorded)
  if (fixed === own.value) return
  own.value = fixed
  ctx.save(own, 'starts your servers from the plugin folder, because Codex fills in no path variables')
}

/** The file of Codex's own that this run or an earlier one gave an mcpServers object. Its servers were at the top before. */
function recordBareServers(ctx) {
  const declared = ctx.manifest.value.mcpServers
  if (declared !== undefined && typeof declared !== 'string') return
  const file = pluginPath(ctx.dir, declared ?? '.mcp.json')
  const { before, next } = ctx.files.entry(file)
  if (!before || !next || before === next || parseJson(before.toString('utf8')).mcpServers || !ctx.files.json(file).value.mcpServers) return
  ctx.state.bareServers = path.relative(ctx.dir, file).split(path.sep).join('/')
}

/** With no copy or offer left, the servers go back to the top of the file. */
function restoreBareServers(ctx) {
  const name = ctx.state.bareServers
  const declared = ctx.manifest.value.mcpServers ?? '.mcp.json'
  if (!name || typeof declared !== 'string') return
  const file = destination(ctx, name)
  if (pluginPath(ctx.dir, declared) !== file || !ctx.files.entry(file).next) return
  const doc = ctx.files.json(file)
  const { mcpServers: servers, ...rest } = doc.value
  if (!servers || typeof servers !== 'object' || Array.isArray(servers) || Object.keys(servers).some(key => Object.hasOwn(rest, key))) return
  doc.value = { ...rest, ...servers }
  ctx.save(doc, 'lists your servers at the top again')
}

/** Antigravity names its plugin.json the same way and lists its servers in mcp_config.json. */
function copilotPlugin(ctx) {
  const has = name => Boolean(ctx.files.entry(pluginPath(ctx.dir, name)).next)
  if (!has(HOSTS.copilot.manifest)) return false
  if (has('.add-polyfill-copilot.json') || ctx.hosts?.includes('copilot')) return true
  return !has('mcp_config.json') && !has('.add-polyfill-antigravity.json') && !ctx.hosts?.includes('antigravity')
}

/** Whether Claude Code or Copilot also starts the servers in a file Codex reads. */
function sharedCodexFile(ctx, file) {
  const at = name => pluginPath(ctx.dir, name)
  const claudeFile = at(HOSTS['claude-code'].manifest)
  if (ctx.files.entry(claudeFile).next && (file === at('.mcp.json') ||
      [ctx.files.json(claudeFile).value.mcpServers].flat().some(name => typeof name === 'string' && at(name) === file))) return true
  if (!copilotPlugin(ctx)) return false
  const conventional = ['.mcp.json', '.github/mcp.json'].find(name => ctx.files.entry(at(name)).next)
  const declared = ctx.files.json(at(HOSTS.copilot.manifest)).value.mcpServers
  return file === at(conventional ?? (typeof declared === 'string' ? declared : '.mcp.json'))
}

function codexServerFile(ctx, { doc, servers } = codexConfig(ctx)) {
  const claudeFile = pluginPath(ctx.dir, HOSTS['claude-code'].manifest)
  const claude = Boolean(ctx.files.entry(claudeFile).next)
  const dual = claude || copilotPlugin(ctx)
  const shared = pluginPath(ctx.dir, '.mcp.json')
  const claudeSources = claude ? [ctx.files.json(claudeFile).value.mcpServers].flat() : []
  const usedElsewhere = doc !== ctx.manifest && sharedCodexFile(ctx, doc.file)
  if (doc === ctx.manifest || usedElsewhere) {
    const inline = doc === ctx.manifest && doc.value.mcpServers
    const destination = dual || ctx.files.entry(shared).next ? './.codex-plugin/mcp-servers.json' : './.mcp.json'
    if (claudeSources.some(s => typeof s === 'string' && pluginPath(ctx.dir, s) === pluginPath(ctx.dir, destination))) {
      throw Error('Use a separate mcpServers file for Codex and Claude Code before bundling.')
    }
    const external = ctx.files.json(pluginPath(ctx.dir, destination), {})
    if (external.text !== undefined) throw Error(`${destination} is in use. Set mcpServers to a separate file before bundling.`)
    external.value = inline ? (inline.mcpServers ? inline : { mcpServers: servers }) : ownServers(ctx, doc.value)
    if (inline) ctx.state.inline = inline.mcpServers ? 'wrapped' : 'plain'
    else external.text = doc.text
    if (usedElsewhere && ctx.state.wrapper) {
      doc.value = structuredClone(doc.value)
      for (const server of Object.values(doc.value.mcpServers)) {
        if (path.basename(codexWrapper(ctx.dir, server) || '') === ctx.state.module) unwrapCodexServer(server, ctx.state)
      }
      ctx.save(doc, 'restored the shared server command')
    }
    const declared = ctx.manifest.value.mcpServers
    ctx.manifest.value.mcpServers = destination
    ctx.save(ctx.manifest, 'reads Codex servers from ' + destination)
    if (usedElsewhere) {
      moveCodexEntries(ctx, doc.file, external.file)
      ctx.state.forkedFrom = path.relative(ctx.dir, doc.file).split(path.sep).join('/')
      ctx.state.forkedDeclared = typeof declared === 'string' ? declared : null
    }
    doc = external
  }
  return { doc, servers: doc === ctx.manifest ? servers : object(doc.value.mcpServers, 'mcpServers') }
}

/** Entries of copies that are already set up move to Codex's own list, and their records follow. */
function moveCodexEntries(ctx, from, to) {
  const name = file => path.relative(ctx.dir, file).split(path.sep).join('/')
  const shared = ctx.files.json(from)
  for (const edit of Object.values(ctx.state.bundles || {}).flatMap(record => record.edits || [])) {
    if (edit.file !== name(from) || edit.path?.[0] !== 'mcpServers' || edit.path.length !== 2) continue
    edit.file = name(to)
    if (shared.value.mcpServers) delete shared.value.mcpServers[edit.path[1]]
  }
  ctx.save(shared, 'moved the Codex entries to ' + name(to))
}

/** A server list without the servers setup wrote for Copilot. Codex has copies of its own, `kept`, which can have the same names. */
function ownServers(ctx, config, kept = []) {
  const theirs = copilotServerKeys(ctx).filter(key => !kept.includes(key))
  const entries = Object.entries(config.mcpServers || {})
  const own = entries.filter(([key]) => !theirs.includes(key)).map(([key, server]) => [key, codexPaths(server)])
  if (own.length === entries.length && own.every(([, server], i) => server === entries[i][1])) return config
  return { ...config, mcpServers: Object.fromEntries(own) }
}

/** Codex fills in no path variables. It finds a server's files from the plugin's folder when cwd names it. */
function codexPaths(server) {
  const root = /\$\{(?:CLAUDE_|COPILOT_)?PLUGIN_ROOT\}/g
  if (typeof server?.command !== 'string' || !root.test(JSON.stringify(server))) return server
  const { cwd = '.', ...rest } = server
  if (typeof cwd !== 'string' || !['.', './'].includes(cwd.replace(root, '.'))) return server
  return { ...JSON.parse(JSON.stringify(rest).replace(root, '.')), cwd: '.' }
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
  if (doc !== manifest && sharedCodexFile(ctx, doc.file)) {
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
    const [name, server] = local.find(([, server]) => server.cwd !== undefined) ?? local[0]
    const args = strings(server.args, 'args')
    const env = strings(server.env_vars === undefined ? [] : server.env_vars, 'env_vars')
    const wrapper = [relative(cwd(server), moduleFile), '--', server.command, ...args]
    if (server.cwd === undefined) {
      // Codex starts a server with no cwd in the session's folder, where the
      // wrapper's relative path does not resolve. A cwd would move the server too.
      const entry = { ...server, command: 'node', args: wrapper, cwd: '.', env_vars: extend([...env], ['CODEX_HOME', 'CODEX_CLI_PATH']) }
      todo.push(`The ${name} server has no cwd, so Codex starts it in the session's folder. The wrapper is found only from the plugin's folder, and a cwd there starts your server there too. If your server does not need the session's folder, replace its entry in ${shown(doc.file)} with:\n\n` +
        JSON.stringify({ [name]: entry }, null, 2).replace(/^/gm, '    '))
      ctx.pending = 'Codex shows the offer once the step below is done.'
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

/** Codex reads its own server file once setup has split it from the one Claude Code reads. */
function codexDrift(ctx, todo) {
  const fork = './.codex-plugin/mcp-servers.json'
  const from = ctx.state.forkedFrom ?? (ctx.files.entry(pluginPath(ctx.dir, HOSTS['claude-code'].manifest)).next ? '.mcp.json' : undefined)
  if (ctx.manifest.value.mcpServers !== fork || !from) return
  const servers = name => {
    const value = ctx.files.json(pluginPath(ctx.dir, name), null).value
    return value && ownServers(ctx, wrappedServers(value, setupServers(ctx))).mcpServers
  }
  const shared = servers(from)
  const own = servers(fork)
  if (!shared || typeof shared !== 'object' || !own || typeof own !== 'object') return
  const added = Object.values(ctx.state.bundles || {}).flatMap(record => record.serverKeys || [])
  const plain = server => {
    if (!codexWrapper(ctx.dir, server)) return server
    const copy = structuredClone(server)
    unwrapCodexServer(copy, ctx.state)
    return copy
  }
  // A cwd that only Codex's list has is the change setup asks for. The other host's list does not need it.
  const matches = (theirs, ours) => {
    if (isDeepStrictEqual(theirs, ours)) return true
    if (!theirs || !ours || typeof theirs !== 'object' || typeof ours !== 'object' || Object.hasOwn(theirs, 'cwd')) return false
    const { cwd, ...rest } = ours
    return isDeepStrictEqual(theirs, rest)
  }
  const differs = [...new Set([...Object.keys(shared), ...Object.keys(own)])]
    .filter(key => !added.includes(key) && !matches(plain(shared[key]), plain(own[key])))
  if (differs.length) {
    todo.push(`Codex reads its servers from ${fork.slice(2)}, which no longer matches ${from} for ${differs.join(', ')}. Copy your change across so both hosts start the same servers.`)
  }
}

/** The copies serve a local server only when Codex starts it inside the plugin. The steps that change that, and whether they cover every server. */
function codexUnserved(ctx) {
  if (!Object.values(ctx.state.bundles || {}).some(record => record.serverKeys?.length && servesPlugin(ctx, record))) return { steps: [], all: false }
  const { doc, servers } = codexConfig(ctx)
  const steps = []
  const beside = strayServers(doc.value).map(([key]) => key)
  if (beside.length) steps.push(`${beside.join(', ')}: listed beside the mcpServers object in ${shown(doc.file)}, where Codex does not look. Move ${beside.length === 1 ? 'it' : 'them'} inside that object.`)
  const bare = codexOfferServers(ctx.state, servers).filter(([, server]) => typeof server.cwd !== 'string').map(([key]) => key)
  if (bare.length) {
    const one = bare.length === 1
    steps.push(`${bare.join(', ')}: no "cwd" in ${shown(doc.file)}, so Codex starts ${one ? 'it' : 'them'} in the session's folder and the copy does not serve ${one ? 'it' : 'them'}. ` +
      `If ${one ? 'the server' : 'each server'} can start in the plugin's folder, add "cwd": "." to ${one ? 'its entry' : 'their entries'}.`)
  }
  return { steps, all: steps.length > 0 && probeEntries(ctx).every(([name]) => bare.includes(name)) }
}

/** With nothing of setup's left in it, Codex's own server file gives way to the shared one again. */
function codexUnfork(ctx, lines) {
  const fork = './.codex-plugin/mcp-servers.json'
  if (ctx.state.inline) return codexInline(ctx, lines)
  const { forkedFrom: from, forkedDeclared: declared } = ctx.state
  if (!from || declared === undefined || ctx.manifest.value.mcpServers !== fork) return
  const own = ctx.files.json(pluginPath(ctx.dir, fork), {})
  const shared = ctx.files.json(pluginPath(ctx.dir, from), {})
  if (own.text === undefined || shared.text === undefined) return
  if (!isDeepStrictEqual(own.value, ownServers(ctx, wrappedServers(shared.value, setupServers(ctx))))) {
    const back = declared === null ? `remove "mcpServers" from ${HOSTS.codex.manifest}` : `set "mcpServers" in ${HOSTS.codex.manifest} to ${JSON.stringify(declared)}`
    lines.push(`  ${fork.slice(2)} stays, because you changed it since setup made it from ${from}, and Codex still reads its servers from it. To go back to one list, copy what you want to keep into ${from}, ${back}, and delete the file.`)
    return
  }
  if (declared === null) delete ctx.manifest.value.mcpServers
  else ctx.manifest.value.mcpServers = declared
  ctx.save(ctx.manifest, `reads its servers from ${from} again`)
  removeFile(ctx, own.file, 'removed the Codex copy of the server list')
}

/** Servers that setup moved out of the Codex manifest go back into it. */
function codexInline(ctx, lines) {
  const name = ctx.manifest.value.mcpServers
  if (name !== './.codex-plugin/mcp-servers.json' && name !== './.mcp.json') return
  const file = pluginPath(ctx.dir, name)
  const own = ctx.files.json(file, {})
  if (own.text === undefined) return
  const { mcpServers, ...rest } = own.value
  if (sharedCodexFile(ctx, file) || !mcpServers || (ctx.state.inline === 'plain' && Object.keys(rest).length)) {
    lines.push(`  ${name.slice(2)} stays, because ${sharedCodexFile(ctx, file) ? 'another host in this plugin reads it too' : 'you changed it since setup made it'}, and Codex still reads its servers from it.`)
    return
  }
  ctx.manifest.value.mcpServers = ctx.state.inline === 'plain' ? mcpServers : own.value
  ctx.save(ctx.manifest, 'holds its servers again')
  removeFile(ctx, file, 'moved its servers back to ' + HOSTS.codex.manifest)
}

/** What to add to .gitignore when a rule there keeps files of this setup out of the author's commits. */
function ignoredFiles(dir, files, hosts) {
  const git = names => {
    const ran = require('node:child_process').spawnSync('git', ['-C', dir, 'check-ignore', '--stdin', '-z'],
      { input: names.join('\0') + '\0', encoding: 'utf8', timeout: 10000, windowsHide: true, maxBuffer: 1 << 26 })
    return ran.status === 0 ? new Set(ran.stdout.split('\0').filter(Boolean)) : new Set()
  }
  const inside = file => path.relative(dir, file).split(path.sep).join('/')
  const names = [...files.entries.values()].filter(entry => entry.next && (entry.owner || files.changed(entry))).map(entry => inside(entry.file))
  if (!names.length) return
  const manifests = hosts.map(id => HOSTS[id].manifest)
  const hidden = git([...names, ...manifests])
  // A folder that Git ignores as a whole is not where the author commits the plugin.
  if (!hidden.size || manifests.some(name => hidden.has(name))) return
  const missed = names.filter(name => hidden.has(name))
  if (!missed.length) return
  const copies = hosts.flatMap(id => Object.values(files.json(statePath(id, dir), {}).value.bundles || {})).map(record => record.folder)
  const parents = name => name.split('/').slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join('/'))
  const closed = git([...new Set(missed.flatMap(parents))].map(name => name + '/'))
  const lines = new Set()
  for (const name of missed) {
    const target = copies.filter(folder => name.startsWith(folder + '/')).sort((a, b) => b.length - a.length)[0]
    const top = parents(name).find(folder => closed.has(folder + '/'))
    const open = target ?? name
    if (top && open.startsWith(top + '/')) {
      // Git does not look inside an ignored folder, so each one on the way opens and hides its other files again.
      for (const folder of parents(open).filter(folder => folder === top || folder.startsWith(top + '/'))) {
        lines.add(`!/${folder}/`)
        lines.add(`/${folder}/*`)
      }
    }
    if (target) lines.add(`!/${target}/`).add(`!/${target}/**`)
    else lines.add('!/' + name)
  }
  return `Left for you: Git ignores ${missed.length === 1 ? '1 file' : missed.length + ' files'} that your plugin needs, such as ${missed[0]}, so a commit would leave ${missed.length === 1 ? 'it' : 'them'} out. ` +
    'Add these lines at the end of the .gitignore in your plugin\'s folder:\n\n' + [...lines].map(line => '    ' + line).join('\n')
}

/** True when no file under a folder is left once this run is written. */
function emptyAfter(files, folder) {
  if (!fs.existsSync(folder)) return true
  return fs.readdirSync(folder, { withFileTypes: true }).every(entry => {
    const file = path.join(folder, entry.name)
    return entry.isDirectory() ? emptyAfter(files, file) : files.entries.has(file) && !files.entries.get(file).next
  })
}

/** Claude Code reads .mcp.json at the plugin's root beside any file its manifest names. */
function claudeReads(ctx, file) {
  const manifest = pluginPath(ctx.dir, HOSTS['claude-code'].manifest)
  if (!ctx.files.entry(manifest).next) return false
  const names = ['.mcp.json', ctx.files.json(manifest).value.mcpServers].flat()
  return names.some(name => typeof name === 'string' && pluginPath(ctx.dir, name) === file)
}

/** Claude Code drops a server whose type is "local" and does not know PLUGIN_ROOT. Copilot takes this form too. */
function portableServer({ type: _, ...server }) {
  return JSON.parse(JSON.stringify(server).replaceAll('${PLUGIN_ROOT}', '${CLAUDE_PLUGIN_ROOT}'))
}

/** The names Codex's copies hold in a list, when Codex still reads that list. */
function codexEntries(ctx, file) {
  const manifest = pluginPath(ctx.dir, HOSTS.codex.manifest)
  const declared = ctx.files.entry(manifest).next && ctx.files.json(manifest).value.mcpServers
  if (declared !== undefined && (typeof declared !== 'string' || pluginPath(ctx.dir, declared) !== file)) return {}
  if (declared === undefined && file !== pluginPath(ctx.dir, '.mcp.json')) return {}
  const { bundles } = ctx.files.json(statePath('codex', ctx.dir), {}).value
  return { servers: Object.values(bundles || {}).flatMap(record => record.serverKeys || []) }
}

/** Copilot checks conventional files first. A server file can hold a bare map or a mcpServers object. */
function copilotServerLocation(ctx, edits) {
  const declared = ctx.manifest.value.mcpServers
  const conventional = ['.mcp.json', '.github/mcp.json'].find(name => ctx.files.entry(destination(ctx, name)).next)
  if (!conventional && declared !== undefined && typeof declared !== 'string') {
    object(declared, 'mcpServers')
    return { file: 'plugin.json', prefix: ['mcpServers'] }
  }
  const file = bundlePath(conventional ?? declared ?? '.mcp.json', 'Copilot server file')
  const doc = ctx.files.json(destination(ctx, file), {})
  const config = object(doc.value, file)
  // Share a pointer created by setup while any bundled server still uses it.
  if ((!conventional && declared === undefined) || (file === '.mcp.json' && declared === './.mcp.json')) {
    jsonEdit(ctx, edits, 'plugin.json', ['mcpServers'], './.mcp.json')
  }
  return { file, prefix: !doc.text || Object.hasOwn(config, 'mcpServers') ? ['mcpServers'] : [] }
}

/**
 * Copilot reads one hooks source: the hooks key of plugin.json, as a file or an inline map of events,
 * else hooks.json, else hooks/hooks.json. Copilot actions sit beside any others in that source.
 */
function copilotHookLocation(ctx, edits) {
  const declared = ctx.manifest.value.hooks
  if (declared !== undefined && typeof declared !== 'string') {
    object(declared, 'hooks')
    return { file: 'plugin.json', prefix: ['hooks'] }
  }
  const conventional = declared === undefined ? ['hooks.json', 'hooks/hooks.json'].find(name => ctx.files.entry(destination(ctx, name)).next &&
    (name === 'hooks.json' || !setupHooksOnly(ctx))) : undefined
  const file = bundlePath(declared ?? conventional ?? 'hooks.json', 'Copilot hooks file')
  // Claude Code skips a Copilot event in a shared file. Codex is not known to.
  if (file === 'hooks/hooks.json' && ctx.files.entry(pluginPath(ctx.dir, HOSTS.codex.manifest)).next) {
    throw Error('Copilot and Codex both read hooks/hooks.json. Give Copilot a hooks file of its own: name it in "hooks" in plugin.json and move any hooks Copilot should keep into it, then run the same command again. Nothing was changed.')
  }
  // As with the server list, a file setup creates is named in the manifest while any copy uses it.
  if ((declared === undefined && !conventional) || (file === 'hooks.json' && declared === './hooks.json')) {
    jsonEdit(ctx, edits, 'plugin.json', ['hooks'], './hooks.json')
    const doc = ctx.files.json(destination(ctx, file), {})
    if (doc.text === undefined || doc.value.version === 1) jsonEdit(ctx, edits, file, ['version'], 1)
  }
  return { file, prefix: ['hooks'] }
}

/** Whether hooks/hooks.json holds nothing but what this command wrote for Claude Code and Codex. Copilot has no use for either. */
function setupHooksOnly(ctx) {
  const name = 'hooks/hooks.json'
  const { modules: _, hooks, ...rest } = object(ctx.files.json(destination(ctx, name)).value, name)
  if (Object.keys(rest).length) return false
  const { bundles } = ctx.files.json(statePath('codex', ctx.dir), {}).value
  const ours = Object.values(bundles || {}).flatMap(record => record.edits || []).filter(edit => edit.file === name).map(edit => edit.append)
  return Object.values(hooks || {}).flat().every(hook => ours.some(own => isDeepStrictEqual(own, hook)))
}

async function copilot(ctx) {
  const { dir, manifest, names, copy, save } = ctx
  const pkg = manifest.value
  if (ctx.state.offerExtensions === undefined) ctx.state.offerExtensions = pkg.extensions === undefined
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

async function opencode({ dir, files, manifest, names, copy, save, todo, state }) {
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
    if (main !== undefined) state.exportsAdded = exports['.']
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

// A file or an inline table gives us one unambiguous publisher inventory.
function cursorServers(ctx) {
  const { manifest, files, dir } = ctx
  const declared = manifest.value.mcpServers
  if (declared !== undefined && typeof declared !== 'string') {
    return { file: HOSTS.cursor.manifest, servers: object(declared, 'mcpServers') }
  }
  const defaults = ['.mcp.json', 'mcp.json'].filter(name => files.entry(pluginPath(dir, name)).next)
  if (!declared && defaults.length > 1) throw Error('Set mcpServers in .cursor-plugin/plugin.json to select one MCP file.')
  const file = bundlePath(declared ?? defaults[0] ?? '.mcp.json', 'Cursor MCP file')
  if (file === '.mcp.json' && ['claude-code', 'codex', 'copilot'].some(id => files.entry(pluginPath(dir, HOSTS[id].manifest)).next)) {
    throw Error('Give Cursor / Grok Bot a separate mcpServers file so its helpers do not load in other hosts.')
  }
  const doc = files.json(destination(ctx, file), {})
  if (!doc.value.mcpServers && Object.keys(doc.value).length) throw Error(file + ' needs an mcpServers object.')
  return { file, servers: object(doc.value.mcpServers ?? {}, file) }
}

// Pin the declarations without recording credentials or command arguments.
// A changed publisher must be selected again before the copy can use it.
function cursorScope(ctx, settings, extension, opts) {
  const owner = ctx.manifest.value.name
  if (typeof owner !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(owner)) throw Error('Use a simple Cursor plugin name (letters, digits, _ or -).')
  const previous = settings.owner === owner ? settings.publishers : undefined
  settings.owner = owner
  if (extension === 'ard' || extension === 'server-cards') return
  const publishers = []
  for (const [name, server] of probeEntries(ctx)) {
    if (settings.skipServers?.includes(name)) continue
    let supported = false
    try {
      const url = httpTarget(server)
      const node = server?.command === 'node' && Array.isArray(server.args) && server.args.length === 1 &&
        /^\$\{(?:CLAUDE|CURSOR)_PLUGIN_ROOT\}\/[\w./-]+\.(?:mjs|cjs|js)$/.test(server.args[0]) &&
        !server.args[0].split('/').includes('..') && !server.args[0].includes('/lib/agentpolyfill/')
      const keys = node ? ['command', 'args', 'type', 'transport'] : ['url', 'type', 'transport']
      supported = /^[\w-]{1,64}$/.test(name) && safeKey(name) && Object.keys(server).every(k => keys.includes(k)) &&
        (node ? (!server.type || server.type === 'stdio') && (!server.transport || server.transport === 'stdio')
          : server.url && url && !/[?#]/.test(server.url))
    } catch { /* Never print the declaration. */ }
    if (!supported) {
      ctx.notes.push('  Skipped ' + name + '. Use anonymous HTTPS or node with one plugin-relative script.')
      continue
    }
    publishers.push([name, digest(JSON.stringify(server))])
  }
  settings.publishers = Object.fromEntries(publishers)
  if (!publishers.length) throw Error('No eligible Cursor / Grok Bot publisher for ' + extension + '. Use anonymous HTTPS or a bundled Node script.')
  if (extension !== 'tasks') return
  if (opts.taskTools) {
    const allowed = Object.create(null)
    for (const item of opts.taskTools) {
      const [source, tool, extra] = item.split(':')
      if (extra !== undefined || !Object.hasOwn(settings.publishers, source) || !tool || !/^[\w./-]{1,128}$/.test(tool)) {
        throw Error('Use --task-tool server:tool with a bundled publisher and an MCP tool name.')
      }
      const names = allowed[source] ??= []
      if (!names.includes(tool)) names.push(tool)
    }
    settings.tools = allowed
  } else if (settings.tools) {
    // A job permission belongs to the original declaration, even if a new publisher reuses its name.
    settings.tools = Object.fromEntries(Object.entries(settings.tools).filter(([label]) =>
      Object.hasOwn(settings.publishers, label) && previous?.[label] === settings.publishers[label]))
  }
  if (!Object.keys(settings.tools ?? {}).length) ctx.todo.push('To enable job starts in Cursor / Grok Bot, add tasks --task-tool server:tool for each allowed job.')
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
  const config = files.json(pluginPath(dir, 'mcp_config.json'), {})
  const created = [[hooks, 'hooks.json'], [config, 'mcp_config.json']].filter(([doc]) => !files.entry(doc.file).next).map(([, name]) => name)
  if (created.length) ctx.state.created = extend(strings(ctx.state.created, 'created'), created)
  if (!Object.hasOwn(groups, 'polyfill-offer')) {
    groups['polyfill-offer'] = group
    save(hooks, 'adds the polyfill-offer hook group')
  } else if (!isDeepStrictEqual(groups['polyfill-offer'], group)) {
    todo.push('In hooks.json, add this group under a free name:\n\n' + JSON.stringify({ 'polyfill-offer': group }, null, 2))
  }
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

const HERMES_MCP_SCHEMA = 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json'

// What Hermes makes of mcp/mcp.json, by the checks its loader runs: 'none' where no server is
// listed, a sentence where Hermes would skip the file or a server in it, and nothing where it is read.
function hermesServerList(ctx) {
  const bytes = ctx.files.entry(withoutLinks(ctx.dir, 'mcp/mcp.json')).next
  if (!bytes) return 'none'
  let doc
  try { doc = parseJson(bytes.toString('utf8')) } catch { return 'The file is not valid JSON.' }
  const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  if (!plain(doc) || Object.keys(doc).sort().join() !== '$schema,mcpServers') {
    return 'Its top level must hold "$schema" and "mcpServers", and nothing else.'
  }
  if (doc.$schema !== HERMES_MCP_SCHEMA) return `Its "$schema" must be "${HERMES_MCP_SCHEMA}".`
  if (!plain(doc.mcpServers)) return '"mcpServers" must be an object.'
  const names = Object.keys(doc.mcpServers)
  if (!names.length) return 'none'
  const untyped = names.filter(name => !['stdio', 'streamable-http'].includes(doc.mcpServers[name]?.type))
  if (untyped.length) {
    return `Each server needs "type": "stdio" or "type": "streamable-http", and ${untyped.map(name => JSON.stringify(name)).join(', ')} ${untyped.length > 1 ? 'have' : 'has'} neither.`
  }
}

function hermesOfferLists(names) {
  return { requires_plugins: names, provides_tools: ['offer_polyfill'], provides_hooks: ['pre_llm_call', 'pre_tool_call'] }
}

async function hermes({ dir, files, manifest, names, copy, save, todo, state }) {
  const native = path.dirname(manifest.file)
  // A plugin split for a copy keeps these files in runtime/, and a step names them there.
  const local = name => path.relative(dir, path.join(native, name)).split(path.sep).join('/')
  manifest = files.entry(manifest.file).next ? files.text(manifest.file) : { ...manifest, text: '', value: '' }
  const init = pluginPath(dir, path.join(native, '__init__.py'))
  const python = files.entry(init).next ? files.text(init).text : undefined
  if (python === undefined && native === dir) throw Error('There is no __init__.py.')
  if (!manifest.value && native !== dir) {
    const owner = files.json(withoutLinks(dir, 'mcp/plugin.json')).value.name
    manifest.value = 'name: ' + JSON.stringify(owner) + '\n'
  }
  const wanted = hermesOfferLists(names)
  const absent = Object.keys(wanted).filter(key => !new RegExp('^' + key + '[ \\t]*:', 'm').test(manifest.value))
  const updated = yamlLists(manifest.value, wanted)
  if (updated !== undefined && absent.length) state.addedLists = extend(strings(state.addedLists, 'addedLists'), absent)
  if (updated === undefined) {
    const lines = Object.entries(wanted).map(([key, names]) => '    ' + key + ': [' + names.join(', ') + ']')
    todo.push(`In ${local('plugin.yaml')}, add these names to the existing lists:\n\n` + lines.join('\n'))
  } else {
    manifest.value = updated
    save(manifest, 'names the requested plugins, tool and hooks')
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
    todo.push(`In ${local('__init__.py')}, add these two lines inside register(ctx):\n\n    from ._offer_polyfill import offer_polyfills\n    offer_polyfills(ctx)`)
  }
}

/** What a failed read or write of one of the author's files means, without the system call. */
function fileProblem({ code, syscall, path: file }) {
  if (syscall && code === 'ENOSPC') return 'The disk is full. Nothing was changed.'
  if (!syscall || typeof file !== 'string') return
  // Setup's own temporary files stand for the folder that would hold them.
  const target = path.basename(file).startsWith('.add-polyfill-') ? path.dirname(file) : file
  const name = shown(target) === '.' ? 'this folder' : shown(target)
  if (code === 'ENOENT') return `There is no ${name}. Nothing was changed.`
  if (code === 'EACCES' || code === 'EPERM') {
    const reading = ['open', 'read', 'scandir', 'lstat', 'stat'].includes(syscall) && target === file
    return `No permission to ${reading ? 'read' : 'change'} ${name}. Check the permissions of the file and its folder, then run the command again. Nothing was changed.`
  }
  if (code === 'EROFS') return `${name} is on a read-only disk. Nothing was changed.`
}

// The standalone author probe and the installer use the same negotiation.
module.exports = { probeServer }
if (fromStdin || require.main === module) main().catch(error => {
  if (error instanceof Cancelled) {
    console.log('\nNothing was changed.')
    process.exitCode = 130
    return
  }
  process.stderr.write(`${bin ? 'agentpolyfill' : 'add-polyfill'}: ${fileProblem(error) ?? error.message}\n`)
  process.exitCode = 1
})
