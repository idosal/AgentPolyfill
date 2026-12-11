import { type Family } from '../../../core/src/bundle/family.ts';
import { serverKit } from './server.ts';
import type { BundleOptions } from './settings.ts';
import { offer, withTerminal, type Select, type Terminal } from './terminal.ts';

export { defineFamily, type Family } from '../../../core/src/bundle/family.ts';
export type { BundleOptions } from './settings.ts';
export type { BundleSurface, OwnerScope, RuntimeScope, Runtime } from './scope.ts';
export type { Plugin, Context, ToolCallContext, ToolResult } from './opencode.ts';
export type { Terminal, TuiContext } from './terminal.ts';

export function createOpenCodeBundle(family: Family, options: BundleOptions) {
    for (const role of ['copy', 'state', 'owners', 'choices']) {
        if (!family.names[role]) throw Error(`Missing OpenCode family folder: ${role}.`);
    }
    return {
        ...serverKit(family, options),
        withTerminal: (previous: Terminal | undefined, owner: string) => withTerminal(family, options, previous, owner),
        offer: (file: string, owner: string, select: Select, reverse = false, active = async () => true) =>
            offer(family, options, file, owner, select, reverse, active)
    };
}
