import type { Plugin } from '@opencode/plugin/tui';
import type { Rpc } from '@opencode/plugin/rpc';
import type { Terminal, TuiContext } from '../../../events/opencode/src/bundle-kit/index.ts';
import { copyVersion, off } from '../../../events/opencode/src/bundle-kit/settings.ts';
import { family, kitFor, optionsFor, ownerDialog } from './tasks-family.ts';
import taskTerminal from './tui.ts';

const kit = kitFor(import.meta.url);

export function withTasksTerminal(previous: Terminal | undefined, owner: string) {
    const control = kit.withTerminal(previous, owner);
    return {
        ...control,
        async setup(ctx: TuiContext) {
            const end = await control.setup(ctx);
            if (off(family, ctx.options) || !copyVersion(family, optionsFor(import.meta.url))) return end;
            // Bind the existing session-scoped, paged Tasks UI to this owner's dialog.
            const terminal = ctx as unknown as Plugin.Context;
            const rpc = Object.assign(
                <D extends Rpc.PortableDefinition>(definition: D) => terminal.client.rpc(ownerDialog(owner, definition)),
                { call: terminal.client.rpc.call }
            );
            try {
                const unsubscribe = await taskTerminal.setup({ ...terminal, client: { ...terminal.client, rpc } });
                return async () => {
                    try { await unsubscribe?.(); } finally { if (typeof end === 'function') await end(); }
                };
            } catch (error) {
                if (typeof end === 'function') await end();
                throw error;
            }
        }
    };
}
