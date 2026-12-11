import { createBundleKit } from './bundle-kit/index.ts';
import { bundleHost } from './bundle-host.ts';
import { eventsBundleFlag, eventsFamily, eventsServerKey } from './events-family.ts';
import { settingsDefaults, settingsKeys } from './settings.ts';
import { TOOLS } from './words.ts';

const specs = TOOLS.map(t => ({
    ...t, inputSchema: {
        ...t.inputSchema, properties: {
            ...t.inputSchema.properties,
            plugin: { type: 'string', description: 'Declaring plugin. Supply it with an event or watch ID shared by several plugins.' }
        }
    }
}));

export const eventsBundle = createBundleKit({
    family: eventsFamily, flag: eventsBundleFlag, serverKey: eventsServerKey, tools: specs,
    pluginServers: true, settingsDefaults, settingsKeys, pluginsSwitch: 'MCP_EVENTS_PLUGINS',
    questionDetail: owner => `${owner}'s servers can then notify Antigravity (for example when a job finishes). The CLI shows them on your next turn. The App can start a turn when its wake sidecar is on.`,
    appDetail: owner => `${owner}'s servers can then notify Antigravity (for example when a job finishes). With its wake sidecar enabled, Antigravity starts a turn in this session when they do.`
}, bundleHost);
