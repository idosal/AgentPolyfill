import { eventsFamily } from './events-family.ts';
import * as kit from './bundle-kit/mounted-copies.ts';

export const rememberMount = kit.rememberMount.bind(undefined, eventsFamily);
export const mountedCopies = kit.mountedCopies.bind(undefined, eventsFamily);
