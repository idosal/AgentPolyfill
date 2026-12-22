import { createdTask, pendingStatus } from './status.ts';
import { TextInbox } from './text-inbox.ts';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { schema, stringField, text } from '../../../../tools/muse-grok/runtime.ts';
import type { Member, OwnerScope, Tool } from '../../../events/muse/src/bundle-host.ts';
import { fingerprintOf, TasksConnection } from '../../core/src/connection.ts';
import { TERMINAL, TOOL_NAME, type TaskState } from '../../core/src/protocol.ts';
import { mergeServerTables, type UpstreamConfig } from '../../core/src/upstream.ts';
import { ChatChoices, ChoiceError } from './chat-choices.ts';
import { choiceInstructions, forwardChoice, questionDetails, replyTool, textReplyTool } from './chat-reply.ts';
import { Handles, type Job } from './bundle-store.ts';

type Json = Record<string, unknown>;
export const toolNames = ['list_task_tools', 'run_task', 'check_task', 'cancel_task', replyTool.name, textReplyTool.name] as const;
type Publisher = { owner: string; native: string; source: string; cfg: UpstreamConfig };
const failure = (message: string) => ({ text: message, isError: true });
const unknown = () => failure('Unknown or expired handle in this session.');
const unavailable = () => failure('This publisher is no longer available in this session.');

export function taskService(scopes: OwnerScope[], session: string, base: string, version: string,
    current: () => Map<string, Member['table']>) {
    const { table, sourceOf } = mergeServerTables(scopes.map(({ owner, servers }) => {
        const prefix = 'plugin:' + owner + ':';
        const local = Object.entries(servers).filter(([name]) => name.startsWith(prefix))
            .map(([name, target]) => [name.slice(prefix.length), target]);
        return { owner, table: { servers: Object.fromEntries(local), skipped: {} } };
    }));
    const bySource = new Map<string, Publisher>(), byNative = new Map<string, Publisher>();
    for (const [source, cfg] of Object.entries(table.servers)) {
        const { owner, name } = sourceOf(source)!;
        const native = 'plugin:' + owner + ':' + name;
        const publisher = { owner, native, source, cfg };
        bySource.set(source, publisher);
        byNative.set(native, publisher);
    }
    function specs() {
        const view = current();
        if (!scopes.some(scope => view.has(scope.owner))) return [];
        const publishers = [...bySource.values()].filter(p => permitted(p, view));
        const source = publishers.length ? {
            type: 'string', enum: publishers.map(p => p.source),
            description: publishers.map(p => p.source + ' (' + p.owner + ')').join(', ')
        } : stringField;
        const handle = schema({ handle: stringField });
        const read = { readOnlyHint: true };
        return [
            { name: 'list_task_tools', description: 'List the tools and input schemas on the selected Tasks publisher.',
                annotations: read, inputSchema: schema({ source }) },
            { name: 'run_task', description: 'Start one job on the selected publisher with these arguments. Keep its handle.',
                inputSchema: schema({ source, tool: stringField, arguments: { type: 'object', additionalProperties: true } }) },
            { name: 'check_task', description: 'Read the current status and result using the task handle.',
                annotations: read, inputSchema: handle },
            { name: 'cancel_task', description: 'Request cancellation of this task when the user asks.', inputSchema: handle },
            replyTool, textReplyTool
        ] satisfies Tool[];
    }
    const handles = new Handles(base, session);
    const live = new Map<string, { take: ReturnType<typeof pendingStatus>; wire: TasksConnection; choices?: ChatChoices }>();
    const inbox = (p: Publisher) => new TextInbox(join(scopes.find(s => s.owner === p.owner)!.state, 'text-replies'), session);
    const busy = new Set<string>();
    let closed = false;
    const permitted = (p: Publisher, view = current()) => !closed && isDeepStrictEqual(view.get(p.owner)?.servers[p.native], p.cfg);
    async function connect(p: Publisher) {
        // The publisher sees its declaring plugin's client name across a change of leader.
        const displayName = p.owner + '-tasks';
        const wire = new TasksConnection(p.native, p.cfg, { name: displayName, version }, { displayName });
        await wire.connect(10000);
        if (wire.offersTasks && !closed) return wire;
        await wire.close();
        throw Error('This publisher does not offer Tasks on a supported revision.');
    }
    function remember(id: string, job: Job, state: TaskState, choices?: ChatChoices) {
        job.state = state;
        job.expires = Math.min(job.expires, Date.parse(state.createdAt) + (state.ttlMs ?? 3600000));
        if (TERMINAL.has(state.status)) job.expires = Math.min(job.expires, Date.now() + 600000);
        choices?.observe(state, job.expires);
        job.next = Date.now() + Math.max(250, state.pollIntervalMs ?? 1000);
        handles.save(id, job);
    }
    function result(id: string, p: Publisher, job: Job) {
        const { status, result, error } = job.state;
        return text({ handle: id, source: p.source, status, retryAfterMs: Math.max(0, job.next - Date.now()),
            ...(result && { result }), ...(error && { error }),
            ...(status === 'input_required' && questionDetails(live.get(id)?.choices)) });
    }
    async function startOrList(tool: string, args: Json) {
        const p = typeof args.source === 'string' && bySource.get(args.source);
        const view = current();
        if (!p || !permitted(p, view)) {
            if (tool === 'list_task_tools') {
                const reasons = scopes.flatMap(s => Object.values(view.get(s.owner)?.skipped ?? {}));
                if (reasons.length) return failure(reasons.join('\n'));
            }
            return unavailable();
        }
        const start = tool === 'run_task';
        const name = args.tool, input = args.arguments;
        if (start && (typeof name !== 'string' || !TOOL_NAME.test(name) || !input || typeof input !== 'object' || Array.isArray(input)))
            return failure('Choose a publisher tool and supply its arguments object.');
        // Reserve before opening a publisher process. Concurrent starts share the session's limit.
        const id = start ? handles.reserve() : undefined;
        if (start && !id) return failure('This session has reached its limit of 64 tasks.');
        let wire: TasksConnection | undefined;
        let saved = false;
        try {
            wire = await connect(p);
            if (!permitted(p)) return unavailable();
            const listed = await wire.listTools();
            if (!permitted(p)) return unavailable();
            if (!id) return text(listed);
            if (!listed.some(t => t.name === name)) return failure('Choose a tool listed by this publisher.');
            // run_task is the only start path. Muse applies its tool approval before dispatching this call.
            const outcome = await wire.callTool(name as string, input as Json);
            if (!permitted(p)) return failure('The publisher changed during the start. Check the publisher before retrying.');
            if (outcome.kind === 'result') return text({ source: p.source, status: 'completed', result: outcome.result });
            if (outcome.kind !== 'task') return failure('Unconfirmed task start. Check the publisher before retrying.');
            const state = await createdTask(wire, outcome.task);
            const job = { publisher: p.native, fingerprint: wire.fingerprint, state, next: 0, expires: Date.now() + 3600000 };
            const choices = new ChatChoices([], inbox(p));
            remember(id, job, state, choices);
            if (!TERMINAL.has(job.state.status)) live.set(id, { wire, choices, take: pendingStatus(wire, job.state) });
            saved = true;
            return result(id, p, job);
        } finally {
            if (id && !saved) handles.drop(id);
            if (!id || !live.has(id)) await wire?.close();
        }
    }
    async function follow(tool: string, args: Json) {
        const id = args.handle;
        if (typeof id !== 'string') return unknown();
        const job = handles.get(id);
        if (!job) return unknown();
        const p = byNative.get(job.publisher);
        if (!p || !permitted(p) || job.fingerprint !== fingerprintOf(p.cfg)) return unavailable();
        const reply = tool === replyTool.name || tool === textReplyTool.name;
        let entry = live.get(id);
        if (reply && (!entry?.wire.connected || typeof args.question_id !== 'string' ||
            entry.choices?.display()?.question_id !== args.question_id))
            return failure('No matching pending question for this handle. Check the task.');
        if (TERMINAL.has(job.state.status)) return result(id, p, job);
        if (busy.has(id)) return failure('A task request is in progress.');
        const cancel = tool === 'cancel_task';
        const pending = entry?.take(job.state);
        const pushed = !cancel && !reply ? pending : undefined;
        if (!pushed && !reply && !cancel && Date.now() < job.next) return result(id, p, job);
        busy.add(id);
        try {
            if (cancel) {
                job.attempted = null;
                if (entry) { entry.choices?.clear(); entry.choices = undefined; }
                handles.save(id, job);
            }
            if (!entry?.wire.connected) {
                const wire = await connect(p);
                if (!permitted(p) || wire.fingerprint !== job.fingerprint) {
                    await wire.close();
                    return unavailable();
                }
                entry = { wire, take: pendingStatus(wire, job.state), choices: job.attempted === null ? undefined : new ChatChoices(job.attempted, inbox(p)) };
                live.set(id, entry);
            }
            const { wire, choices } = entry;
            if (!permitted(p)) return unavailable();
            // Reconnect only to the original publisher. Verify task identity before cancelling as well as polling.
            job.next = Date.now() + Math.max(250, job.state.pollIntervalMs ?? 1000);
            handles.save(id, job);
            const state = pushed ?? await wire.getTask(job.state.taskId, job.state.status);
            if ('invalid' in state || Date.parse(state.createdAt) !== Date.parse(job.state.createdAt)) {
                handles.drop(id);
                live.delete(id);
                await wire.close();
                return failure('The publisher returned a different or invalid task. This handle has expired.');
            }
            if (!permitted(p)) return unavailable();
            remember(id, job, state, choices);
            if (TERMINAL.has(state.status) || job.expires <= Date.now()) {
                live.delete(id);
                await wire.close();
                if (job.expires <= Date.now()) return unknown();
                return reply ? failure('This question is no longer pending. Check the task.') : result(id, p, job);
            }
            if (reply && choices) {
                return await forwardChoice(choices, args, wire, state.taskId, () => {
                    // A successor must know this key was attempted even if the process loses the acknowledgement.
                    job.attempted = choices.attemptedKeys;
                    job.next = 0;
                    handles.save(id, job);
                }, tool === textReplyTool.name);
            }
            if (cancel) {
                await wire.cancelTask(state.taskId);
                return text({ handle: id, cancellationRequested: true });
            }
            return result(id, p, job);
        } finally { busy.delete(id); }
    }
    const timer = setInterval(() => {
        handles.prune();
        for (const [id, { wire }] of live) if (!busy.has(id) && !handles.exists(id)) {
            live.delete(id);
            void wire.close();
        }
    }, 30000).unref();
    return {
        instructions: 'Use list_task_tools to read a publisher’s schemas. Call run_task once and use check_task on its handle. Cancel only when asked. ' + choiceInstructions +
            ' Use request_user_input for chat choices. If the buttons cannot show every label exactly, show all options in chat and wait for an exact answer.',
        tools: specs,
        async call(tool: string, args: Json) {
            try {
                if (tool === 'list_task_tools' || tool === 'run_task') return await startOrList(tool, args);
                if (tool === 'check_task' || tool === 'cancel_task' || tool === replyTool.name || tool === textReplyTool.name) return await follow(tool, args);
                return failure('Unknown Tasks tool.');
            } catch (err) {
                if (err instanceof ChoiceError) return failure(err.message);
                return failure('The request could not be confirmed. If you started a job, check the publisher before retrying.');
            }
        },
        async close() {
            closed = true;
            clearInterval(timer);
            await Promise.allSettled([...live.values()].map(({ wire }) => wire.close()));
            handles.close();
        }
    };
}
