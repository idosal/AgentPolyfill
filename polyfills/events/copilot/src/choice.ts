import { eventsFamily } from './events-family.ts';
import * as kit from './bundle-kit/choice.ts';

export const choice = kit.choice.bind(undefined, eventsFamily);
export const saveChoice = kit.saveChoice.bind(undefined, eventsFamily);
export const firstUnavailableNotice = kit.firstUnavailableNotice.bind(undefined, eventsFamily);
export const changeChoice = kit.changeChoice.bind(undefined, eventsFamily);
export { ownerKey, terminalOpen } from './bundle-kit/choice.ts';
