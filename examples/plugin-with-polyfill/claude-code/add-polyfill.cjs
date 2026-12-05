#!/usr/bin/env node
// add-polyfill.cjs: set a Claude Code plugin up to bring an AgentPolyfill
// polyfill with it.
//
// In your plugin's folder:
//
//   curl -fsSL https://raw.githubusercontent.com/idosal/AgentPolyfill/main/examples/plugin-with-polyfill/claude-code/add-polyfill.cjs | node - mcp-events
//
// or, from a clone of AgentPolyfill:
//
//   node examples/plugin-with-polyfill/claude-code/add-polyfill.cjs --plugin ../my-plugin mcp-events
//
// It names the polyfill in your plugin.json's optionalDependencies, writes
// hooks/offer-polyfill.ts, names that module in hooks/hooks.json, and adds the
// allowlist line to the marketplace file that lists your plugin. A second run
// changes nothing. Needs Node.js 18 or later.
//
// Guide: https://agentpolyfill.com/guide/plugin-authors
// Apache-2.0, https://github.com/idosal/AgentPolyfill

'use strict'

const fs = require('node:fs')
const path = require('node:path')

const MARKETPLACE = 'agent-polyfill'
const MODULE = 'offer-polyfill.ts'
const ONLINE = 'https://raw.githubusercontent.com/idosal/AgentPolyfill/main/examples/plugin-with-polyfill/claude-code/hooks'
const ALLOW = `"allowCrossMarketplaceDependenciesOn": ["${MARKETPLACE}"]`
/** The polyfills in AgentPolyfill's Claude Code marketplace. */
const KNOWN = {
  'mcp-events': 'MCP Events',
  'mcp-apps-cli': 'MCP Apps',
  'mcp-server-cards': 'MCP Server Cards',
  'ard-discovery': 'Agentic Resource Discovery',
}
const USAGE = `Usage: node add-polyfill.cjs [--plugin <folder>] [--from <folder or URL>] <polyfill>...

Sets the Claude Code plugin in this folder (or --plugin) up to bring a polyfill
with it. For example: node add-polyfill.cjs mcp-events

Polyfills:
${Object.entries(KNOWN)
  .map(([name, extension]) => `  ${name.padEnd(18)}${extension}`)
  .join('\n')}

  --plugin <folder>   the plugin's folder, the one that holds .claude-plugin/plugin.json
  --from <where>      a folder or URL that holds ${MODULE} (default: beside this
                      script, or AgentPolyfill on GitHub when the script is piped)
`

class Stop extends Error {}

main().catch((error) => {
  process.stderr.write(error instanceof Stop ? `${error.message}\n` : `add-polyfill: ${error && error.stack ? error.stack : error}\n`)
  process.exitCode = 1
})

async function main() {
  const args = process.argv.slice(2)
  if (args.includes('--help') || args.includes('-h')) return void process.stdout.write(USAGE)
  const options = { plugin: process.cwd(), from: undefined }
  const names = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--plugin' || args[i] === '--from') options[args[i].slice(2)] = args[++i]
    else names.push(args[i])
  }
  if (!names.length || !options.plugin) throw new Stop(`Name the polyfill to add, for example: node add-polyfill.cjs mcp-events\n\n${USAGE}`)
  for (const name of names) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Stop(`"${name}" is not a plugin name. Name a polyfill, for example: node add-polyfill.cjs mcp-events`)
  }

  // Everything is read and checked before anything is written.
  const dir = path.resolve(options.plugin)
  const manifestFile = path.join(dir, '.claude-plugin', 'plugin.json')
  if (!fs.existsSync(manifestFile)) throw new Stop(`There is no .claude-plugin/plugin.json in ${dir}. Run this in your plugin's folder, or name it with --plugin <folder>.`)
  const manifest = read(manifestFile)
  const hooksFile = hooksFileOf(dir, manifest.value)
  const hooks = hooksFile && fs.existsSync(hooksFile) ? read(hooksFile) : undefined
  const moduleText = await moduleFrom(options.from)
  const moduleFile = path.join(dir, 'hooks', MODULE)
  const marketplace = marketplaceFor(dir, manifest.value.name)

  const done = []
  const todo = []
  for (const name of names) if (!KNOWN[name]) process.stderr.write(`Note: ${name} is not a polyfill this script knows (${Object.keys(KNOWN).join(', ')}). It is added as you named it.\n`)

  // 1. The dependency.
  const wanted = Array.isArray(manifest.value.optionalDependencies) ? [...manifest.value.optionalDependencies] : []
  const has = (name) => wanted.some((entry) => entry === `${name}@${MARKETPLACE}` || (entry && entry.name === name && entry.marketplace === MARKETPLACE))
  const added = names.filter((name) => !has(name) && wanted.push(`${name}@${MARKETPLACE}`))
  if (added.length) {
    write(manifestFile, { ...manifest.value, optionalDependencies: wanted }, manifest)
    done.push(`${shown(manifestFile)}: optionalDependencies now names ${added.map((name) => `${name}@${MARKETPLACE}`).join(', ')}`)
  }

  // 2. The hooks module.
  if (!fs.existsSync(moduleFile) || fs.readFileSync(moduleFile, 'utf8') !== moduleText) {
    fs.mkdirSync(path.dirname(moduleFile), { recursive: true })
    fs.writeFileSync(moduleFile, moduleText)
    done.push(`${shown(moduleFile)}: written`)
  }

  // 3. Its entry in the hooks file. A plugin has one hooks module: where there is one already, it calls this one.
  if (!hooksFile) {
    todo.push(`Your plugin.json holds its hooks inline, so nothing names the module yet. Move them to hooks/hooks.json and add: "modules": ["./${MODULE}"]`)
  } else {
    const entry = relative(path.dirname(hooksFile), moduleFile)
    const modules = hooks && Array.isArray(hooks.value.modules) ? hooks.value.modules : []
    const own = modules.find((module) => path.resolve(path.dirname(hooksFile), String(module)) !== moduleFile)
    if (own) {
      const ownFile = path.resolve(path.dirname(hooksFile), String(own))
      const text = fs.existsSync(ownFile) ? fs.readFileSync(ownFile, 'utf8') : ''
      if (!/\bofferPolyfills\s*\(/.test(text)) {
        todo.push(`Your plugin already has a hooks module (${shown(ownFile)}). Add these two lines to it:\n\n    import { offerPolyfills } from '${relative(path.dirname(ownFile), moduleFile).replace(/\.ts$/, '')}'\n    offerPolyfills(on)   // inside register(on)`)
      }
    } else if (!modules.length) {
      if (hooks) write(hooksFile, { ...hooks.value, modules: [entry] }, hooks)
      else {
        fs.mkdirSync(path.dirname(hooksFile), { recursive: true })
        fs.writeFileSync(hooksFile, `{ "modules": ["${entry}"] }\n`)
      }
      done.push(`${shown(hooksFile)}: names the module`)
    }
  }

  // 4. The allowlist line, in the marketplace file that lists this plugin.
  if (marketplace && marketplace.lists) {
    const allowed = Array.isArray(marketplace.value.allowCrossMarketplaceDependenciesOn) ? marketplace.value.allowCrossMarketplaceDependenciesOn : []
    if (!allowed.includes(MARKETPLACE)) {
      const { plugins, ...rest } = marketplace.value
      write(marketplace.file, { ...rest, allowCrossMarketplaceDependenciesOn: [...allowed, MARKETPLACE], plugins }, marketplace)
      done.push(`${shown(marketplace.file)}: allows dependencies on ${MARKETPLACE}`)
    }
  } else {
    todo.push(`${marketplace ? `${shown(marketplace.file)} does not list ${manifest.value.name}, so it was left alone.` : 'No marketplace file lists this plugin here.'} In the marketplace.json that does, add:\n\n    ${ALLOW}`)
  }

  const plugin = manifest.value.name || path.basename(dir)
  process.stdout.write(done.length ? `${plugin} now brings ${series(names)} with it:\n${done.map((line) => `  ${line}`).join('\n')}\n` : `${plugin} already brings ${series(names)} with it. Nothing changed.\n`)
  for (const step of todo) process.stdout.write(`\nLeft for you: ${step}\n`)
  process.stdout.write(`\nCheck it with: claude plugin validate ${shown(dir) || '.'}\n`)

  function shown(file) {
    return path.relative(process.cwd(), file).split(path.sep).join('/')
  }
}

/** A JSON file, with the indentation and last newline it is written back with. */
function read(file) {
  const text = fs.readFileSync(file, 'utf8')
  let value
  try {
    value = JSON.parse(text)
  } catch (error) {
    throw new Stop(`${file} is not valid JSON (${error.message}). Nothing was changed.`)
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Stop(`${file} does not hold a JSON object. Nothing was changed.`)
  return { value, indent: (/^([ \t]+)"/m.exec(text) || [])[1] || '  ', newline: text.endsWith('\n') ? '\n' : '' }
}

function write(file, value, like) {
  fs.writeFileSync(file, JSON.stringify(value, null, like.indent) + like.newline)
}

/** The plugin's hooks file: hooks/hooks.json, or the one plugin.json names; undefined where its hooks are inline. */
function hooksFileOf(dir, manifest) {
  if (manifest.hooks === undefined) return path.join(dir, 'hooks', 'hooks.json')
  return typeof manifest.hooks === 'string' ? path.resolve(dir, manifest.hooks) : undefined
}

/** The hooks module's text: from --from, from beside this script, or from GitHub when the script is piped. */
async function moduleFrom(from) {
  const beside = __filename === '[stdin]' ? undefined : path.join(__dirname, 'hooks')
  const where = from || (beside && fs.existsSync(path.join(beside, MODULE)) ? beside : ONLINE)
  if (!/^https?:\/\//.test(where)) {
    const file = path.join(path.resolve(where), MODULE)
    if (!fs.existsSync(file)) throw new Stop(`There is no ${MODULE} in ${path.resolve(where)}.`)
    return fs.readFileSync(file, 'utf8')
  }
  if (typeof fetch !== 'function') throw new Stop('This needs Node.js 18 or later, to download the hooks module.')
  const url = `${where.replace(/\/$/, '')}/${MODULE}`
  const response = await fetch(url).catch((error) => {
    throw new Stop(`Could not download ${url} (${error.message}). Nothing was changed.`)
  })
  if (!response.ok) throw new Stop(`Could not download ${url} (HTTP ${response.status}). Nothing was changed.`)
  return response.text()
}

/**
 * The marketplace file of the plugin's repository: looked for in the plugin's
 * folder and the folders above it, up to the one that holds .git.
 */
function marketplaceFor(dir, plugin) {
  for (let folder = dir; ; folder = path.dirname(folder)) {
    const file = path.join(folder, '.claude-plugin', 'marketplace.json')
    if (fs.existsSync(file)) {
      const found = read(file)
      const lists = Array.isArray(found.value.plugins) && found.value.plugins.some((entry) => entry && entry.name === plugin)
      return { ...found, file, lists }
    }
    if (fs.existsSync(path.join(folder, '.git')) || path.dirname(folder) === folder) return undefined
  }
}

/** A path from one folder to a file, as hooks.json and an import spell it. */
function relative(from, file) {
  const to = path.relative(from, file).split(path.sep).join('/')
  return to.startsWith('.') ? to : `./${to}`
}

function series(items) {
  return items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}` : items[0]
}
