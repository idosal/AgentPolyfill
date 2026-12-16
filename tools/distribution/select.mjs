// Match the changed source and distribution paths, including deleted files.
// Git pathspecs also match dot directories such as .claude-plugin.
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'

const suites = JSON.parse(readFileSync('tools/distribution/suites.json', 'utf8'))
const selected = []
function changed(patterns) {
  return execFileSync('git', ['diff', '--name-only', '--no-renames', 'origin/main', 'HEAD', '--',
    ...patterns.map(p => ':(glob)' + p)], {encoding:'utf8'}).length !== 0
}
const all = changed(['tools/distribution/**', '.github/actions/use-runtime/**', '.github/workflows/distribution.yml', '.gitignore'])
for (const [name, patterns] of Object.entries(suites)) {
  if (!patterns.length || all || changed([...patterns, '.github/workflows/' + name + '.yml'])) selected.push(name)
}
console.log(JSON.stringify(selected))
