// The test suites that also run on macOS, several to a machine (.github/workflows/macos-test.yml).
// GitHub gives a repository few macOS machines at once and drops a job that waits too long for one,
// so a machine takes a group of suites instead of one each. Type checks and checks of committed
// files give the same answer on every system and stay in each suite's own workflow, on Linux.
//
//   node tools/macos/suites.mjs plan          the groups the current change needs, for GITHUB_OUTPUT
//   node tools/macos/suites.mjs run <id>...   install and test these suites, one after another

import { spawnSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const workflow = name => readFileSync(`${root}.github/workflows/${name}`, 'utf8')
const units = dir => `cd ${dir} && python3 -m unittest discover -s test -p 'test_*.py'`

// `workflow` runs the suite on Linux, and its path filter decides when the suite runs here too.
// `install` lists the folders that need `npm ci`; `run` defaults to `npm test` in the last of them.
const suite = (group, id, workflow, install, run) => ({ group, id, workflow, install, run: run ?? [`npm test --prefix ${install.at(-1)}`] })
const opencode = (family, ...needs) => suite('OpenCode', `${family}/opencode`, `opencode-${family}-test.yml`,
  ['tools/opencode', ...needs, `polyfills/${family}/opencode`])
const pi = (family, ...needs) => suite('Pi and Files', `${family}/pi`, `pi-${family}-test.yml`,
  [...needs, 'polyfills/events/pi', `polyfills/${family}/pi`])
const core = family => `polyfills/${family}/core`
const forms = ['events', 'skills', 'server-cards', 'ard', 'tasks', 'files']
const setup = 'examples/plugin-with-polyfill'

export const suites = [
  opencode('events', core('events')),
  opencode('skills', core('skills')),
  opencode('ard'),
  opencode('server-cards'),
  opencode('files', core('tasks'), core('files')),

  suite('Events', 'events/claude-code', 'mcp-events-test.yml',
    ['polyfills/events/claude-code/mod/relay', core('events'), 'polyfills/events/claude-code']),
  suite('Events', 'events/codex', 'codex-events-test.yml', [core('events'), 'polyfills/events/codex']),
  suite('Events', 'events/pi', 'pi-events-test.yml', [core('events'), 'polyfills/events/pi']),
  suite('Events', 'events/copilot', 'copilot-events-test.yml', [core('events'), 'polyfills/events/copilot']),
  suite('Events', 'events/t3', 't3-events-test.yml', [core('events'), 'polyfills/events/codex', 'polyfills/events/t3'],
    ['npm install --prefix "$RUNNER_TEMP/t3" --no-audit --no-fund "t3@$T3_VERSION"',
      'T3_CLI="$RUNNER_TEMP/t3/node_modules/t3/dist/bin.mjs" npm test --prefix polyfills/events/t3']),

  suite('Hermes and Codex', 'hermes', 'hermes-test.yml',
    [core('events'), core('skills'), 'polyfills/skills/codex', 'polyfills/server-cards/codex', core('tasks'), core('files'),
      ...forms.map(family => `polyfills/${family}/hermes`)],
    [...forms.map(family => units(`polyfills/${family}/hermes`)), "python3 -m unittest discover -s tools/hermes/shared -p 'test_*.py'",
      ...forms.slice(0, 4).map(family => `npm test --prefix polyfills/${family}/hermes`)]),
  suite('Hermes and Codex', 'tasks/codex', 'codex-tasks-test.yml', [core('tasks'), 'polyfills/tasks/codex']),
  suite('Hermes and Codex', 'files/codex', 'codex-files-test.yml',
    [core('tasks'), 'polyfills/tasks/codex', core('files'), 'polyfills/files/codex']),
  suite('Hermes and Codex', 'skills/codex', 'codex-skills-test.yml', [core('skills'), 'polyfills/skills/codex']),

  pi('skills', core('skills')),
  pi('ard', 'polyfills/server-cards/pi'),
  pi('server-cards'),
  { ...pi('files', core('tasks'), core('files')),
    run: ['npm test --prefix polyfills/files/pi', 'cd polyfills/files/pi && node --test --no-warnings test/real-bundles.ts'] },
  ...['copilot', 'antigravity', 'muse'].map(host => suite('Pi and Files', `files/${host}`,
    `${host}-files-test.yml`, [core('tasks'), core('files'), `polyfills/files/${host}`])),
  suite('Pi and Files', 'setup/pi', 'plugin-with-polyfill-test.yml', [`${setup}/pi`]),
  suite('Pi and Files', 'setup/offers', 'plugin-with-polyfill-test.yml', [],
    [...['codex', 'copilot', 'opencode', 'antigravity', 'muse'].map(host => `node --test ${setup}/${host}/test/offer-polyfill.test.mjs`),
      units(`${setup}/hermes`)]),
]

// The `paths` a workflow lists under `on: push`.
export function pathsOf(text) {
  const push = text.split(/^  push:\n/m)[1]?.split(/^ {0,2}[a-z]/m)[0] ?? ''
  return (push.split(/^    paths:.*\n/m)[1] ?? '').split('\n')
    .map(line => line.match(/^\s+- (["']?)(.+?)\1\s*$/)?.[2]).filter(Boolean)
}

// GitHub's own rules: `**` crosses folders, `*` doesn't, and the last pattern that matches decides.
export function matches(file, patterns) {
  let hit = false
  for (const pattern of patterns) {
    const glob = pattern.replace(/^!/, '').replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\*\/|\*\*|\*|\?/g, part => ({ '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' })[part])
    if (new RegExp(`^${glob}$`).test(file)) hit = !pattern.startsWith('!')
  }
  return hit
}

// `changed` is undefined when it isn't known what changed: then everything runs.
export function plan(changed) {
  const all = !changed || changed.some(file => file.startsWith('tools/macos/') || file === '.github/workflows/macos-test.yml')
  const due = suites.filter(suite => all || changed.some(file => matches(file, pathsOf(workflow(suite.workflow)))))
  return [...new Set(due.map(suite => suite.group))].map(group =>
    ({ group, suites: due.filter(suite => suite.group === group).map(suite => suite.id).join(' ') }))
}

// Where the change starts. On main that is the previous push. A branch counts from where it left
// main, because a push cancels the branch's unfinished run and has to cover what that run would have.
export function startOf({ BASE, BEFORE, GITHUB_REF }) {
  const pushed = !BASE && GITHUB_REF === 'refs/heads/main' && /[1-9a-f]/.test(BEFORE ?? '')
  return pushed ? { commit: BEFORE } : { leaves: BASE || 'origin/main' }
}

function changedFiles(env) {
  const git = (...args) => {
    const run = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 })
    return run.status === 0 ? run.stdout.trim() : undefined
  }
  const { commit, leaves } = startOf(env)
  const from = commit ?? git('merge-base', leaves, 'HEAD')
  return from && git('-c', 'core.quotePath=false', 'diff', '--name-only', from, 'HEAD')?.split('\n').filter(Boolean)
}

function run(ids) {
  const env = { ...process.env, T3_VERSION: workflow('t3-events-test.yml').match(/^\s+T3_VERSION: ["']?([\w.-]+)/m)?.[1] }
  const installed = new Map(), failed = []
  const sh = command => {
    console.log('$ ' + command)
    return spawnSync('sh', ['-c', command], { cwd: root, env, stdio: 'inherit', timeout: 15 * 60_000 }).status === 0
  }
  for (const id of ids) {
    const suite = suites.find(suite => suite.id === id)
    if (!suite) throw Error('There is no suite ' + id)
    console.log('::group::' + id)
    const started = Date.now()
    for (const dir of suite.install) if (!installed.get(dir)) installed.set(dir, sh(`npm ci --prefix ${dir} --no-audit --no-fund`))
    // Every command runs, so one failure doesn't hide another.
    const ok = suite.install.every(dir => installed.get(dir)) && suite.run.map(sh).every(Boolean)
    console.log('::endgroup::')
    console.log(`${ok ? 'passed' : 'FAILED'} ${id} (${Math.round((Date.now() - started) / 1000)} s)`)
    if (!ok) failed.push(id)
  }
  for (const id of failed) console.log(`::error::${id} failed on macOS; its log is in the group "${id}"`)
  return failed.length ? 1 : 0
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...ids] = process.argv.slice(2)
  if (command === 'plan') {
    const line = 'groups=' + JSON.stringify(plan(changedFiles(process.env)))
    console.log(line)
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, line + '\n')
  } else if (command === 'run' && ids.length) process.exitCode = run(ids)
  else throw Error('Usage: suites.mjs plan | run <id>...')
}
