import { defineFamily } from '../../core/src/bundle/family.ts';

export const eventsFamily = defineFamily({
    id: 'events', key: 'events', label: 'Events', full: 'mcp-events', off: 'MCP_EVENTS_OFF',
    marker: 'events', askDefault: false,
    names: {
        copy: 'lib/events', state: 'bundled-events', claims: 'events-claims', locks: 'events-locks',
        start: 'events-start', choices: 'events-choices', notices: 'events-notices', mounts: 'events-mounts', wake: 'events-wake'
    }
});
