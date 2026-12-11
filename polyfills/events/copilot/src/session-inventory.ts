import { eventsFamily } from './events-family.ts';
import * as kit from './bundle-kit/session-inventory.ts';

export const privateDirectory = kit.privateDirectory.bind(undefined, eventsFamily);
export const rendezvous = kit.rendezvous.bind(undefined, eventsFamily);
export const requestInventory = kit.requestInventory.bind(undefined, eventsFamily);
export { replyInventory } from './bundle-kit/session-inventory.ts';
