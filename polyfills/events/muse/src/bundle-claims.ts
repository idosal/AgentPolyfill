import { eventsFamily } from './bundle-family.ts';
import { bundleClaims as claims } from './bundle-kit/claims.ts';
import type { inventory } from './bundle-inventory.ts';

export function bundleClaims(view: NonNullable<ReturnType<typeof inventory>>) {
    return claims(eventsFamily.label, view);
}
