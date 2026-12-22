// mcp-files for Pi: the extension. Pi loads this file into its own process. What the tools do is in
// ../../core/src/app.ts; here is what is Pi's: its MCP configuration, its dialogs, and which tools it exposes.

import { join } from 'node:path';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { agentDir, parseEntry, piRunsMcp, readPiEntries } from '../../../events/pi/src/pi-config.ts';
import type { ToolAnswer } from '../../../tasks/core/src/host.ts';
import { secrets } from '../../../tasks/core/src/untrusted.ts';
import type { ServerTable } from '../../../tasks/core/src/upstream.ts';
import { FilesApp, PLUGIN, TOOLS, type TargetMemory } from '../../core/src/app.ts';
import { keepSecret, openLog, settings } from '../../core/src/settings.ts';
import { filesEvent, type FileOffer } from '../../../events/pi/src/task-output.ts';
import type { ExtensionToolContext } from '@earendil-works/pi-coding-agent';
import { askPi } from './ask.ts';
import { isUsable } from './tools.ts';

type Json = Record<string, unknown>;
const VERSION = '0.1.2';
/** Pi's rules for a tool of this extension, which keep the model from calling the server's own tool as well. */
const GUIDELINE =
    'To get the user a file from an MCP server (an export, a download, a report or document to keep), use list_file_servers before any tool of that server. If it names the server, use call_file_tool and not the server\'s own tool: each call runs the tool, so calling both runs it twice. Do not use call_file_tool to answer a question from a server\'s data.';

/** An answer as Pi takes it: text and images. */
function toPi(answer: ToolAnswer) {
    const content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[] = [{ type: 'text', text: secrets.scrub(answer.text) }];
    for (const b of answer.content ?? []) {
        if (b.type === 'text') content.push({ type: 'text', text: secrets.scrub(String(b.text)) });
        else if (b.type === 'image') content.push({ type: 'image', data: String(b.data), mimeType: String(b.mimeType) });
        else if (b.type === 'resource_link' || typeof (b.resource as { text?: unknown } | undefined)?.text === 'string') content.push({ type: 'text', text: secrets.scrub(JSON.stringify(b)) });
        else content.push({ type: 'text', text: `The tool also returned data of a type (${b.type}) that Pi does not take from an extension.` });
    }
    return { content, details: {}, ...(answer.isError ? { isError: true } : {}) };
}

export default function mcpFiles(pi: ExtensionAPI): void {
    const env = process.env;
    // An extension can't see what Pi declares to a server, so this is how to stand it down once Pi takes files itself.
    if (env.MCP_FILES_OFF === '1') return;
    const base = join(agentDir(env), PLUGIN);
    let log: ((s: string) => void) | undefined;
    let current: { table: ServerTable; read: string; app: FilesApp } | undefined;
    const apps = new Set<FilesApp>();
    // What the session's earlier results held stays hidden when its servers change and a new client is made.
    const memory: TargetMemory = { targets: [] };
    /** Where each server was when Pi read its configuration, whether it was on or not. */
    let loaded = new Map<string, string>();

    const entries = (ctx: ExtensionContext) =>
        readPiEntries({ env, cwd: ctx.cwd, trusted: ctx.isProjectTrusted(), registered: pi.getMcpServers().map((s) => ({ name: s.name, config: s.config as unknown })) }).entries;
    // A `!command` value isn't run: its server is left out.
    const parse = (ctx: ExtensionContext, name: string, config: Json) => parseEntry(name, config, { env, cwd: ctx.cwd, runCommand: () => undefined });
    const placeOf = (ctx: ExtensionContext, name: string, { enabled, exposure, ...config }: Json) => JSON.stringify(parse(ctx, name, config));

    /** The servers Pi connects, as they are configured now, and as Pi read them when the session started. */
    const servers = (ctx: ExtensionContext): ServerTable => {
        const names = (list: string | undefined) => list?.split(',').map((s) => s.trim()).filter(Boolean) ?? [];
        const [only, never] = [names(env.MCP_FILES_SERVERS), names(env.MCP_FILES_SKIP)];
        const out: ServerTable = { servers: {}, skipped: {} };
        for (const [name, { config, source }] of entries(ctx)) {
            const server = parse(ctx, name, config);
            if (!server) continue;
            if ('skip' in server) out.skipped[name] = server.skip;
            else if ((only.length && !only.includes(name)) || never.includes(name)) out.skipped[name] = 'excluded by MCP_FILES_SERVERS / MCP_FILES_SKIP';
            // Pi 1.8 rejects an entry with any other value.
            else if (config.protocol !== undefined && config.protocol !== 'auto' && config.protocol !== '2026-07-28') out.skipped[name] = 'Pi does not accept its protocol setting';
            else if (source !== 'extension' && loaded.get(name) !== placeOf(ctx, name, config)) out.skipped[name] = 'its configuration changed after Pi read it; /reload makes Pi read it again';
            else out.servers[name] = server;
        }
        return out;
    };

    /** The client for the servers as they are configured now. A call that runs on an earlier one is finished there. */
    const appFor = (ctx: ExtensionContext): FilesApp => {
        const table = servers(ctx);
        const read = JSON.stringify(table);
        if (current?.read === read) return current.app;
        const old = current?.app;
        void old?.finish().then(() => apps.delete(old));
        log ??= openLog(base);
        const given = settings(env, base, log);
        keepSecret(table, given.downloads);
        const app = new FilesApp({
            ...given,
            table,
            host: 'Pi',
            // As Pi starts a local server: with everything Pi has.
            childEnv: Object.fromEntries(Object.entries(env).filter((e): e is [string, string] => e[1] !== undefined)),
            clientInfo: { name: `${PLUGIN}-pi`, version: VERSION },
            ownCheck: () => "an extension that checks Pi's MCP tool calls doesn't see it.",
            log,
            scrub: (t) => secrets.scrub(t),
            memory
        });
        apps.add(app);
        current = { table, read, app };
        return app;
    };

    /** Whether Pi itself lets the model call a server's tool, asked again each time. One Pi doesn't know, it doesn't. */
    const toolAllowed = (ctx: { tools: readonly { name: string }[] }) => (server: string, tool: string, listed: readonly string[]) => {
        const known = pi.getAllTools().filter((t) => t.sourceInfo.path === 'builtin:mcp' && t.exposure !== 'hidden' && t.namespace?.aliases?.includes(server));
        return isUsable(server, tool, listed, (name) => known.some((t) => t.name === name) && ctx.tools.some((t) => t.name === name));
    };

    let session: ExtensionContext | undefined;
    pi.events.on(filesEvent, data => {
        const offer = data as FileOffer<ExtensionToolContext>;
        const allowed = () => !!session && session.sessionManager.getSessionId() === offer.session &&
            piRunsMcp(pi.getCommands()) && offer.matches(servers(session).servers[offer.server]);
        if (offer.owner || offer.save || !allowed()) return;
        offer.save = ({context: ctx, tool, result, claim, signal}) => appFor(ctx).saveTaskFiles(offer.server, tool, result, claim, {
            ask:askPi(ctx, signal), signal, meta:{}, revision:'2025-11-25',
            toolAllowed:toolAllowed(ctx), serverAllowed:allowed
        });
    });

    for (const tool of TOOLS) {
        pi.registerTool({
            name: tool.name,
            label: tool.title ?? tool.name,
            description: tool.description,
            parameters: tool.inputSchema as never,
            annotations: tool.annotations,
            // The tools the model could call are the ones this extension may call for it.
            reachesTools: () => 'all' as const,
            ...(tool.name === 'call_file_tool' ? { executionMode: 'sequential' as const, promptGuidelines: [GUIDELINE] } : {}),
            async execute(_id, args, signal, _onUpdate, ctx) {
                if (!piRunsMcp(pi.getCommands())) return toPi({ text: "Pi's MCP support is off in this session, so mcp-files reaches no MCP server, as Pi reaches none.", isError: true });
                const app = appFor(ctx);
                const { table } = current!;
                return toPi(
                    await app.call(tool.name, (args ?? {}) as Json, {
                        cwd: ctx.cwd, ask: askPi(ctx, signal),
                        signal,
                        meta: {},
                        revision: '2025-11-25',
                        toolAllowed: toolAllowed(ctx),
                        serverAllowed: (server) => piRunsMcp(pi.getCommands()) && JSON.stringify(servers(ctx).servers[server]) === JSON.stringify(table.servers[server])
                    })
                );
            }
        });
    }

    pi.on('session_start', (_event, ctx) => {
        session = ctx;
        loaded = new Map([...entries(ctx)].map(([name, { config }]) => [name, placeOf(ctx, name, config)]));
    });
    pi.on('session_shutdown', async () => {
        session = undefined;
        current = undefined;
        await Promise.all([...apps].map((app) => app.stop()));
        apps.clear();
    });
}
