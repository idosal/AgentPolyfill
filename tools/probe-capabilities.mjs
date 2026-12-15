#!/usr/bin/env node
// Print one server's declaration for --capabilities without editing a plugin.
import installer from '../examples/plugin-with-polyfill/add-polyfill.cjs'

const [name, separator, command, ...args] = process.argv.slice(2)
if (!name || separator !== '--' || !command) {
  console.error('Usage: node tools/probe-capabilities.mjs <server-name> -- <executable> [args...]')
  process.exitCode = 1
} else {
  const result = await installer.probeServer({ command, args }).catch(() => undefined)
  if (!result || result.dynamic || result.incomplete) {
    console.error('Probe incomplete or catalog can change. Leave this server undeclared so runtime discovery can check it.')
    process.exitCode = 1
  } else {
    console.log(JSON.stringify({ servers: { [name]: [...result.found].sort() } }, null, 2))
  }
}
