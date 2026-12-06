import { eventsFamily } from './events-family.ts';
import { bundleSettings as settings, choicePath as choice } from './bundle-kit/settings.ts';

export { ownerKey, ownerLabel, readChoice } from './bundle-kit/settings.ts';
export const bundleSettings = (folder: string) => settings(eventsFamily, folder);
export const choicePath = (base: string, owner: string) => choice(eventsFamily, base, owner);
