import { basename, join } from 'node:path';
import { savedSettings } from './bundle-kit/settings.ts';
import { eventsFamily } from './events-family.ts';

export const settingsKeys = ['OFF', 'PRE_STANDARD', 'SERVERS', 'SKIP', 'PLUGINS', 'CONFIG', 'BATCH_MS', 'WAKE_GAP_S', 'WAKES_PER_HOUR', 'MIN_POLL_MS', 'CONNECT_TIMEOUT_MS', 'RELAY', 'RELAY_URL', 'RELAY_ACCESS_KEY', 'RELAY_FILE', 'PUBLIC_URL', 'RECEIVER_PORT'].map(k => `MCP_EVENTS_${k}`);

export const settingsDefaults = (base: string) => ({ MCP_EVENTS_RELAY_FILE: join(base, 'relay.json') });

/** Shared by the server, hooks and sidecar. No host configuration is written. */
export function settings(base: string, env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
    return savedSettings(join(base, basename(eventsFamily.names.settings)), eventsFamily, settingsKeys, env, settingsDefaults(base));
}

export const milliseconds = (v: string | undefined, fallback: number) => {
    const n = Number(v);
    return v?.trim() && Number.isFinite(n) && n >= 0 ? Math.min(n, 2 ** 31 - 1) : fallback;
};
