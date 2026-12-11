import { events } from '../mod/hooks/family.js';
import { createClaimStore } from './kit/claim-store.ts';

export { hash, json, birth, live, remove } from './kit/claim-store.ts';
export const { pid, config, dir, key, pathFor, locked, publish, hasClaim, acquire, attach, claimDirect } = createClaimStore(events);
