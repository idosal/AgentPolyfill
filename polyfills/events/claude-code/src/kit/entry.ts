import type { Family } from '../../mod/hooks/kit/policy.js';
import type { BundleLayout } from '../../mod/hooks/kit/layout.ts';
import { claimsCli } from './claims-cli.ts';
import { allocate } from './claims.ts';
import { createClaimStore } from './claim-store.ts';

/** Entry for the family's dist/claims.js process. Reads one Claude request on stdin. */
export async function runClaims(family: Family, layout: BundleLayout): Promise<void> {
    await claimsCli(family, async () => console.log(JSON.stringify(await allocate(family, layout))));
}

export async function attachWorker(family: Family, owner: string, holder: string, instance: string): Promise<void> {
    await createClaimStore(family).attach(owner, holder, instance);
}
