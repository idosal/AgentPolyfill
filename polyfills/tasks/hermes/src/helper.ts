import { Bridge } from '../../../../tools/hermes/shared/bridge.ts';
import { TaskApp, type Identity } from '../../core/src/app.ts';
import { singleTextField } from '../../core/src/text-field.ts';
import { formatText, misfit, supportsForm, validateFormAnswer } from '../../core/src/forms.ts';
import type { FormAnswer } from '../../core/src/host.ts';
import { mergeServerTables, type ServerTable } from '../../core/src/upstream.ts';
import { secrets } from '../../core/src/untrusted.ts';

declare const BUNDLED_TASKS: boolean;
let app: TaskApp | undefined;
let thread = '';
let table: ServerTable = { servers: {}, skipped: {} };
const bridge = new Bridge(async (method, params) => {
    if (method === 'initialize' && !app) {
        thread = String(params.thread);
        table = BUNDLED_TASKS
            ? mergeServerTables(params.members as { owner: string; table: ServerTable }[]).table
            : params.table as ServerTable;
        for (const server of Object.values(table.servers)) {
            if ('url' in server) {
                const u = new URL(server.url);
                secrets.add(u.username, u.password, ...u.searchParams.values(), ...Object.values(server.headers ?? {}));
            } else secrets.add(...Object.values(server.env ?? {}));
        }
        app = new TaskApp({
            base: String(params.base), host: 'Hermes', requireOwner: true, table,
            ...(BUNDLED_TASKS ? { identity: {
                displayName: String(params.command), toolNames: params.toolNames as Identity['toolNames'], storeBase: String(params.base)
            } } : {}),
            clientInfo: { name: BUNDLED_TASKS ? String(params.command) : 'mcp-tasks-hermes', version: '0.2.2' },
            holdsSecret: value => secrets.holds(value),
            serverAllowed: (name, cfg) => table.servers[name] === cfg,
            wake: async (target, text) => target === thread && await bridge.request('wake', { text }) === true
                ? { ok: true, resumed: true } : { ok: false, why: 'Hermes could not reach this session.' }
        });
        // A bundled session helper claims only its own thread in the group's shared store.
        if (!BUNDLED_TASKS) app.resumeAll();
        app.noteTurn(thread, { visible: true, userStarted: true, busy: params.busy === true });
        return {};
    }
    if (method === 'turn' && app) {
        app.noteTurn(thread, { busy: params.busy === true });
        return {};
    }
    if (method !== 'call' || !app) throw Error('Unexpected Hermes Tasks request');
    app.noteTurn(thread, { visible: true, userStarted: true });
    const signal = AbortSignal.timeout(120000);
    const answer = await app.call(String(params.tool), params.args as Record<string, unknown>, {
        meta: {}, revision: '2026-07-28', signal,
        async ask(message, schema, kind, original) {
            const requested = original ?? schema;
            if (secrets.holds(message) || (kind === 'input' && !supportsForm(requested))) {
                return { unavailable: 'This question cannot be shown safely.' };
            }
            const textField = kind === 'input' ? singleTextField(requested) : undefined;
            const textFormat = textField && formatText((requested.properties as Record<string, unknown>)[textField]);
            const reply = await bridge.request('ask', { id: params.id, kind, message, schema, textField, textFormat }, 115000) as FormAnswer;
            if (kind === 'input' && 'action' in reply && reply.action === 'accept') {
                if (secrets.holds(reply.content)) return { unavailable: 'the answer contained a configured secret' };
                if (!validateFormAnswer(reply.content, requested)) return { unavailable: misfit(reply.content, requested) };
            }
            return reply;
        }
    }, thread);
    if (!signal.aborted) answer.delivered?.();
    return answer;
});
bridge.onClose = () => { void app?.stop().finally(() => process.exit(0)); };
