// The staged files have passed package.sh's platform and architecture checks.
import { copyFileSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { basename, join } from 'node:path'

export function writeBundleAssets(manifest, stage, out, version) {
  if (manifest.version !== version) throw Error('The Apps copy and plugin versions differ. Run node build.mjs.')
  for (const file of manifest.files.filter(f => f.url)) {
    const asset = basename(new URL(file.url).pathname)
    const src = join(stage, file.to)
    const dest = join(out, asset)
    if (!statSync(src, { throwIfNoEntry: false })?.isFile()) {
      rmSync(dest, { force: true })
      file.sha256 = null
      file.size = 1
      continue
    }
    copyFileSync(src, dest)
    const bytes = readFileSync(dest)
    file.size = bytes.length
    file.sha256 = createHash('sha256').update(bytes).digest('hex')
  }
  writeFileSync(join(out, 'bundle-manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const [manifest, stage, out, version] = process.argv.slice(2)
  writeBundleAssets(JSON.parse(readFileSync(manifest)), stage, out, version)
}
