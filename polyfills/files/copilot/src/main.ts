// mcp-files for GitHub Copilot CLI: an extension, which Copilot starts as a process of its own and which joins the
// session. What the tools do is in ../../core/src/app.ts; here is what is Copilot's: the servers it uses in this
// session, its dialogs, and the tools it adds.

import { join } from 'node:path';
import { copilotHome, sessionServers, type DiscoveryRpc } from '../../../events/copilot/src/copilot-config.ts';
import type { AskForm, ToolAnswer } from '../../../tasks/core/src/host.ts';
import { secrets } from '../../../tasks/core/src/untrusted.ts';
import type { ServerTable } from '../../../tasks/core/src/upstream.ts';
import { FilesApp, instructionsFor, PLUGIN, TOOLS, type TargetMemory } from '../../core/src/app.ts';
import { pages } from '../../../tasks/core/src/pages.ts';
import { keepSecret, openLog, settings } from '../../core/src/settings.ts';

// The portable build supplies the name in Copilot's form and fallback text.
declare global { interface ImportMeta { filesLabel?: string } }

type Json = Record<string, unknown>;
type Elicit = (params: { message: string; requestedSchema: Json }) => Promise<{ action: 'accept' | 'decline' | 'cancel'; content?: Json }>;
type Invocation = { sessionId: string; signal?: AbortSignal; agentId?: string };
export type Session = {
    sessionId: string;
    on?: (type: string, handler: (event: unknown) => void) => () => void;
    rpc?: DiscoveryRpc & { metadata?: { snapshot(): Promise<{ sessionId: string; isRemote: boolean; workingDirectory?: string; executionWorkingDirectory?: string }> } };
    ui?: { elicitation?: Elicit };
    capabilities?: { ui?: { elicitation?: boolean } };
};
export async function sessionCwd(session: Session) {
    const info = await session.rpc?.metadata?.snapshot().catch(() => undefined);
    if (info?.isRemote === false && info.sessionId === session.sessionId) return info.executionWorkingDirectory ?? info.workingDirectory;
}

export type Tool = { name: string; description: string; parameters: Json; skipPermission?: boolean; handler: (args: Json, invocation: Invocation) => Promise<ReturnType<typeof result>> };
export type Join = (options: { hooks?: { onSessionStart: () => Promise<{ additionalContext: string }> }; tools?: Tool[] }) => Promise<Session>;

export const VERSION = '0.1.4';
/** What keeps the model from calling the server's own tool as well. */
export const GUIDELINE =
    "To get the user a file from an MCP server (an export, a download, a report or document to keep), call list_file_servers before any tool of that server. If it names the server, use call_file_tool and not the server's own tool: each call runs the tool, so calling both runs it twice. Do not use call_file_tool to answer a question from a server's data.";
/**
 * How much of the question one dialog shows. Copilot's form shows a part whole down to an 80-by-18 terminal (1.0.105),
 * and all its choices from 80 by 20; in a smaller window the list of choices gets shorter first.
 */
export const PAGE = { columns: 52, rows: 6 };
const YES = 'Approve this file call';
const NO = 'Do not call it';
const MORE = 'Show the rest';

export function result(answer: ToolAnswer) {
    const parts = [answer.text];
    for (const b of answer.content ?? []) {
        if (b.type === 'text') parts.push(String(b.text));
        else if (b.type === 'resource_link' || typeof (b.resource as { text?: unknown } | undefined)?.text === 'string') parts.push(JSON.stringify(b));
        else parts.push(`The tool also returned data of a type (${String(b.type)}) that ${import.meta.filesLabel ?? 'mcp-files'} does not pass to Copilot.`);
    }
    return { textResultForLlm: secrets.scrub(parts.join('\n\n')), resultType: answer.isError ? ('failure' as const) : ('success' as const) };
}

/** The question, in Copilot's own dialogs, a page at a time: the choice to call comes after the last page. */
/** How long the question waits for the person. */
export const ASK_TIMEOUT_MS = 10 * 60 * 1000;

export function askCopilot(session: Session, callSignal: AbortSignal, timeoutMs = ASK_TIMEOUT_MS): AskForm {
    return async (message) => {
        const signal = AbortSignal.any([callSignal, AbortSignal.timeout(timeoutMs)]);
        const ui = session.ui;
        if (session.capabilities?.ui?.elicitation !== true || !ui?.elicitation) return { unavailable: 'this Copilot session has no one to ask (it is not interactive)' };
        const elicit = async (params: Parameters<Elicit>[0]) => {
            signal.throwIfAborted();
            let abort!: () => void;
            const cancelled = new Promise<never>((_, reject) => {
                abort = () => reject(signal.reason);
                signal.addEventListener('abort', abort, { once: true });
            });
            try {
                return await Promise.race([ui.elicitation!(params), cancelled]);
            } finally {
                signal.removeEventListener('abort', abort);
            }
        };
        try {
            const parts = pages(secrets.scrub(message), PAGE.columns, PAGE.rows);
            for (const [index, text] of parts.entries()) {
                const last = index === parts.length - 1;
                const positive = last ? YES : MORE;
                const title = parts.length > 1 ? `${import.meta.filesLabel ?? 'mcp-files'} (part ${index + 1} of ${parts.length})` : (import.meta.filesLabel ?? 'mcp-files');
                const answer = await elicit({ message: `${title}\n${text}`, requestedSchema: { type: 'object', properties: { decision: { type: 'string', title: 'Your choice', enum: [NO, positive] } }, required: ['decision'] } });
                if (answer.action !== 'accept') return { action: answer.action };
                if (answer.content?.decision !== positive) return { action: 'decline' };
            }
            return { action: 'accept', content: { decision: 'call' } };
        } catch {
            if (callSignal.aborted) return { action: 'cancel' };
            return { unavailable: signal.aborted ? 'the question was not answered in time' : 'Copilot did not show the question, or did not finish it' };
        }
    };
}

export async function start(joinSession: Join, env: NodeJS.ProcessEnv = process.env) {
    // An extension can't see what Copilot declares to a server, so this is how to stand it down once Copilot takes files itself.
    if (env.MCP_FILES_OFF === '1') {
        await joinSession({});
        return { stop: async () => {} };
    }
    const base = join(copilotHome(env), PLUGIN);
    const log = openLog(base);
    let session: Session | undefined;
    let id: string | undefined;

    /** The servers Copilot uses in this session, read from where Copilot reads them, under the Events reader's rules. */
    const readTable = async (): Promise<ServerTable> => {
        const named = { ...env, MCP_EVENTS_CONFIG: env.MCP_FILES_CONFIG, MCP_EVENTS_SERVERS: env.MCP_FILES_SERVERS, MCP_EVENTS_SKIP: env.MCP_FILES_SKIP };
        const read = await sessionServers(session?.rpc, named, PLUGIN, log);
        secrets.add(...read.expanded);
        const skipped = Object.fromEntries(Object.entries(read.skipped).map(([name, why]) => [name, why.replaceAll('MCP_EVENTS_', 'MCP_FILES_').replace('this extension', 'mcp-files')]));
        return { servers: read.servers, skipped };
    };
    /**
     * The servers as Copilot had them when it last loaded them: when the session started, and each time Copilot
     * says its servers changed. A server whose entry on disk differs isn't used until then, as Copilot doesn't use
     * it yet either.
     */
    let loaded: ServerTable | undefined;
    const servers = async (): Promise<ServerTable> => {
        const now = await readTable();
        if (!loaded) return now;
        const out: ServerTable = { servers: {}, skipped: { ...now.skipped } };
        for (const [name, cfg] of Object.entries(now.servers)) {
            if (JSON.stringify(loaded.servers[name]) === JSON.stringify(cfg)) out.servers[name] = cfg;
            else out.skipped[name] = "its configuration changed after Copilot loaded it; it is used again once Copilot loads it (/mcp reload, or a new session)";
        }
        return out;
    };

    let current: { read: string; app: FilesApp } | undefined;
    const apps = new Set<FilesApp>();
    // What the session's earlier results held stays hidden when its servers change and a new client is made.
    const memory: TargetMemory = { targets: [] };
    const appFor = (table: ServerTable): FilesApp => {
        const read = JSON.stringify(table);
        if (current?.read === read) return current.app;
        const old = current?.app;
        void old?.finish().then(() => apps.delete(old));
        const given = settings(env, base, log);
        keepSecret(table, given.downloads);
        const app = new FilesApp({
            ...given,
            table,
            host: 'Copilot',
            // As Copilot 1.0.105 starts a local server: with its environment, without the variables it treats as
            // sensitive, which is the environment it gives this extension.
            childEnv: Object.fromEntries(Object.entries(env).filter((e): e is [string, string] => e[1] !== undefined)),
            clientInfo: { name: `${PLUGIN}-copilot`, version: VERSION },
            ownCheck: () => "Copilot's own approval of the server's tools (its prompt, --allow-tool and --deny-tool) doesn't apply to it.",
            log,
            scrub: (t) => secrets.scrub(t),
            memory
        });
        apps.add(app);
        current = { read, app };
        return app;
    };

    let ready!: () => void;
    const joined = new Promise<void>((r) => (ready = r));
    session = await joinSession({
        hooks: { onSessionStart: async () => ({ additionalContext: `${instructionsFor('Copilot')} ${GUIDELINE}` }) },
        tools: TOOLS.map((tool) => ({
            name: tool.name,
            // Copilot's own prompt shows the description above the arguments: the guideline goes to the model at the session's start instead.
            description: tool.description,
            parameters: tool.inputSchema,
            // The tools that only read run without Copilot's prompt. A call is always asked about, by Copilot and by mcp-files.
            ...(tool.annotations?.readOnlyHint === true ? { skipPermission: true } : {}),
            handler: async (args: Json, invocation: Invocation) => {
                await joined;
                if (!id || invocation?.sessionId?.toLowerCase() !== id) return result({ text: 'mcp-files answers only the Copilot session it joined.', isError: true });
                const table = await servers();
                const app = appFor(table);
                let now = table;
                const signal = invocation.signal ?? new AbortController().signal;
                const ask = askCopilot(session!, signal);
                return result(
                    await app.call(tool.name, args ?? {}, {
                        meta: {}, cwd: await sessionCwd(session!),
                        revision: '2025-11-25',
                        signal,
                        async ask(...params) {
                            const answer = await ask(...params);
                            now = await servers().catch(() => ({ servers: {}, skipped: {} }));
                            return answer;
                        },
                        serverAllowed: (server) => JSON.stringify(now.servers[server]) === JSON.stringify(table.servers[server])
                    })
                );
            }
        }))
    });
    const joinedId = env.SESSION_ID || session.sessionId;
    if (typeof joinedId === 'string' && joinedId) id = joinedId.toLowerCase();
    loaded = await readTable().catch(() => undefined);
    const unlisten = session.on?.('session.mcp_server_status_changed', () => void readTable().then((t) => (loaded = t), () => {}));
    ready();
    return {
        async stop() {
            unlisten?.();
            current = undefined;
            await Promise.all([...apps].map((app) => app.stop()));
            apps.clear();
        }
    };
}
