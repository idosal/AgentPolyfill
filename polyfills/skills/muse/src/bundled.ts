import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineFamily, museHost, runMuseBundle } from '../../../events/muse/src/bundle-host.ts';
import { inventory } from '../../../events/muse/src/bundle-kit/inventory.ts';
import { version } from '../plugin/.muse-plugin/plugin.json';
import { reapCatalogs } from './bundle-stubs.ts';
import { skillsHook } from './bundle-hooks.ts';
import { skillsService, tools } from './bundle-reader.ts';

// Muse recognizes the launcher basename. The adjacent release marker identifies its family and version.
const family = defineFamily({
    id: 'skills', key: 'skills', label: 'Skills', full: 'mcp-skill-reference',
    off: 'MCP_SKILLS_DISABLED', offAliases: ['MCP_SKILLS_OFF'], marker: 'mcp-skills-muse', askDefault: false,
    names: { copy: 'lib/skills', data: 'mcp-skill-reference', claims: 'skills-claims' }
});
const release = JSON.parse(readFileSync(new URL('./version.json', import.meta.url), 'utf8'));
if (release.name !== family.marker || release.version !== version) throw Error('Invalid Muse Skills version marker.');
const launcher = { ...family, marker: 'skills-bundle.mjs' };
const options = {
    version, executable: fileURLToPath(import.meta.url),
    description: (owner: string) => `Muse can list guides from ${owner}'s servers and ask before reading one.`,
    hooks: { open: { event: 'PostToolUse' } }
};
if (process.argv.length === 3 && process.argv[2] === '--skills=' + version) {
    try { reapCatalogs(family.names.data!); }
    catch { /* An unreadable former catalog grants no publisher access. */ }
}
await runMuseBundle(launcher, {
    ...options, tools,
    async hook(event, input, session, members) {
        try { return skillsHook(event, input, session, members); }
        catch { /* An unavailable catalog cannot authorize a native read or interrupt the user's turn. */ }
    },
    serve(scopes, session, relinquish) {
        // Check the host's approved definitions again before contacting a publisher or using an approval.
        function current() {
            try {
                const view = inventory({ family: launcher, options }, museHost, process.env, options.executable);
                return new Map(view?.members.filter(m => m.permitted && (m === view.self || (m.combine && view.self.combine)))
                    .map(m => [m.owner, m.table.servers]));
            } catch { return new Map(); }
        }
        return skillsService(scopes, session, options.version, current, relinquish);
    }
});
