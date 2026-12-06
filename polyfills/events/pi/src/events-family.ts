import { defineFamily } from '../../core/src/bundle/family.ts';

export const eventsFamily = defineFamily({
    id: 'events', key: 'events', label: 'Events', full: 'mcp-events', off: 'MCP_EVENTS_OFF',
    marker: 'mcp-events-pi', askDefault: false,
    names: { copy: 'vendor/events', choices: 'mcp-events-choices', state: 'mcp-events/bundled' },
});

export const eventsChoice = {
    family: eventsFamily,
    explain: (owner: string) => `${owner}'s servers can then notify Pi (for example when a job finishes), and Pi starts a turn in this session when they do.`,
};
