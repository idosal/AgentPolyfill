import { defineFamily } from '../../core/src/bundle/family.ts';
import type { Copy } from './bundle-kit/types.ts';
import { isSelf } from './muse.ts';
import { VERSION } from './version.ts';

export const eventsFamily = defineFamily({
    id: 'events', key: 'events', label: 'Events', full: 'mcp-event-monitor', off: 'MCP_EVENTS_OFF',
    marker: 'events-bundle.mjs', askDefault: false,
    names: { copy: 'lib/events', data: 'mcp-events', claims: 'events-claims' }
});

export const eventsCopy: Copy = {
    family: eventsFamily,
    options: {
        version: VERSION,
        decline: 'not now for',
        description: (owner, on) => `${owner}'s servers can ${on ? '' : 'then '}notify Muse Code (for example when a job finishes). An idle alert needs Muse’s monitor and permission to use shell tools.`,
        hooks: { question: { event: 'PostToolUse', tool: 'read_notice' }, stop: { event: 'Stop' }, failure: { event: 'PostToolUseFailure' } },
        skipSetting: 'MCP_EVENTS_SKIP', isSelf
    }
};
