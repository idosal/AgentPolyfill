// Build the single-plugin repository consumed by Customize → From Local Repository.
import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const examples = fileURLToPath(new URL('../../examples/plugin-with-polyfill/', import.meta.url))
if (!process.argv[2]) throw Error('Pass a new staging directory.')
const root = resolve(process.argv[2])
mkdirSync(root)
for (const file of ['smoke.mjs', 'client.mjs']) cpSync(new URL(file, import.meta.url), join(root, file))
const plugin = join(root, 'plugins', 'ap-orchard-demo')
cpSync(join(examples, 'cursor'), plugin, { recursive: true })
const setup = (...args) => execFileSync(process.execPath, [join(examples, 'add-polyfill.cjs'),
    ...args, '--plugin', plugin], { stdio: 'inherit' })
setup('add', '--host', 'grok-bot', '--auto', '--task-tool', 'orchard:harvest')
setup('add', '--host', 'cursor', 'server-cards', 'ard', '--origin', 'https://example.org')
setup('check')
mkdirSync(join(root, '.cursor-plugin'))
writeFileSync(join(root, '.cursor-plugin/marketplace.json'), JSON.stringify({
    name: 'ap-orchard-test', displayName: 'Orchard local test', owner: { name: 'AgentPolyfill' },
    metadata: { description: 'A local publisher for testing MCP extensions', pluginRoot: 'plugins' },
    plugins: [{ name: 'ap-orchard-demo', source: 'ap-orchard-demo', description: 'Local orchard demo for bundled MCP extensions' }]
}, null, 2) + '\n')

// The desktop importer resolves HEAD even for a folder selected on this Mac.
const git = (...args) => execFileSync('git', ['-C', root, ...args])
git('init', '-q', '-b', 'main')
git('add', '--all')
git('-c', 'user.name=Orchard test', '-c', 'user.email=orchard@example.invalid',
    '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Test scoped MCP bundles offline')
