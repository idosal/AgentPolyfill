import { defineFamily } from '../../../events/pi/src/bundle-kit/index.ts';

export const appsFamily = defineFamily({
    id: 'apps', key: 'apps', label: 'Apps', full: 'agentpolyfill-pi-apps',
    off: 'MCP_APPS_OFF', marker: 'mcp-apps-pi', askDefault: false,
    names: { copy: 'vendor/apps', choices: 'agentpolyfill-pi-apps-choices', state: 'agentpolyfill-pi-apps/bundled' },
});
