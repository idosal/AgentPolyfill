// The Desktop entry (plugin/gui.cjs) with stand-ins for Desktop's modules: it answers only for the session it
// shows, in a focused window, and nothing but a yes in its dialog is a yes.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

test('Desktop asks only for the session it shows, in a focused window, and a no or a switch is not a yes', async () => {
    const events = new Map<string, (event: unknown) => Promise<void>>();
    const answers: Record<string, unknown>[] = [];
    const shown: { title: string; description: string; confirm: string; cancel: string }[] = [];
    let focused = true;
    let approve = false;
    let switchWhileOpen = false;
    let pendingTicket: string | undefined;
    const rpc = {
        events: { on(name: string, handler: (event: unknown) => Promise<void>) { events.set(name, handler); return () => events.delete(name); } },
        async pending() { return pendingTicket ? { ticket: pendingTicket } : {}; },
        async question() { return { title: 'Save files from an MCP server', message: 'Call export_orders with ||draft||, **stars**, [x](y) and ```', proof: 'one-use' }; },
        async reply(answer: Record<string, unknown>) { answers.push(answer); }
    };
    let current = { id: 'a', visit: {}, directory: '/p', server: { client: { rpc: () => rpc } } };
    const listeners = new Map<string, () => void>();
    const module = { exports: {} as { default?: { setup(ctx: unknown): void } } };
    const shim = { Plugin: { define: (d: unknown) => d }, Rpc: { define: (d: unknown) => d }, createKeyed: (read: () => unknown, listen: (d: unknown) => void) => listen(read()), onCleanup() {} };
    runInNewContext(readFileSync(new URL('../plugin/gui.cjs', import.meta.url), 'utf8'), {
        module, exports: module.exports, require: () => shim, AbortSignal,
        document: { hasFocus: () => focused },
        window: { addEventListener(name: string, f: () => void) { listeners.set(name, f); }, removeEventListener() {} }
    });
    module.exports.default!.setup({
        sessions: { current: () => current },
        dialogs: {
            confirm: async (q: (typeof shown)[number]) => {
                shown.push(q);
                if (switchWhileOpen) current = { ...current, visit: {} };
                return approve;
            }
        }
    });
    const send = (sessionID: string, directory = '/p') => events.get('question')!({ data: { sessionID, ticket: 'ticket' }, location: { directory } });
    await send('b');
    await send('a', '/other');
    focused = false;
    await send('a');
    assert.equal(answers.length, 0, 'another session, another folder, or a window out of focus is not asked');
    focused = true;
    await send('a');
    approve = true;
    await send('a');
    // A window that comes into focus takes a question that was announced while it wasn't.
    pendingTicket = 'later';
    listeners.get('focus')!();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(answers.at(-1)?.ticket, 'later');
    pendingTicket = undefined;
    switchWhileOpen = true;
    await send('a');
    assert.deepEqual(answers.map((x) => x.action), ['decline', 'accept', 'accept', 'cancel']);
    assert.deepEqual(JSON.parse(JSON.stringify(shown[0])), { title: 'Save files from an MCP server', description: '````\nCall export_orders with ||draft||, **stars**, [x](y) and ```\n````', confirm: 'Approve this file call', cancel: 'Do not call it', danger: true } as never);
});
