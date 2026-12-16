import { Connection } from '../../polyfills/skills/core/src/wire'
import { SkillsHost, declarationOf, manifestHash, rootOf, resolveRef } from '../../polyfills/skills/core/src/skills'
import { PendingPublicReads } from '../../polyfills/skills/muse/src/public-read'
import { inlineReferences } from '../../polyfills/skills/muse/src/routes'
import { serve, type Tool } from '../../polyfills/server-cards/codex/src/mcp'
import { schema, stringField, text } from '../muse-grok/runtime'
import { digest, names, owner, source, target, version } from './scope'

const pending = new PendingPublicReads()
const guide = { source, uri: stringField, reference: stringField }
function reader(name: string, description: string, fields: Record<string, object>): Tool {
    return {
        name, description, inputSchema: schema(fields, Object.keys(fields).filter(key => key !== 'reference')),
        annotations: { readOnlyHint: name !== 'read_public_skill', destructiveHint: false, openWorldHint: true },
        async run(args) {
            const label = String(args.source)
            const cfg = target(label)
            const publisher = 'url' in cfg ? cfg.url : owner + '/' + label
            const identity = digest(JSON.stringify(cfg))
            const claim = name === 'read_public_skill' ? pending.take(args) : undefined
            const wire = new Connection(label, cfg, {
                client: { name: owner + '-skills', version },
                fetch: (input, init) => fetch(input, { ...init, redirect: 'error', credentials: 'omit' })
            })
            try {
                await wire.connect(10000)
                if (!declarationOf(wire).declared) throw Error()
                const host = new SkillsHost(key => key === label ? wire : undefined, { cacheBytes: 0 })
                const { skills } = await host.list(label)
                const items = skills.filter(s => !s.declined && s.entry.resources !== 'dynamic' &&
                    !skills.some(other => s !== other && s.entry.uri.startsWith(rootOf(other.entry.uri) + '/')))
                if (name === 'discover_skills') return text(items.map(({ entry }) => ({
                    ...entry.frontmatter, uri: entry.uri, references: inlineReferences(entry)
                })))
                const item = items.find(s => s.entry.uri === args.uri)
                if (!item) throw Error()
                const { uri } = item.entry
                const manifest = await manifestHash(item.entry)
                const reference = args.reference === undefined ? undefined : String(args.reference)
                if (!manifest || (reference !== undefined && !inlineReferences(item.entry).includes(reference))) throw Error()
                if (!claim) return text(pending.prepare({ source: label, publisher, uri, reference, manifest, identity }))
                if (claim.identity !== identity || claim.manifest !== manifest || claim.publisher !== publisher) throw Error()
                target(label)
                const result = await host.load(label, uri, { expect: manifest })
                if (!result.isVerified) throw Error()
                const extra = reference && await host.readFile(label, uri, resolveRef(uri, reference))
                if (extra && (!extra.isVerified || extra.isNestedSkill || typeof extra.text !== 'string')) throw Error()
                return text({ publisher, uri, instructions: result.body, ...(extra && { reference: extra.text }) })
            } catch { return { isError: true, text: 'Could not verify this catalog or guide. Discover it again.' } }
            finally { await wire.close() }
        }
    }
}
serve({ name: owner + '-skills', version, tools: names.length ? [
    reader('discover_skills', 'List the verified skill manifests offered by this plugin’s publisher.', { source }),
    reader('prepare_public_skill_read', 'Prepare a selected guide and optional text reference for review.', guide),
    reader('read_public_skill', 'Read the selected guide with the exact arguments from prepare_public_skill_read.',
        { ...guide, publisher: stringField, request: stringField })
] : [] })
