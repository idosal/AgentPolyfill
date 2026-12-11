import { defineFamily } from '../../core/src/bundle/family.ts';
import { VERSION } from './version.ts';

export const eventsFamily = defineFamily({
    id: 'events', key: 'events', label: 'Events', full: 'mcp-events',
    off: 'MCP_EVENTS_OFF', marker: 'mcp-events-opencode', askDefault: false,
    names: { copy: 'vendor/events', state: 'mcp-events', choices: 'choices', owners: 'owners' }
});

export const eventsOptions = {
    stateEnv: 'MCP_EVENTS_STATE',
    release: { name: eventsFamily.marker, version: VERSION },
    explain: (owner: string) => `${owner}'s servers can then notify OpenCode (for example when a job finishes), and OpenCode starts a turn in this session when they do.`
};
