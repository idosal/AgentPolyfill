import { createOpenCodeBundle, defineFamily } from '../../../events/opencode/src/bundle-kit/index.ts';

export const family = defineFamily({
    id: 'skills', key: 'skills', label: 'Skills', full: 'mcp-skills',
    off: 'MCP_SKILLS_DISABLED', offAliases: ['MCP_SKILLS_OFF'], marker: 'mcp-skills-opencode', askDefault: false,
    names: { copy: 'vendor/skills', state: 'mcp-skills/bundled', choices: 'choices', owners: 'owners' }
});

export const kitFor = (moduleUrl: string) => createOpenCodeBundle(family, {
    moduleUrl, resume: () => true,
    explain: owner => `OpenCode can then list skills from ${owner}'s servers and ask before loading one.`
});
