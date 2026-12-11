import { eventsCopy } from './bundle-family.ts';
import { museHost } from './bundle-host.ts';
import { inventory as discover } from './bundle-kit/inventory.ts';
import type { Member } from './bundle-kit/types.ts';

export type { Member };
type View = { self: Member; members: Member[]; session: string; readonly interactive: boolean; directory: string };

export function inventory(env: NodeJS.ProcessEnv, executable: string): View | undefined {
    return discover(eventsCopy, museHost, env, executable);
}
