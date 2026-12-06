import { eventsFamily, eventsOptions } from './events-family.ts';
import { stateDir as state } from './bundle-kit/settings.ts';

export function stateDir(env: NodeJS.ProcessEnv = process.env): string {
    return state(eventsFamily, eventsOptions.stateEnv, env);
}
