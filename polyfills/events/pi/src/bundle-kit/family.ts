import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import type { Family } from '../../../core/src/bundle/family.ts';

import type { BundleContext, PiHost } from './host.ts';

export const inventoryChannel = (family: Family) => 'agentpolyfill.' + family.key + '.pi.inventory.v1';
export const fullChannel = (family: Family) => 'agentpolyfill.' + family.key + '.pi.full.v1';

export type FullArrival<C extends BundleContext = ExtensionContext> = { session?: { context: C; shutdown: AbortSignal; stopped: Promise<void> } };

export function announceFull<C extends BundleContext>(pi: PiHost<C>, family: Family): FullArrival<C> {
    pi.events.on(inventoryChannel(family), scan => { (scan as { full: boolean }).full = true; });
    const arrival: FullArrival<C> = {};
    pi.events.emit(fullChannel(family), arrival);
    return arrival;
}
