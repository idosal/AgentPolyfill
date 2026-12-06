import { join } from 'node:path';
import type { Member } from './bundle-kit/bundle.ts';
import { toolPrefix } from './words.ts';
import { eventsFamily } from './events-family.ts';
import * as kit from './bundle-kit/bundle.ts';

export const installedMembers = kit.installedMembers.bind(undefined, eventsFamily);
export const inventory = kit.inventory.bind(undefined, eventsFamily);
export { allocate, type Member } from './bundle-kit/bundle.ts';

export function environmentFor(owner: Member, home: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
    return ownerEnvironment(owner.owner, join(env.MCP_EVENTS_STATE || home, eventsFamily.names.state, owner.key), env);
}

export function ownerEnvironment(owner: string, stateFolder: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
    const prefix = toolPrefix(owner).toUpperCase().replaceAll('-', '_');
    return {
        ...env,
        MCP_EVENTS_CONFIG: undefined,
        MCP_EVENTS_STATE: stateFolder,
        MCP_EVENTS_PUBLIC_URL: env[prefix + 'PUBLIC_URL'] ?? env.MCP_EVENTS_PUBLIC_URL,
        MCP_EVENTS_RECEIVER_PORT: env[prefix + 'RECEIVER_PORT'] ?? env.MCP_EVENTS_RECEIVER_PORT
    };
}
