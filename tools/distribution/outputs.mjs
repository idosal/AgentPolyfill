import {readFileSync, lstatSync, realpathSync} from 'node:fs'
import {resolve} from 'node:path'

// Literal paths double as Git ignore rules. Never package a directory scan,
// a developer's untracked files, or dependencies installed by a build.
export function outputs() {
  const block = readFileSync('.gitignore', 'utf8').replaceAll('\r\n', '\n').split('# BEGIN runtime\n')[1]?.split('# END runtime\n')
  if (block?.length !== 2) throw Error('Missing distribution paths in .gitignore')
  const paths = block[0].trimEnd().split('\n').map(line => {
    if (!/^\/(?:polyfills\/|plugins\/grok-bot\/|muse-marketplace\.json$)[\w./-]*$/.test(line)
      || /\/\/|\/$|(?:^|\/)\.+(?:\/|$)|\/node_modules\//.test(line)) throw Error('Invalid distribution path ' + line)
    return line.slice(1)
  })
  if (!paths.length || paths.length !== new Set(paths).size) throw Error('Invalid distribution file list')
  return paths
}

export function verifyPaths(paths) {
  for (const path of paths) {
    const file = lstatSync(path)
    if (!file.isFile() || !file.size || realpathSync(path) !== resolve(path))
      throw Error('Expected a nonempty regular file at ' + path)
  }
}
