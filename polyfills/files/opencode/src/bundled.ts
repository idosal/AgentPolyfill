import { isDeepStrictEqual } from 'node:util';
import type { Plugin } from '@opencode/plugin';
import type { Context, OwnerScope, RuntimeScope, ToolCallContext } from '../../../events/opencode/src/bundle-kit/index.ts';
import { ownerLabel } from '../../../events/opencode/src/bundle-kit/settings.ts';
import { secrets } from '../../../tasks/core/src/untrusted.ts';
import { FilesApp, type TargetMemory } from '../../core/src/app.ts';
import { keepSecret, settings } from '../../core/src/settings.ts';
import { Questions, type Action } from './ask.ts';
import { catalog } from './bundle-table.ts';
import { Dialog } from './rpc.ts';
import pkg from '../package.json' with { type: 'json' };
import { copyId, kitFor, ownerDialog } from './files-family.ts';

const toolNames = { list: 'list_servers', describe: 'describe_tool', call: 'call_tool' };
const kit = kitFor(import.meta.url);
const ownCheck = () => "OpenCode's other plugins that watch calls of the server's own tool don't see it.";
// The schemas and instructions need the bundled tool names before the host has any owner scopes.
const definitions = new FilesApp({
    identity: { displayName: 'The Files copy', toolNames }, table: { servers: {}, skipped: {} }, downloads: '',
    host: 'OpenCode', clientInfo: { name: 'bundled-files', version: pkg.version }, ownCheck
});
type Request = { args: Record<string, unknown>; scopes: readonly OwnerScope[]; snapshot: Awaited<ReturnType<typeof catalog>> };
type Session = { memory: TargetMemory; apps: Set<FilesApp>; end: AbortController };

async function start(host: Context, env: NodeJS.ProcessEnv, owner: RuntimeScope) {
    const ctx = host as unknown as Plugin.Context;
    const identity = {
        displayName: 'the Files copy in ' + ownerLabel(owner.id), logBaseName: 'bundled-files',
        stateBase: owner.base, toolNames
    };
    const questions = new Questions(async (sessionID, ticket) => { await rpc.events.emit('question', { sessionID, ticket }); });
    const rpc = await ctx.rpc.register(ownerDialog(owner.id, Dialog), {
        async pending(raw) { return questions.pending((raw as { sessionID: string }).sessionID); },
        async question(raw) {
            const { sessionID, ticket } = raw as { sessionID: string; ticket: string };
            return questions.question(sessionID, ticket);
        },
        async reply(raw) {
            const { sessionID, ticket, proof, action } = raw as { sessionID: string; ticket: string; proof: string; action: Action };
            questions.reply(sessionID, ticket, proof, action);
            return {};
        }
    });
    const sessions = new Map<string, Session>();
    async function closeSession(id: string) {
        const session = sessions.get(id);
        if (!session) return;
        sessions.delete(id);
        session.end.abort();
        await Promise.all([...session.apps].map(app => app.stop()));
    }
    const watching = new AbortController();
    const deleted = (async () => {
        for await (const e of ctx.event.subscribe({ types: ['session.deleted'], signal: watching.signal })) await closeSession(e.data.sessionID);
    })().catch(() => {});

    async function execute(name: string, { args, scopes, snapshot }: Request, call: ToolCallContext) {
        if (!/^ses_[A-Za-z0-9_-]{1,120}$/.test(call.sessionID)) return 'The Files copy needs the OpenCode session for this call.';
        let session = sessions.get(call.sessionID);
        if (!session) {
            session = { memory: { targets: [] }, apps: new Set(), end: new AbortController() };
            sessions.set(call.sessionID, session);
        }
        const signal = AbortSignal.any([session.end.signal, call.signal]);
        const knownTools = () => ctx.tool.list().catch(() => []);
        const known = await knownTools();
        if (signal.aborted || !owner.active() || !scopes.every(s => s.active())) return 'This copy is inactive.';
        const { table, sourceOf } = snapshot;
        const given = settings(env, identity);
        keepSecret(table, given.downloads);
        const app = new FilesApp({
            ...given, cwd: ctx.location.directory, host: 'OpenCode', table, memory: session.memory,
            childEnv: Object.fromEntries(Object.entries(env).filter((e): e is [string, string] => e[1] !== undefined)),
            clientInfo: { name: copyId(owner.id), version: pkg.version },
            ownCheck,
            scrub: text => secrets.scrub(text)
        });
        session.apps.add(app);
        const idFor = (tools: typeof known, presented: string, tool: string) => {
            const source = sourceOf(presented);
            return source && tools.find(t => t.options?.namespace === source.name && t.name === tool)?.id;
        };
        const server = String(args.server);
        const tool = String(args.tool);
        const id = idFor(known, server, tool);
        const stillAllowed = async () => {
            const [now, tools] = await Promise.all([catalog(scopes, env), knownTools()]);
            return owner.active() && !signal.aborted && !!id && idFor(tools, server, tool) === id &&
                isDeepStrictEqual(now.sourceOf(server), sourceOf(server)) &&
                isDeepStrictEqual(now.table.servers[server], table.servers[server]);
        };
        try {
            const answer = await app.call(name, args, {
                meta: {}, revision: '2025-11-25', signal,
                toolAllowed: (server, tool) => !!idFor(known, server, tool),
                serverAllowed: () => owner.active(),
                async ask(message) {
                    if (!id || !owner.active()) return { unavailable: "OpenCode no longer has the server's tool" };
                    const action = await questions.ask(call.sessionID, 'Approve an MCP file call', secrets.scrub(message), signal);
                    if (typeof action !== 'string') return action;
                    if (action !== 'accept') return { action };
                    const changed = { unavailable: "OpenCode's server or tool changed while the question was open" };
                    if (!(await stillAllowed())) return changed;
                    if (app.holdsSecret([server, tool, args.arguments])) return { unavailable: 'the permission question holds a value that cannot be shown' };
                    await host.permission.assert({
                        sessionID: call.sessionID, agent: call.agent, source: { type: 'tool', messageID: call.messageID, id: call.id },
                        action: id, resources: ['*'], metadata: { input: args.arguments ?? {} }
                    });
                    if (!(await stillAllowed())) return changed;
                    return { action: 'accept', content: { decision: 'call' } };
                }
            });
            const parts = [answer.text];
            for (const block of answer.content ?? []) {
                if (block.type === 'text') parts.push(String(block.text));
                else if (block.type === 'resource_link' || typeof (block.resource as { text?: unknown })?.text === 'string') parts.push(JSON.stringify(block));
                else parts.push(`The Files copy does not pass data of type ${String(block.type)} to OpenCode.`);
            }
            return (answer.isError ? 'Error: ' : '') + secrets.scrub(parts.join('\n\n'));
        } finally {
            await app.finish();
            session.apps.delete(app);
        }
    }
    return {
        execute,
        async stop() {
            watching.abort();
            questions.stop();
            await rpc.dispose();
            await Promise.all([deleted, ...[...sessions.keys()].map(closeSession)]);
        }
    };
}

export const withFiles = kit.withServer({
    description: definitions.instructions() +
        " Only participating plugins' servers are available. Calling the original server tool as well runs the same tool twice.",
    tools: definitions.tools().map(({ name, description, inputSchema }) => {
        const properties = inputSchema.properties as Record<string, unknown>;
        const input = properties.server ? { ...inputSchema, properties: {
            ...properties, server: { type: 'string', description: 'The server name as list_servers displays it, including its owner when shown.' }
        } } : inputSchema;
        return { name, description, input };
    }),
    start,
    async serve(scopes, name, input, call) {
        const args = (input && typeof input === 'object' && !Array.isArray(input) ? input : {}) as Record<string, unknown>;
        const snapshot = await catalog(scopes, process.env);
        const source = snapshot.sourceOf(String(args.server));
        const owner = name === toolNames.list || !source ? scopes[0] : scopes.find(s => s.owner === source.owner);
        if (!owner?.active()) return 'This copy is inactive.';
        const runtime = await owner.service();
        if (!owner.active()) return 'This copy is inactive.';
        return runtime.execute(name, { args, scopes, snapshot } satisfies Request, call);
    }
});
