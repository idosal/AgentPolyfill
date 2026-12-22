// The question in OpenCode's terminal, when the terminal shows the session the call is from. The question is shown
// a page at a time, every page before the choice to call: nothing of what is sent is out of sight.

import { Plugin } from '@opencode/plugin/tui';
import { pages } from '../../../tasks/core/src/pages.ts';
import { Dialog } from './rpc.ts';

/**
 * How much of the question one page shows. OpenCode 2.4.1's select dialog wraps its title at about 50 columns in
 * an 80-column terminal, and under the title it puts a search field and the two choices: a page longer than the
 * room left pushes the choices below the screen.
 */
export function pageSize(columns = 80, rows = 24): { columns: number; rows: number } {
    return { columns: Math.max(20, Math.min(48, columns - 32)), rows: Math.max(2, Math.min(8, rows - 16)) };
}

export default Plugin.define({
    id: 'mcp-files-opencode',
    setup(ctx) {
        const rpc = ctx.client.rpc(Dialog);
        const isCurrent = (sessionID: string) => {
            const route = ctx.ui.router.current();
            return route.type === 'session' && route.sessionID === sessionID;
        };
        return rpc.events.on('question', async (event) => {
            const { sessionID, ticket } = event.data as { sessionID: string; ticket: string };
            if (!isCurrent(sessionID)) return;
            const location = event.location ? { directory: event.location.directory } : undefined;
            try {
                const question = (await rpc.question({ sessionID, ticket }, { location, signal: AbortSignal.timeout(5000) })) as { title?: string; message?: string; proof?: string };
                if (!question.proof) return;
                let action: 'accept' | 'decline' | 'cancel' = 'cancel';
                if (question.title && question.message && isCurrent(sessionID)) {
                    // Paged again before each page: the window may have changed size.
                    let left = question.message;
                    for (let index = 0; left; index++) {
                        const size = pageSize(process.stdout.columns, process.stdout.rows);
                        const [text, ...more] = pages(left, size.columns, size.rows);
                        const last = !more.length;
                        left = more.join('\n');
                        const choice = await ctx.ui.dialog.select({
                            title: `${question.title}${index || !last ? ` (part ${index + 1}${last ? ', the last' : ''})` : ''}\n${text}`,
                            options: [
                                { title: 'Do not call it', value: false },
                                { title: last ? 'Approve this file call' : 'Show the rest', value: true }
                            ]
                        });
                        if (!isCurrent(sessionID) || choice === undefined) break;
                        if (!choice) {
                            action = 'decline';
                            break;
                        }
                        if (last) action = 'accept';
                    }
                }
                await rpc.reply({ sessionID, ticket, proof: question.proof, action }, { location, signal: AbortSignal.timeout(5000) });
            } catch {
                // The server lets an unanswered question lapse. Nothing is approved when the frontend can't reach it.
            }
        });
    }
});
