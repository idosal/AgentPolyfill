import { createOpenCodeBundle } from './bundle-kit/index.ts';
import { eventsFamily, eventsOptions } from './events-family.ts';

const kit = createOpenCodeBundle(eventsFamily, { ...eventsOptions, moduleUrl: import.meta.url });
export const withEventsTerminal = kit.withTerminal;
export const offer = kit.offer;
