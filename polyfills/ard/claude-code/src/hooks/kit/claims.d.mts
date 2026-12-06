import type { Family } from './policy.js';
import type { BundleLayout } from './layout.ts';
/** Entry for the family's dist/claims.js process. Reads one Claude request on stdin. */
export declare function runClaims(family: Family, layout: BundleLayout): Promise<void>;
export declare function attachWorker(family: Family, owner: string, holder: string, instance: string): Promise<void>;
