// The question in OpenCode Desktop (its experimental GUI plugin entry point), in a focused window that shows the
// session the call is from.

import { createKeyed, Plugin } from '@opencode/plugin/gui';
import { onCleanup } from 'solid-js';
import { literalBlock } from '../../core/src/markup.ts';
import { Dialog } from './rpc.ts';

export default Plugin.define({
    setup(ctx) {
        createKeyed(
            () => ctx.sessions.current(),
            (session) => {
                const rpc = session.server.client.rpc(Dialog);
                const current = () => ctx.sessions.current()?.visit === session.visit && document.hasFocus();
                const show = async (ticket: string) => {
                    if (!current()) return;
                    const sessionID = session.id;
                    const options = () => ({ location: { directory: session.directory }, signal: AbortSignal.timeout(5000) });
                    const question = (await rpc.question({ sessionID, ticket }, options())) as Partial<{ proof: string; title: string; message: string }>;
                    if (!question.proof) return;
                    let action: 'cancel' | 'accept' | 'decline' = 'cancel';
                    try {
                        if (!question.title || !question.message || !current()) return;
                        const yes = await ctx.dialogs.confirm({ title: question.title, description: literalBlock(question.message), confirm: 'Approve this file call', cancel: 'Do not call it', danger: true });
                        if (current()) action = yes ? 'accept' : 'decline';
                    } finally {
                        await rpc.reply({ sessionID, ticket, proof: question.proof, action }, options());
                    }
                };
                onCleanup(
                    rpc.events.on('question', async (event) => {
                        if (event.data.sessionID === session.id && typeof event.data.ticket === 'string' && event.location?.directory === session.directory) await show(event.data.ticket);
                    })
                );
                // A window that comes into focus, or a session that opens, after the question was announced.
                const check = async () => {
                    if (!current()) return;
                    const result = (await rpc.pending({ sessionID: session.id }, { location: { directory: session.directory }, signal: AbortSignal.timeout(5000) })) as { ticket?: string };
                    if (result.ticket) await show(result.ticket);
                };
                const refresh = () => void check().catch(() => {});
                window.addEventListener('focus', refresh);
                onCleanup(() => window.removeEventListener('focus', refresh));
                refresh();
            }
        );
    }
});
