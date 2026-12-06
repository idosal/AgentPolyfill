import { createBundleKit, defineFamily } from './bundle-kit/index.ts';
import { findCodex } from './waker.ts';

export const eventsFamily = defineFamily({
    id: 'events', key: 'events', label: 'Events', full: 'mcp-events', off: 'MCP_EVENTS_OFF',
    marker: 'mcp-events-codex', askDefault: false,
    names: { choices: 'bundled-events', claims: 'events-claims' }
});

export const eventsLauncherEnv = ['MCP_EVENTS_CODEX_BIN', 'MCP_EVENTS_CODEX_REMOTE'] as const;
export const eventsBundle = createBundleKit(eventsFamily, {
    findCodex, launcherEnv: eventsLauncherEnv, directChoiceVersion: '0.4.4'
});
