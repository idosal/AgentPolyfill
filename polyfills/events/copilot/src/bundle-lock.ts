import { eventsFamily } from './events-family.ts';
import * as kit from './bundle-kit/bundle-lock.ts';

export const sharedClaims = kit.sharedClaims.bind(undefined, eventsFamily);
export const localLock = kit.localLock.bind(undefined, eventsFamily);
export const lockAction = kit.lockAction.bind(undefined, eventsFamily);
