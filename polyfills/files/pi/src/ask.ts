// The question before a call, in Pi's own dialog.

import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import type { AskForm } from '../../../tasks/core/src/host.ts';
import { secrets } from '../../../tasks/core/src/untrusted.ts';
import { pages } from '../../../tasks/core/src/pages.ts';

export { pages };

const YES = 'Approve this file call';
const NO = 'Do not call it';
const MORE = 'Show the rest';

export function askPi(ctx: ExtensionContext, signal?: AbortSignal): AskForm {
    return async (message, _schema, kind) => {
        const accept = kind === 'confirm' ? 'Save files' : YES;
        const decline = kind === 'confirm' ? 'Skip' : NO;
        if (!ctx.hasUI) return { unavailable: 'Pi has no one to ask in this mode (print or JSON)' };
        let left = secrets.scrub(message);
        for (;;) {
            // In the other modes, what shows the question is another program. Here, the rest of the dialog takes
            // ten lines, and the window may have changed since the last part.
            const { columns = 80, rows = 24 } = process.stdout;
            const tui = ctx.mode === 'tui';
            if (tui && (columns < 40 || rows < 16)) return { unavailable: 'the window is too small to show the question' };
            const [part, ...more] = tui ? pages(left, columns - 4, rows - 12) : [left];
            const choice = more.length ? MORE : accept;
            const picked = signal?.aborted ? undefined : await ctx.ui.select(more.length ? `${part}\n(more follows)` : part!, [decline, choice], { signal, blockedKind: 'permission' });
            if (signal?.aborted) return { unavailable: 'the call was cancelled' };
            if (picked !== choice) return { action: picked === decline ? 'decline' : 'cancel' };
            if (!more.length) return { action: 'accept', content: { decision: 'call' } };
            left = more.join('\n');
        }
    };
}
