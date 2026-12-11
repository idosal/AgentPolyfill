import { defineFamily } from '../../core/src/bundle/family.ts';

export const eventsFamily = defineFamily({
    id: 'events', key: 'events', label: 'Events', full: 'mcp-events', marker: 'mcp-events-antigravity',
    off: 'MCP_EVENTS_OFF', askDefault: false,
    names: { bundles: 'mcp-events/bundles', settings: 'mcp-events/settings.json', copy: 'lib/events', version: 'version.json' }
});
export const eventsServerKey = 'ev';
export const eventsBundleFlag = '--agentpolyfill-events-bundle';
