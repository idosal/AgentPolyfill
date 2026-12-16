// License inputs for adapters whose build scripts don't already collect notices.
// One notice can cover several entry points. Their host supplies the external SDKs.
import {execFileSync} from 'node:child_process'

// Existing installations hash these notices with the upstream licence spacing.
// Trimming a single trailing space makes the old CLI report a pending update.
const keepSpacing = new Set([
  'events/codex', 'events/copilot', 'events/hermes', 'events/opencode', 'events/pi', 'events/t3',
  'skills/codex', 'skills/hermes', 'skills/opencode', 'skills/pi',
])

function notice(adapter, folder, bundle, entries, tools = adapter) {
  execFileSync(process.execPath, [
    'tools/bundle-notices.mjs', 'polyfills/' + adapter, '--esbuild-from', 'polyfills/' + tools,
    '--plugin', folder, '--bundle', bundle,
    ...(folder !== 'bundle' && keepSpacing.has(adapter) ? ['--keep-spacing'] : []),
    ...entries.split(' ').flatMap(entry => ['--entry', entry.includes('.') ? entry : 'src/' + entry + '.ts']),
  ], {stdio: 'inherit'})
}

notice('a2a', 'codex', 'host.mjs', 'codex/host.ts', 'tasks/codex')
notice('events/claude-code', 'mod', 'dist/helper.js', 'helper claims-cli')
notice('events/antigravity', 'plugin', 'dist/server.mjs', 'main', 'events/codex')
notice('events/copilot', 'plugin', 'extensions/mcp-events/extension.mjs', 'extension bundled choice-cli')
notice('events/opencode', 'plugin', 'server.js', 'plugin bundles bundle-tui')
notice('events/pi', 'extension', 'dist/index.js', 'index bundled')
notice('events/t3', 'plugin', 'dist/server.js', 'server')
notice('events/grok-bot', 'plugin', 'dist/bridge.mjs', 'src/cli.mjs')
notice('events/grok-bot', '.', 'dist/watch.mjs', 'src/cli.mjs')
notice('events/muse', 'plugin', 'dist/{server,inbox,user-prompt-submit,monitor-question,monitor-stop}.mjs',
  'monitor helper muse-prompt-hook monitor-question-hook monitor-stop-hook', 'skills/codex')
notice('skills/muse', 'plugin', 'dist/{server,user-prompt-submit,native-open}.mjs', 'reference suggest native-open', 'skills/codex')
notice('tasks/muse', 'plugin', 'dist/server.mjs', 'tasks', 'skills/codex')
notice('files/muse', 'plugin', 'dist/server.mjs', 'server prompt-hook question-hook')
notice('files/muse', 'bundle', 'files-bundle.mjs', 'bundled')
notice('files/antigravity', 'plugin', 'dist/server.mjs', 'main')
notice('files/antigravity', 'bundle', 'server.mjs', 'bundle-main')
notice('skills/antigravity', 'plugin', 'dist/server.mjs', 'main')
notice('skills/antigravity', 'bundle', 'server.mjs', 'bundled')
notice('skills/opencode', 'plugin', 'server.js', 'plugin')
notice('skills/opencode', 'bundle', 'bundled.mjs', 'bundles bundle-tui')
notice('events/codex', 'plugin', 'dist/helper.js', 'helper launch')

for (const family of ['events', 'tasks', 'files', 'skills']) {
  notice(family + '/hermes', 'plugin', 'dist/helper.mjs', 'helper')
  if (family === 'events') continue
  notice(family + '/hermes', 'bundle', 'dist/helper.mjs', family === 'skills' ? 'bundled-helper' : 'helper')
  notice(family + '/codex', family === 'skills' ? 'mod' : 'plugin', 'dist/helper.js', 'helper')
  notice(family + '/codex', 'bundle', 'helper.js', 'launch')
  notice(family + '/pi', 'extension', 'dist/index.js', 'index')
  notice(family + '/pi', 'bundle', 'bundled.js', 'bundled')
  if (family !== 'files') notice(family + '/muse', 'bundle', family + '-bundle.mjs', 'bundled', 'skills/codex')
}
for (const family of ['tasks', 'files']) {
  notice(family + '/copilot', 'plugin', 'extensions/mcp-' + family + '/extension.mjs', 'extension')
  notice(family + '/copilot', 'bundle', 'bundle.mjs', family === 'tasks' ? 'bundled choice-cli' : 'bundled choice')
  notice(family + '/opencode', 'plugin', 'server.js', family === 'tasks' ? 'server' : 'plugin')
  notice(family + '/opencode', 'bundle', 'bundled.mjs', 'bundled bundle-terminal')
}
for (const family of ['ard', 'server-cards']) {
  notice(family + '/antigravity', 'bundle', 'server.mjs', 'bundled')
  notice(family + '/codex', 'bundle', 'helper.js', 'bundled')
  notice(family + '/copilot', 'bundle', 'server.mjs', 'bundled choice')
  notice(family + '/hermes', 'bundle', family === 'ard' ? 'ard.mjs' : 'describe.mjs', 'bundled')
  notice(family + '/muse', 'bundle', family === 'ard' ? 'ard-bundle.mjs' : 'cards-bundle.mjs', 'bundled', family + '/codex')
  notice(family + '/opencode', 'bundle', 'bundled.mjs and terminal.mjs', family === 'ard' ? 'bundles terminal' : 'bundled terminal')
  notice(family + '/pi', 'bundle', 'bundled.js', 'bundled')
}
