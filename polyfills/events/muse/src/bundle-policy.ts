import { eventsCopy } from './bundle-family.ts';
import * as policy from './bundle-kit/policy.ts';

export { claimOwners, choicePermits } from './bundle-kit/policy.ts';
export const bundlePolicy = policy.bundlePolicy.bind(null, eventsCopy);
export const choiceNotice = policy.choiceNotice.bind(null, eventsCopy);
export const helpNotice = policy.helpNotice.bind(null, eventsCopy);
export const bundleChoice = policy.bundleChoice.bind(null, eventsCopy);
