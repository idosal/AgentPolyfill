import { randomUUID } from 'node:crypto';
import type { Plugin } from '@opencode/plugin';
import type { AskForm } from '../../core/src/host.ts';
import { supportsForm, validateFormAnswer } from '../../core/src/forms.ts';
import { exact, secrets } from '../../core/src/untrusted.ts';
import { Dialog } from './rpc.ts';
import { ownerDialog } from './tasks-family.ts';

type Reply = { action: 'accept' | 'decline' | 'cancel'; value?: string };
type Question = {
    ticket: string; title: string; message: string; input: boolean; proof?: string;
    finish(reply: Reply): void;
};

export async function dialogs(ctx: Plugin.Context, owner: string) {
    const pending = new Map<string, Question>();
    const rpc = await ctx.rpc.register(ownerDialog(owner, Dialog), {
        async pending(raw) {
            const { sessionID } = raw as { sessionID: string };
            const q = pending.get(sessionID);
            return q && !q.proof ? { ticket: q.ticket } : {};
        },
        async question(raw) {
            const { sessionID, ticket } = raw as { sessionID: string; ticket: string };
            const q = pending.get(sessionID);
            if (!q || q.ticket !== ticket || q.proof) return {};
            q.proof = randomUUID();
            return { title: q.title, message: q.message, input: q.input, proof: q.proof };
        },
        async reply(raw) {
            const answer = raw as Reply & { sessionID: string; ticket: string; proof: string };
            const q = pending.get(answer.sessionID);
            if (q?.proof && q.proof === answer.proof && q.ticket === answer.ticket) q.finish(answer);
            return {};
        }
    });

    const ask = (session: string, signal: AbortSignal): AskForm => async (message, schema, kind, original) => {
        if (signal.aborted) return { action: 'cancel' };
        if (pending.has(session)) return { unavailable: 'a Tasks question is already open for this session' };
        const input = kind === 'input';
        const requested = original ?? schema;
        if (input && !supportsForm(requested)) return { unavailable: 'OpenCode cannot show this form safely' };
        if (input) message += '\n\nEnter a JSON object with these fields:\n' + exact(JSON.stringify(schema, null, 2)).text;
        if (message.length > 7200 || secrets.holds(message)) return { unavailable: 'the complete question cannot be shown' };
        const ticket = randomUUID();
        const title = kind === 'start' ? 'Start MCP task' : 'MCP task input';
        const reply = await new Promise<Reply>(resolve => {
            const cancel = () => finish({ action: 'cancel' });
            const finish = (answer: Reply) => {
                clearTimeout(timeout);
                signal.removeEventListener('abort', cancel);
                if (pending.get(session)?.ticket === ticket) pending.delete(session);
                resolve(answer);
            };
            const timeout = setTimeout(cancel, 90_000);
            signal.addEventListener('abort', cancel, { once: true });
            pending.set(session, { ticket, title, message, input, finish });
            void rpc.events.emit('question', { sessionID: session, ticket }).catch(cancel);
        });
        if (reply.action !== 'accept') return { action: reply.action };
        if (!input) return { action: 'accept', content: { decision: kind === 'start' ? 'start' : 'accept' } };
        let value: unknown;
        try { if (reply.value && reply.value.length <= 6000) value = JSON.parse(reply.value); } catch { /* An invalid answer is refused. */ }
        const content = validateFormAnswer(value, requested);
        return content ? { action: 'accept', content } : { unavailable: 'the answer did not match the requested form' };
    };
    return { ask, async stop() {
        for (const q of pending.values()) q.finish({ action: 'cancel' });
        await rpc.dispose();
    } };
}
