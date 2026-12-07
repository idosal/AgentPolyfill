import { eventsBundle } from './events-bundle.ts';
import { withPluginRelay } from '../../core/src/relay.ts';
export { claimOwners, ownerBase } from './bundle-kit/claims.ts';
export type { View } from './bundle-kit/view.ts';
export const { sharedClaims, copySettings, bundleView, choiceLocation } = eventsBundle;

export function receiverSettings(env: NodeJS.ProcessEnv, owner: string, copyFolder?: string): NodeJS.ProcessEnv {
    const settings = withPluginRelay(env, copyFolder, owner);
    const prefix = owner.toUpperCase().replaceAll('-', '_') + '_EVENTS_';
    for (const key of ['PUBLIC_URL', 'RECEIVER_PORT']) {
        if (env[prefix + key]) settings['MCP_EVENTS_' + key] = env[prefix + key];
    }
    return settings;
}
