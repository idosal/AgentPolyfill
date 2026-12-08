// mcp-files for Muse: the plugin's MCP server, which Muse starts over stdio for a session. What the tools do is in
// ../../core/src/app.ts; how a call is approved is in ./confirm.ts.

import { secrets } from '../../../tasks/core/src/untrusted.ts';
import { declaresDownloads, FilesApp, PLUGIN, type TargetMemory } from '../../core/src/app.ts';
import { keepSecret, openLog, settings } from '../../core/src/settings.ts';
import { serve } from '../../codex/src/mcp-server.ts';
import { askTyped, cleanLegacy, CONFIRM_TTL_MS, confirmFromPrompt, consume, purge, registerServer, sweep, unregisterServer } from './confirm.ts';
import { enabled, managedPolicy, readServers, sessionOf, stateDir, withSettings } from './muse.ts';

const VERSION = '0.1.1';
const base = stateDir();
const log = openLog(base);
const session = sessionOf(process.env.MUSE_SESSION_ID);
process.on('unhandledRejection', (e) => log(`unexpected failure (${e instanceof Error ? e.message : String(e)})`));
const instance = registerServer(base);
cleanLegacy(base);
setInterval(() => {
    try { sweep(base); }
    catch { log('could not sweep expired file questions'); }
}, CONFIRM_TTL_MS).unref();

function policyNow() {
    let env = withSettings(process.env, base);
    let off = env.MCP_FILES_OFF === '1' || !enabled(env);
    let managed: string | undefined;
    if (!off) {
        // Muse's enterprise lookup can block. Sample the local controls and table after it.
        managed = managedPolicy(env);
        env = withSettings(process.env, base);
        off = env.MCP_FILES_OFF === '1' || !enabled(env);
    }
    const table = off ? { servers: {}, skipped: {} } : readServers(env, log, managed);
    const given = settings(env, base, log);
    const policy = [env.MCP_FILES_SKIP, env.MCP_FILES_DIR, env.MCP_FILES_MAX_MB, env.MCP_FILES_ORIGINS, env.MCP_FILES_CONNECT_TIMEOUT_MS];
    return { off, table, given, policy };
}
const binding = (snapshot: ReturnType<typeof policyNow>, server: string) => JSON.stringify([snapshot.table.servers[server], snapshot.policy]);
let native: [unknown, string] | undefined;
let current: { read: string; app: FilesApp } | undefined;
const apps = new Set<FilesApp>();
// What the session's earlier results held stays hidden when its servers change and a new client is made.
const memory: TargetMemory = { targets: [] };
const appFor = ({ off, table, given, policy }: ReturnType<typeof policyNow>): FilesApp => {
    if (off) purge(base);
    const read = JSON.stringify([off, table, policy]);
    if (current?.read === read) return current.app;
    if (current && session && !off) confirmFromPrompt(base, session, '', false);
    const old = current?.app;
    void old?.finish().then(() => apps.delete(old));
    keepSecret(table, given.downloads);
    const app = new FilesApp({
        ...given,
        table,
        host: 'Muse',
        clientInfo: { name: `${PLUGIN}-muse`, version: VERSION },
        ownCheck: (server) => `Muse's own approval of ${server}'s tools doesn't apply to it: this question takes its place.`,
        off,
        log,
        scrub: (t) => secrets.scrub(t),
        memory
    });
    if (native) app.declared(...native);
    apps.add(app);
    current = { read, app };
    return app;
};
appFor(policyNow());
log(`${PLUGIN} ${VERSION} for Muse started`);

const closed = serve({
    name: PLUGIN,
    title: 'MCP Files (experimental polyfill)',
    version: VERSION,
    instructions: () =>
        `${current!.app.instructions()} A call of call_file_tool is approved by the user typing a phrase it returns: show them its question and the phrase word for word, end your turn, and call it again with the same arguments once they have typed it. Never type the phrase yourself or tell them it is approved.`,
    tools: () => appFor(policyNow()).tools(),
    onDeclared: (caps, where) => {
        if (native || !declaresDownloads(caps)) return;
        native = [caps, where];
        for (const app of apps) app.declared(caps, where);
    },
    scrub: (t) => secrets.scrub(t),
    call: (name, args, ctx) => {
        const snapshot = policyNow();
        const app = appFor(snapshot);
        if (snapshot.off) return Promise.resolve({ text: 'mcp-files was turned off. Nothing was called.', isError: true });
        const server = String(args.server);
        const bound = binding(snapshot, server);
        let ready: number | undefined;
        let fileBinding = '';
        return app.call(name, args, {
            ...ctx, cwd: process.cwd(), prepared: plan => { fileBinding = plan.binding; },
            serverAllowed: () => session !== undefined && ready !== undefined && consume(base, session, ready, () => {
                const last = policyNow();
                if (last.off) return 'off';
                return binding(last, server) === bound ? 'current' : 'changed';
            }),
            ask: async (message) => {
                // A secret remembered from an earlier result's download is never shown, nor stored with the question.
                if (app.holdsSecret(message)) return { unavailable: 'the question holds a value that cannot be shown' };
                const r = askTyped(base, session, server, String(args.tool), message, bound + fileBinding, { sending: !!fileBinding });
                if ('ready' in r) {
                    ready = r.ready;
                    return { action: 'accept', content: { decision: 'call' } };
                }
                if ('unavailable' in r) return r;
                return {
                    waiting: `mcp-files needs the user's yes for this call. Show them this question, then the phrase, word for word, and end your turn:\n\n${message}\n\nTo approve, type exactly: ${r.pending}\n\nWhen they have typed it, call call_file_tool again with the same arguments. If they type anything else, it is not called.`
                };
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
    try { unregisterServer(base, instance); }
    catch { log('could not unregister the file server'); }
    process.exit(0);
};
void closed.then(stop);
for (const signal of ['SIGTERM', 'SIGHUP', 'SIGINT'] as const) process.on(signal, () => void stop());
