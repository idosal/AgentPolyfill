import { defineFamily } from '../../../events/core/src/bundle/family.ts';

export const skillsFamily = defineFamily({
    id: 'skills', key: 'skills', label: 'Skills', full: 'mcp-skills',
    off: 'MCP_SKILLS_DISABLED', offAliases: ['MCP_SKILLS_OFF'], marker: 'mcp-skills-pi', askDefault: false,
    names: { copy: 'vendor/skills', choices: 'mcp-skills-choices', state: 'mcp-skills/bundled' },
});
