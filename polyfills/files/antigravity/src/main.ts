// mcp-files for Antigravity: one bundle, run three ways. Antigravity starts it as the plugin's MCP server
// (plugin/mcp_config.json), and as its hooks (plugin/hooks.json): `--hook` before a call of call_file_tool,
// `--hook pre-invocation` and `--hook stop` to drop a conversation's unused tickets. What the tools do is in
// ../../core/src/app.ts; how a call is approved is in ./approval.ts.

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { LET_BE, ownArgs, identify, readHookInput, type HookInput, runStop, stateDir, TICKET_ARG } from '../../../server-cards/antigravity/src/gate.ts';
import type { ToolSpec } from '../../../tasks/core/src/host.ts';
import { secrets } from '../../../tasks/core/src/untrusted.ts';
import type { ServerTable } from '../../../tasks/core/src/upstream.ts';
import { declaresDownloads, declaresNativeFiles, FilesApp, PLUGIN, type TargetMemory } from '../../core/src/app.ts';
import { keepSecret, openLog, settings } from '../../core/src/settings.ts';
import { serve } from '../../codex/src/mcp-server.ts';
import { FILE_BINDING, CALL, filesHook, handlers, redeem, SERVER, settingsKey } from './approval.ts';
import { readServers } from './config.ts';

const VERSION = '0.1.1';
const KEYS = new Set(['OFF', 'DIR', 'MAX_MB', 'ORIGINS', 'SERVERS', 'SKIP', 'PLUGINS', 'CONFIG', 'CONNECT_TIMEOUT_MS'].map((k) => `MCP_FILES_${k}`));

/**
 * The settings: the environment Antigravity starts the plugin with, over `settings.json` in the plugin's folder
 * (the App, started from the Dock, has no shell environment). An unreadable settings file turns the plugin off.
 */
export function readSettings(base: string, env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
    let saved: Record<string, string> = {};
    try {
        const value: unknown = JSON.parse(readFileSync(join(base, 'settings.json'), 'utf8'));
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('an object is needed');
        saved = Object.fromEntries(Object.entries(value).filter((e): e is [string, string] => KEYS.has(e[0]) && typeof e[1] === 'string'));
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') saved.MCP_FILES_OFF = '1';
    }
    return { ...saved, ...env };
}

const argv = process.argv;
const hook = argv.includes('--hook');
const mode = hook ? argv[argv.indexOf('--hook') + 1] : undefined;
// The plugin's folder, opened only when it is needed: the hook also runs for other servers' calls, and leaves no trace for them.
let opened: { base: string; log: (s: string) => void } | undefined;
const state = () => (opened ??= (() => {
    const base = stateDir(PLUGIN);
    return { base, log: openLog(base) };
})());

/** What the hook and the server read the same way, each time: the settings and the servers. */
function read() {
    const { base, log } = state();
    const env = readSettings(base);
    const off = env.MCP_FILES_OFF === '1';
    const given = settings(env, base, log);
    const table: ServerTable = off ? { servers: {}, skipped: {} } : readServers(env);
    keepSecret(table, given.downloads);
    // As Antigravity starts a local server: with its environment and the server's own.
    const childEnv = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined));
    return { env, off, given, table, settings: { downloads: given.downloads, allowed: given.allowed, limits: given.limits, connectTimeoutMs: given.connectTimeoutMs, childEnv } };
}

if (hook) {
    process.stdout.on('error', () => (process.exitCode = 0));
    try {
        // A conversation's unused tickets go at its next model call and at the end of its turn. Nothing is made for a conversation that has none.
        const folder = process.env.AGENTPOLYFILL_STATE_DIR ? join(process.env.AGENTPOLYFILL_STATE_DIR, PLUGIN) : join(process.env.HOME || homedir(), '.gemini', 'agentpolyfill', PLUGIN);
        if (mode === 'stop' || mode === 'pre-invocation') await runStop(() => {
            if (!existsSync(folder)) throw new Error('no tickets');
            return state().base;
        });
        else {
            const input = await readHookInput() as HookInput;
            const card = identify(input, [CALL], SERVER) ? await filesHook(input, handlers(read), state().base, Date.now(), SERVER) : LET_BE;
            process.stdout.write(JSON.stringify(card) + '\n');
        }
    } catch {
        // runHook answers for itself; this is for a failure around it. Another server's call is never stopped.
        process.stdout.write(`${JSON.stringify(mode ? {} : {decision: 'deny', reason: 'The file call could not be verified.'})}\n`);
    }
    process.exitCode = 0;
} else {
    const { base, log } = state();
    process.on('unhandledRejection', (e) => log(`unexpected failure (${e instanceof Error ? e.message : String(e)})`));
    let current: { read: string; app: FilesApp } | undefined;
    const apps = new Set<FilesApp>();
    let native: { caps: unknown; where: string } | undefined;
    // What the session's earlier results held stays hidden when its servers change and a new client is made.
    const memory: TargetMemory = { targets: [] };
    /** The client for the servers as they are configured now, as the hook reads them. */
    const appFor = (now: ReturnType<typeof read>): FilesApp => {
        const key = JSON.stringify({ table: now.table, settings: settingsKey(now.settings), connectTimeoutMs: now.given.connectTimeoutMs, off: now.off });
        if (current?.read === key) return current.app;
        const old = current?.app;
        void old?.finish().then(() => apps.delete(old));
        const app = new FilesApp({
            ...now.given,
            table: now.table,
            host: 'Antigravity',
            childEnv: now.settings.childEnv,
            clientInfo: { name: `${PLUGIN}-antigravity`, version: VERSION },
            ownCheck: (server) => `Antigravity's own approval of ${server}'s tools doesn't apply to it: this question takes its place.`,
            off: now.off,
            log,
            scrub: (t) => secrets.scrub(t),
            memory
        });
        if (native) app.declared(native.caps, native.where);
        apps.add(app);
        current = { read: key, app };
        return app;
    };
    let app = appFor(read());
    log(`${PLUGIN} ${VERSION} for Antigravity started`);
    const closed = serve({
        name: PLUGIN,
        title: 'MCP Files (experimental polyfill)',
        version: VERSION,
        instructions: () => `${app.instructions()} Antigravity asks the user before a call of call_file_tool, through the plugin's hook. Never supply agentpolyfill_ticket yourself.`,
        // The ticket the hook adds is part of the call's arguments, so Antigravity keeps it.
        tools: () => app.tools().map((t): ToolSpec => (t.name === CALL ? { ...t, inputSchema: { ...t.inputSchema, properties: { ...(t.inputSchema.properties as object), [FILE_BINDING]: { type: "string", description: "Set by the approval hook." }, [TICKET_ARG]: { type: 'string', description: "Set by the plugin's approval hook. Leave it out." } } } } : t)),
        onDeclared: (caps, where) => {
            if (declaresDownloads(caps) && (!native || declaresNativeFiles(caps))) {
                native = { caps, where };
                for (const client of apps) client.declared(caps, where);
            }
        },
        scrub: (t) => secrets.scrub(t),
        call: async (name, args, ctx) => {
            const now = read();
            app = appFor(now);
            let fileBinding = '';
            return app.call(name, ownArgs(args), {
                prepared: plan => { fileBinding = plan.binding; },
                ...ctx,
                // The question was Antigravity's card. The ticket is its answer, and only for exactly this call.
                ask: async () => {
                    if (name !== CALL) return { unavailable: 'only call_file_tool is asked about' };
                    const same = (a: ReturnType<typeof read>) => JSON.stringify([a.table, settingsKey(a.settings), a.off]);
                    if (same(read()) !== same(now)) return { unavailable: 'the server configuration or plugin settings changed while the call was being made' };
                    const r = redeem(base, args, now.table, now.settings, fileBinding);
                    return r.ok ? { action: 'accept', content: { decision: 'call' } } : { unavailable: `Antigravity's approval did not reach mcp-files: ${r.why}` };
                }
            });
        },
        input: process.stdin,
        output: process.stdout,
        log
    });
    let stopping = false;
    const stop = async () => {
        if (stopping) return;
        stopping = true;
        setTimeout(() => process.exit(0), 12000).unref();
        await Promise.allSettled([...apps].map((a) => a.stop()));
        log('stopped');
        process.exit(0);
    };
    void closed.then(stop);
    for (const signal of ['SIGTERM', 'SIGHUP', 'SIGINT'] as const) process.on(signal, () => void stop());
}
