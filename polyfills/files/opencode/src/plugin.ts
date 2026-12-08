// mcp-files for OpenCode: a V2 server plugin. OpenCode loads it into its server once per location (project
// folder). What the tools do is in ../../core/src/app.ts; here is what is OpenCode's: its MCP configuration, its
// permission rules for a server's own tools, where the question is shown, and which tools it adds.
//
// A call of call_file_tool is put to the person in the plugin's own question, with everything the call sends, in
// the terminal or window showing the session (src/ask.ts). After a yes, it is put to OpenCode's rules for the
// server's own tool (`ctx.permission.assert`, as OpenCode puts the model's call of that tool): a `deny` refuses it,
// an `ask` asks in OpenCode's prompt.

import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { Plugin } from '@opencode/plugin';
import { OpenCodeServers } from '../../../events/opencode/src/config.ts';
import type { Context } from '../../../events/opencode/src/opencode.ts';
import type { AskForm, ToolAnswer } from '../../../tasks/core/src/host.ts';
import { secrets } from '../../../tasks/core/src/untrusted.ts';
import { isHttp, type ServerTable, type StdioUpstream } from '../../../tasks/core/src/upstream.ts';
import { FilesApp, instructionsFor, PLUGIN, TOOLS, type TargetMemory } from '../../core/src/app.ts';
import { keepSecret, openLog, settings } from '../../core/src/settings.ts';
import { Questions } from './ask.ts';
import { Dialog } from './rpc.ts';

type Json = Record<string, unknown>;
const VERSION = '0.1.0';
export const NAMESPACE = 'mcp_files';
const SESSION_ID = /^ses_[A-Za-z0-9_-]{1,120}$/;
const CLIENT_IDLE_MS = 5 * 60_000;
export const TITLE = 'Approve an MCP file call';
/** What keeps the model from calling the server's own tool as well. */
export const GUIDELINE =
    "To get the user a file from an MCP server (an export, a download, a report or document to keep), call list_file_servers before any tool of that server. If it names the server, use call_file_tool and not the server's own tool: each call runs the tool, so calling both runs it twice. Do not use call_file_tool to answer a question from a server's data.";

/** Where the plugin keeps its log and, unless MCP_FILES_DIR says otherwise, the files: OpenCode's data folder. */
export function stateDir(env: NodeJS.ProcessEnv): string {
    return join(env.XDG_DATA_HOME || join(env.HOME || homedir(), '.local', 'share'), 'opencode', PLUGIN);
}

/** An answer as OpenCode takes a tool's result: text. */
export function asText(answer: ToolAnswer): string {
    const parts = [answer.text];
    for (const b of answer.content ?? []) {
        if (b.type === 'text') parts.push(String(b.text));
        else if (b.type === 'resource_link' || typeof (b.resource as { text?: unknown } | undefined)?.text === 'string') parts.push(JSON.stringify(b));
        else parts.push(`The tool also returned data of a type (${String(b.type)}) that mcp-files does not pass to OpenCode.`);
    }
    const text = secrets.scrub(parts.join('\n\n'));
    return answer.isError ? `Error: ${text}` : text;
}

const statusOf = (s: unknown) => (typeof s === 'string' ? s : (s as { status?: string } | undefined)?.status);

export default Plugin.define({
    id: 'mcp-files-opencode',
    async setup(ctx) {
        const env = process.env;
        // An OpenCode plugin can't see what OpenCode declares to a server, so this is how to stand it down once OpenCode takes files itself.
        if (env.MCP_FILES_OFF === '1') return;
        const host = ctx as unknown as Context;
        const directory = host.location.directory;
        const base = stateDir(env);
        let log: ((s: string) => void) | undefined;

        const questions = new Questions(async (sessionID, ticket) => {
            await rpc.events.emit('question', { sessionID, ticket });
        });
        const rpc = await ctx.rpc.register(Dialog, {
            async pending(raw) {
                return questions.pending((raw as { sessionID: string }).sessionID);
            },
            async question(raw) {
                const { sessionID, ticket } = raw as { sessionID: string; ticket: string };
                return questions.question(sessionID, ticket);
            },
            async reply(raw) {
                const { sessionID, ticket, proof, action } = raw as { sessionID: string; ticket: string; proof: string; action: 'accept' | 'decline' | 'cancel' };
                questions.reply(sessionID, ticket, proof, action);
                return {};
            }
        });

        const servers = new OpenCodeServers(host);
        let applied: Promise<void> | undefined;
        const names = (list: string | undefined) => list?.split(',').map((s) => s.trim()).filter(Boolean) ?? [];

        /** The servers OpenCode connects in this location, as their configuration is now, and as OpenCode starts a local one. */
        const readTable = async (): Promise<ServerTable> => {
            await (applied ??= servers.applied());
            const read = await servers.table();
            let statuses: { name: string; status: unknown }[] = [];
            try {
                statuses = (await ctx.mcp.list()).data;
            } catch {
                // with no statuses, no server is known to be connected
            }
            const [only, never] = [names(env.MCP_FILES_SERVERS), names(env.MCP_FILES_SKIP)];
            const out: ServerTable = { servers: {}, skipped: { ...read.skipped } };
            for (const [name, cfg] of Object.entries(read.servers)) {
                const status = statusOf(statuses.find((s) => s.name === name)?.status);
                if ((only.length && !only.includes(name)) || never.includes(name)) out.skipped[name] = 'excluded by MCP_FILES_SERVERS / MCP_FILES_SKIP';
                else if (status !== 'connected' && status !== 'pending') out.skipped[name] = `OpenCode has no working connection to it in this project${status ? ` (${status})` : ''}`;
                else if (isHttp(cfg)) out.servers[name] = cfg;
                else {
                    // As OpenCode starts it: in this location's folder, or a folder relative to it, with OpenCode's environment and the server's own.
                    const local = cfg as StdioUpstream;
                    out.servers[name] = { ...local, cwd: resolve(directory, local.cwd ?? '.'), ...(local.command === 'opencode' ? { env: { BUN_BE_BUN: '1', ...local.env } } : {}) };
                }
            }
            return out;
        };

        type Session = {
            current?: { read: string; app: FilesApp };
            apps: Set<FilesApp>;
            memory: TargetMemory;
            end: AbortController;
            calls: number;
            idle?: ReturnType<typeof setTimeout>;
        };
        const sessions = new Map<string, Session>();
        const retireCurrent = (session: Session) => {
            const app = session.current?.app;
            session.current = undefined;
            if (app) void app.finish().then(() => session.apps.delete(app));
        };
        const withSession = async (id: string, use: (session: Session) => Promise<string>): Promise<string> => {
            if (!SESSION_ID.test(id)) return 'Error: mcp-files needs to know which OpenCode session this call is from, and this call did not say.';
            let session = sessions.get(id);
            if (!session) {
                session = { apps: new Set(), memory: { targets: [] }, end: new AbortController(), calls: 0 };
                sessions.set(id, session);
            }
            clearTimeout(session.idle);
            session.calls++;
            try {
                return await use(session);
            } finally {
                if (--session.calls === 0 && session.current && !session.end.signal.aborted) {
                    session.idle = setTimeout(() => retireCurrent(session), CLIENT_IDLE_MS);
                    session.idle.unref();
                }
            }
        };
        const closeSession = async (id: string) => {
            const session = sessions.get(id);
            if (!session) return;
            sessions.delete(id);
            clearTimeout(session.idle);
            session.end.abort();
            await Promise.all([...session.apps].map((app) => app.stop()));
        };
        // Idle ends a turn. Keep its target memory for later turns until OpenCode deletes the session.
        const watching = new AbortController();
        const deleted = (async () => {
            for await (const event of ctx.event.subscribe({ types: ['session.deleted'], signal: watching.signal })) await closeSession(event.data.sessionID);
        })().catch(() => {
            if (!watching.signal.aborted) log?.('OpenCode stopped sending session deletion events');
        });

        /** A config change replaces only this session's client. Its earlier calls finish on their own connections. */
        const appFor = (session: Session, table: ServerTable): FilesApp => {
            const read = JSON.stringify(table);
            if (session.current?.read === read) return session.current.app;
            retireCurrent(session);
            log ??= openLog(base);
            const given = settings(env, base, log);
            keepSecret(table, given.downloads);
            const app = new FilesApp({ cwd: directory,
                ...given,
                table,
                host: 'OpenCode',
                childEnv: Object.fromEntries(Object.entries(env).filter((e): e is [string, string] => e[1] !== undefined)),
                clientInfo: { name: `${PLUGIN}-opencode`, version: VERSION },
                ownCheck: () => "OpenCode's other plugins that watch calls of the server's own tool don't see it.",
                log,
                scrub: (t) => secrets.scrub(t),
                memory: session.memory
            });
            session.apps.add(app);
            session.current = { read, app };
            return app;
        };

        type Known = { id: string; name: string; namespace?: string }[];
        /** OpenCode's tools now: a server's own are in the server's namespace, under their names. */
        const knownTools = async (): Promise<Known> => {
            try {
                return (await ctx.tool.list()).map((t) => ({ id: t.id, name: t.name, namespace: t.options?.namespace }));
            } catch {
                return [];
            }
        };
        const idOf = (known: Known, server: string, tool: string) => known.find((t) => t.namespace === server && t.name === tool)?.id;

        const execute = async (session: Session, name: string, input: unknown, call: { sessionID: string; agent: string; messageID: string; id: string; signal: AbortSignal }): Promise<string> => {
            const args = (typeof input === 'object' && input !== null && !Array.isArray(input) ? input : {}) as Json;
            const signal = AbortSignal.any([call.signal, session.end.signal]);
            const table = await readTable();
            const knownAtStart = await knownTools();
            if (signal.aborted) return 'The call was cancelled. The tool was not called.';
            const app = appFor(session, table);
            const server = String(args.server);
            const tool = String(args.tool);
            const id = idOf(knownAtStart, server, tool);
            const stillAllowed = async () => {
                const [now, known] = await Promise.all([readTable().catch((): ServerTable => ({ servers: {}, skipped: {} })), knownTools()]);
                return !signal.aborted && !!id && idOf(known, server, tool) === id && JSON.stringify(now.servers[server]) === JSON.stringify(table.servers[server]);
            };
            const changed = { unavailable: "OpenCode's server or tool changed while the question was open" };
            const ask: AskForm = async (message) => {
                if (!id) return { unavailable: "OpenCode no longer has the server's tool" };
                const outcome = await questions.ask(call.sessionID, TITLE, secrets.scrub(message), signal);
                if (typeof outcome !== 'string') return outcome;
                if (outcome !== 'accept') return { action: outcome };
                if (!(await stillAllowed())) return changed;
                if (app.holdsSecret([server, tool, args.arguments])) return { unavailable: 'the permission question holds a value that cannot be shown' };
                // Last, OpenCode's rules for the server's own tool, as they are now, put as OpenCode puts them when the model calls
                // that tool: a deny refuses the call, an ask asks. A refusal is OpenCode's own error.
                await ctx.permission.assert({ sessionID: call.sessionID as never, agent: call.agent as never, source: { type: 'tool', messageID: call.messageID, id: call.id }, action: id, resources: ['*'], metadata: { input: args.arguments ?? {} } });
                // A permission rule can open a second dialog. Its answer is for the same server and tool ID.
                if (!(await stillAllowed())) return changed;
                return { action: 'accept', content: { decision: 'call' } };
            };
            const answer = await app.call(name, args, {
                ask,
                signal,
                meta: {},
                revision: '2025-11-25',
                toolAllowed: (server, tool) => idOf(knownAtStart, server, tool) !== undefined
            });
            return asText(answer);
        };

        const tools = await ctx.tool.transform((editor) => {
            editor.namespace({ name: NAMESPACE, description: `${instructionsFor('OpenCode')} ${GUIDELINE}` });
            for (const tool of TOOLS)
                editor.add({
                    name: tool.name,
                    description: tool.name === 'call_file_tool' ? `${tool.description} ${GUIDELINE}` : tool.description,
                    input: tool.inputSchema as never,
                    options: { namespace: NAMESPACE, codemode: false },
                    execute: async (input, call) => ({ content: await withSession(call.sessionID, (session) => execute(session, tool.name, input, call)) })
                });
        });

        return async () => {
            watching.abort();
            questions.stop();
            await tools.dispose();
            await rpc.dispose();
            await Promise.all([deleted, ...[...sessions.keys()].map(closeSession)]);
        };
    }
});
