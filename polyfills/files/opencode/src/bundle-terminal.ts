import type { Plugin } from '@opencode/plugin/tui';
import type { Rpc } from '@opencode/plugin/rpc';
import type { Terminal, TuiContext } from '../../../events/opencode/src/bundle-kit/index.ts';
import { off, copyVersion } from '../../../events/opencode/src/bundle-kit/settings.ts';
import { family, kitFor, optionsFor, ownerDialog } from './files-family.ts';
import transferTerminal from './tui.ts';

const moduleUrl = import.meta.url;
const kit = kitFor(moduleUrl);

export function withFilesTerminal(previous: Terminal | undefined, owner: string) {
    const control = kit.withTerminal(previous, owner);
    return {
        ...control,
        async setup(ctx: TuiContext) {
            const end = await control.setup(ctx);
            if (off(family, ctx.options) || !copyVersion(family, optionsFor(moduleUrl))) return end;
            // The same paged, session-bound transfer dialog listens on this owner's RPC channel.
            const terminal = ctx as unknown as Plugin.Context;
            const rpc = Object.assign(
                <D extends Rpc.PortableDefinition>(definition: D) => terminal.client.rpc(ownerDialog(owner, definition)),
                { call: terminal.client.rpc.call }
            );
            let unsubscribe;
            try {
                unsubscribe = await transferTerminal.setup({ ...terminal, client: { ...terminal.client, rpc } });
            } catch (error) {
                if (typeof end === 'function') await end();
                throw error;
            }
            return async () => {
                try { await unsubscribe?.(); } finally { if (typeof end === 'function') await end(); }
            };
        }
    };
}
