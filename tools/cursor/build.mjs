// Generate a relocatable, dependency-free server for each independently installable family.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const compiler = resolve(root, 'polyfills/skills/codex')
const { build } = createRequire(join(compiler, 'package.json'))('esbuild')
const check = process.argv.includes('--check')
function write(file, data) {
    if (check) {
        if (!readFileSync(file).equals(Buffer.from(data))) throw Error('Rebuild ' + file)
    } else writeFileSync(file, data)
}
for (const extension of ['skills', 'tasks', 'events', 'files', 'server-cards', 'ard']) {
    const adapter = join(root, 'polyfills', extension, 'cursor')
    const folder = 'lib/agentpolyfill/' + extension
    const entry = join(root, 'tools', 'cursor', extension + '.ts')
    const built = await build({ absWorkingDir: root, entryPoints: [entry], platform: 'node', target: 'node22',
        format: 'esm', bundle: true, minify: true, preserveSymlinks: true, write: false,
        banner: { js: 'import {createRequire} from "node:module";const require=createRequire(import.meta.url);' } })
    if (!check) mkdirSync(join(adapter, 'bundle'), { recursive: true })
    write(join(adapter, 'bundle/server.mjs'), built.outputFiles[0].contents)
    write(join(adapter, 'LICENSE'), readFileSync(join(root, 'LICENSE')))
    execFileSync(process.execPath, [join(root, 'tools/bundle-notices.mjs'), adapter,
        '--esbuild-from', compiler, '--plugin', 'bundle', '--entry', entry, '--bundle', 'server.mjs',
        ...(check ? ['--check'] : [])], { stdio: 'inherit' })
    const files = ['bundle/server.mjs', 'LICENSE', 'bundle/THIRD_PARTY_LICENSES.txt'].map(from => ({
        from, to: from.split('/').at(-1), sha256: createHash('sha256').update(readFileSync(join(adapter, from))).digest('hex')
    }))
    const settings = ['ard', 'server-cards'].includes(extension)
        ? { lists: { origins: { max: 64, kind: 'origin' } }, required: ['origins'] } : undefined
    const manifest = { extension, host: 'cursor', version: '0.1.1', folder, files, entry: {}, settings }
    write(join(adapter, 'bundle-manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
}
