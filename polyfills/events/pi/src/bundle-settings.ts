import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { bundleSettings as settings, choose as select } from './bundle-kit/choices.ts';
import { eventsChoice, eventsFamily } from './events-family.ts';

export { saved } from './bundle-kit/choices.ts';

export function bundleSettings(folder: string) {
    return settings(eventsFamily, folder);
}

export function choose(file: string, name: string, ctx: ExtensionContext, lifetime: AbortSignal, change = false): Promise<void> {
    return select(eventsChoice, file, name, ctx, lifetime, change);
}
