// Recurring Muse watches use the shared Events store. Only the user-prompt hook advances delivery.
import { EventRechecks } from '../../core/src/bundle/event-rechecks.ts';
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EventsConnection, preStandardPolicy } from '../../core/src/events-client.ts';
import { oneLine } from '../../core/src/format.ts';
import { configureHost } from '../../core/src/host.ts';
import { readRelaySettings, withPluginRelay } from '../../core/src/relay.ts';
import { claimant, pruneSessions } from '../../core/src/store.ts';
import type { Unavailable } from '../../core/src/tools.ts';
import { describeError, secrets } from '../../core/src/untrusted.ts';
import { isHttp, type ServerTable } from '../../core/src/upstream.ts';
import type { ServerOptions } from '../../codex/src/mcp-server.ts';
import { ThreadSession, type ThreadOptions } from '../../codex/src/threads.ts';
import { THREAD_ID } from '../../codex/src/waker.ts';
import { SERVER_NAME, TOOLS } from '../../codex/src/words.ts';
import { availablePublishers, publisherAccess, visibleOccurrence } from './publisher-access.ts';
import { serverChoice } from './muse-config.ts';
import { askTyped } from './muse-confirm.ts';
import { applyPluginSettings, findMuse, MUSE, MUSE_INSTRUCTIONS, museManaged, museSession, museUnwatchQuestion, museWatchQuestion, readMuseServers, unshowable, unwatchPendingText, watchPendingText } from './muse.ts';
import { VERSION } from './version.ts';

export function inbox(env: NodeJS.ProcessEnv, base: string, scoped?: ServerTable & { pluginNames?: string[] }) {
    configureHost(MUSE);
    mkdirSync(base, { recursive: true, mode: 0o700 });
    // Muse passes a plugin's server no variables of the person's: the settings come from a file.
    const fromFile = applyPluginSettings(env, base);
    if (!scoped) env = withPluginRelay(env, undefined);
    const off = env.MCP_EVENTS_OFF === '1';

    // The log is for the user: private to them, kept to a few megabytes, and with known secrets taken out.
    const logFile = join(base, 'mcp-events.log');
    try {
        if (existsSync(logFile) && statSync(logFile).size > 2 * 1024 * 1024) renameSync(logFile, logFile + '.1');
        if (!existsSync(logFile)) writeFileSync(logFile, '', { mode: 0o600 });
        chmodSync(logFile, 0o600);
    } catch {
        // logging is best effort
    }
    let logged = 0;
    const log = (s: string) => {
        try {
            if (++logged % 200 === 0 && statSync(logFile).size > 2 * 1024 * 1024) {
                renameSync(logFile, logFile + '.1');
                writeFileSync(logFile, '', { mode: 0o600 });
            }
            appendFileSync(logFile, `${new Date().toISOString()} [${process.pid}] ${oneLine(secrets.scrub(s), 600)}\n`);
        } catch {
            // state dir not ready
        }
    };
    const unexpected = (e: unknown) => log(`unexpected failure (${describeError(e)})`);
    process.on('unhandledRejection', unexpected);
    log(`mcp-events ${VERSION} for Muse started${off ? ' (MCP_EVENTS_OFF=1: doing nothing)' : ''}`);
    if (fromFile.applied.length) log(`settings from ${join(base, 'settings.json')}: ${fromFile.applied.join(', ')}`);
    if ('error' in fromFile && fromFile.error) log(fromFile.error);

    // ---- Which servers ----

    // An organisation's Muse policy (muse config status) means no server is reached, as a managed Codex policy does.
    const museCommand = findMuse(env, env.MCP_EVENTS_MUSE_BIN);
    const candidates = scoped ? new Map() : publisherAccess(base);
    const managed = off || scoped ? undefined : museManaged(museCommand, env);
    const choice = off || scoped ? { only: [], allUserServers: false } : serverChoice(env);
    const table = scoped ?? (off ? { servers: {}, skipped: {}, pluginNames: [] } : readMuseServers(env, log, managed, choice));
    const grants = availablePublishers(candidates, env, managed, choice);
    for (const [name,grant] of candidates) {
        if (grants.has(name)) { table.servers[name] = {url:grant.url}; delete table.skipped[name]; }
        else { delete table.servers[name]; table.skipped[name]='The publisher login is disabled or unavailable for this destination.'; }
    }
    if (scoped) env.MCP_EVENTS_RELAY_FILE ??= join(base, 'relay.json');
    secrets.add(env.MCP_EVENTS_RELAY_ACCESS_KEY, readRelaySettings(env)?.accessKey);
    for (const [name, cfg] of Object.entries(table.servers)) {
        if (isHttp(cfg)) {
            secrets.add(...Object.values(cfg.headers ?? {}));
            try {
                const u = new URL(cfg.url);
                secrets.add(u.password, u.username, ...[...u.searchParams.values()]);
            } catch {
                // not an address: it will fail to connect
            }
        } else if (!table.pluginNames?.includes(name)) secrets.add(...Object.values(cfg.env ?? {}));
    }
    const unavailable: Unavailable[] = Object.entries(table.skipped).map(([name, why]) => ({ name, why }));
    const connections = new Map<string, EventsConnection>();
    const preStandard = preStandardPolicy(env.MCP_EVENTS_PRE_STANDARD);
    const timeout = Number(env.MCP_EVENTS_CONNECT_TIMEOUT_MS ?? 10000);

    const PROBE_TTL_MS = 60_000;
    const probeFile = join(base, 'servers-without-events.json');
    const without: Record<string, number> = (() => {
        try {
            const j = JSON.parse(readFileSync(probeFile, 'utf8')) as unknown;
            return typeof j === 'object' && j !== null && !Array.isArray(j) ? (j as Record<string, number>) : {};
        } catch {
            return {};
        }
    })();
    const remember = (fingerprint: string, has: boolean) => {
        if (has && !(fingerprint in without)) return;
        if (has) delete without[fingerprint];
        else without[fingerprint] = Date.now();
        for (const [k, at] of Object.entries(without)) if (Date.now() - at >= PROBE_TTL_MS) delete without[k];
        try {
            writeFileSync(probeFile, JSON.stringify(without), { mode: 0o600 });
        } catch {
            // asked again next time
        }
    };
    /** Servers named by a saved watch of any session: never skipped as "known without events". */
    const watchedServers = (): Set<string> => {
        const out = new Set<string>();
        try {
            for (const id of readdirSync(join(base, 'threads'))) {
                try {
                    const j = JSON.parse(readFileSync(join(base, 'threads', id, 'watches.json'), 'utf8')) as { watches?: { server?: unknown }[] };
                    for (const w of j.watches ?? []) if (typeof w.server === 'string') out.add(w.server);
                } catch {
                    // no watches there
                }
            }
        } catch {
            // no threads yet
        }
        return out;
    };

    let stopping = false;
    const rechecks = new EventRechecks(unavailable);
    let discovery: Promise<void> | undefined;
    /** Connects to each configured server once, the first time a tool is called, and keeps those that offer events. */
    const discover = (): Promise<void> =>
        (discovery ??= (async () => {
            const watched = watchedServers();
            await Promise.all(
                Object.entries(table.servers).map(([name, cfg]) => rechecks.start(name, [cfg, grants.get(name)?.id], async (key, defer, retry) => {
                    if (stopping) return;
                    const c = new EventsConnection(name, cfg, { preStandard: preStandard(name), publisherAccess:grants.get(name) });
                    c.log = log;
                    if (!retry && !watched.has(name) && typeof without[key] === 'number' && Date.now() >= without[key]! && Date.now() - without[key]! < PROBE_TTL_MS) return defer(without[key]);
                    try {
                        await c.connect(timeout);
                    } catch {
                        defer(undefined, true);
                        unavailable.push({ name, why: c.error ?? (c.needsSignIn ? 'needs sign-in' : 'could not connect') });
                        log(`${name}: not connected: ${c.error}`);
                        return;
                    }
                    if (!c.declaration) {
                        const why = c.outsideTheSpec;
                        if (why) {
                            unavailable.push({ name, why });
                            log(`${name}: ${why}`);
                        } else { defer(); remember(key, false); }
                        await c.close();
                        return;
                    }
                    try {
                        await c.list();
                        remember(key, true);
                        if (stopping) { await c.close(); return; }
                        connections.set(name, c);
                        for (const s of sessions.values()) s.manager.resume(name);
                        log(`${name}: ${c.eventTypes.length} event type(s) (protocol revision ${c.revision}${c.declaration === 'pre-standard' ? '; it advertises events in the form from before the standard' : ''})`);
                    } catch (e) {
                        defer(undefined, true);
                        unavailable.push({ name, why: `events/list failed: ${describeError(e)}` });
                        await c.close();
                    }
                }))
            );
        })());

    // ---- The session, and how a batch reaches it ----

    const museSessionId = museSession(env);
    class MuseSession extends ThreadSession {
        // The next user prompt delivers notices. Never start a turn from this helper.
        override announce(): void {}
    }

    const sessions = new Map<string, ThreadSession>();
    const sessionFor = (id: string): ThreadSession => {
        let s = sessions.get(id);
        if (!s) {
            const o: ThreadOptions = { base, connections, unavailable: () => unavailable, wake: async () => ({ ok: false, why: "Delivery uses the next user prompt" }), hostShowsWakes: true, log, env, connectTimeoutMs: timeout };
            s = new MuseSession(id, o);
            s.spool.visible = row => visibleOccurrence(grants,row);
            sessions.set(id, s);
            s.start();
        }
        return s;
    };

    const names = new Set(TOOLS.map((t) => t.name));
    // Muse delivers recurring notices with the next user message. Only its native monitor wakes an idle chat.
    const tools = TOOLS.map(t => ({
        ...t,
        description: t.name === 'watch_event'
            ? 'Collect recurring events for the next time the person sends a message. For a single alert when the next event arrives, use the Events monitor’s prepare_watch tool.'
            : t.description.replaceAll('Codex', 'Muse')
    }));
    const api: ServerOptions = {
        name: SERVER_NAME,
        title: 'MCP Events',
        version: VERSION,
        instructions: off ? 'mcp-events is installed but turned off (MCP_EVENTS_OFF=1 in its settings.json).' : MUSE_INSTRUCTIONS,
        tools: () => (off ? [] : tools),
        log,
        onClose: () => void stop(),
        async call(name, args) {
            if (off || !names.has(name)) return { text: 'mcp-events has no tool by that name.', isError: true };
            const thread = museSessionId;
            log(`${name} from session ${thread?.slice(0, 8) ?? '(none)'}`);
            if (!thread) return { text: 'mcp-events needs Muse to say which session this is (MUSE_SESSION_ID in its environment), and it did not. Muse 1.4.25 or newer says so.', isError: true };
            // A tool called while the servers are still being looked at waits for them, within reason.
            await Promise.race([discover(), new Promise((r) => setTimeout(r, timeout + 5000).unref())]);
            await rechecks.refresh(name, args);
            if (stopping) return { text: 'Events is stopping.', isError: true };
            const s = sessionFor(thread);
            if (!s.manager.owner && !s.start()) return { text: 'This session already has an Events helper handling its watches. Retry in that session.', isError: true };
            // A watch waits for the person's typed yes (muse-confirm.ts): Muse's own approval may be a model's.
            // A server or event type that isn't there is refused here, with nobody asked: nothing unasked reaches add().
            if (name === 'watch_event') {
                const conn = connections.get(String(args.server ?? ''));
                if (!conn) return { text: `The watch is not started: no MCP server by that name offers events. Known: ${[...connections.keys()].join(', ') || 'none'}`, isError: true };
                try { conn.publisherAccess?.check(); }
                catch { return {text:'Access to this publisher was disabled.',isError:true}; }
                // A connection that was lost took the list of event types with it.
                await s.manager.reconnect(conn.name).catch(() => {});
                if (!await conn.find(String(args.event))) return { text: `The watch is not started: server "${conn.name}" has no event type by that name. It has: ${conn.eventTypes.map((t) => t.name).join(', ')}`, isError: true };
                const asked = { server: String(args.server), event: String(args.event), arguments: args.arguments, note: typeof args.note === 'string' ? args.note : undefined, maxAgeMs: typeof args.maxAgeMs === 'number' ? args.maxAgeMs : undefined };
                const why = unshowable(asked);
                if (why) return { text: `The watch is not started: ${why}.`, isError: true };
                const question = museWatchQuestion(asked);
                // The question shows what is sent, or there is no watch.
                if (secrets.scrub(question) !== question) return { text: 'The watch is not started: its filters or note hold a value your MCP configuration keeps secret, which the question to the user would have to hide.', isError: true };
                const typed = askTyped(base, thread, 'watch', question, Date.now(), [asked.server, asked.event], conn.fingerprint);
                if ('unavailable' in typed) return { text: `The watch is not started: ${typed.unavailable}.`, isError: true };
                if ('pending' in typed) return { text: watchPendingText(question, typed.pending), isError: true };
                log(`[${thread.slice(0, 8)}] the user typed the yes to this watch`);
            }
            // Stopping one waits for a typed yes too, as the OpenCode form asks before a stop; a watch
            // that isn't there is refused by the call itself, with nobody asked.
            const watchToStop = name === 'unwatch_event' ? s.manager.watches.find((w) => w.id === args.watch) : undefined;
            if (watchToStop) {
                const question = museUnwatchQuestion({ id: watchToStop.id, server: watchToStop.server, event: watchToStop.event, note: watchToStop.note });
                const typed = askTyped(base, thread, 'unwatch', question, Date.now(), [watchToStop.server, watchToStop.event]);
                if ('unavailable' in typed) return { text: `The watch is not stopped: ${typed.unavailable}.`, isError: true };
                if ('pending' in typed) return { text: unwatchPendingText(question, typed.pending), isError: true };
                log(`[${thread.slice(0, 8)}] the user typed the yes to stopping ${watchToStop.id}`);
            }
            return s.call(name, args);
        }
    };

    // What was stored for sessions that ended long ago, and that they showed, is of no more use.
    try {
        const gone = pruneSessions(base, '');
        if (gone) log(`removed the stored events of ${gone} session(s) not heard from in two weeks`);
        const root = join(base, 'threads');
        for (const id of existsSync(root) ? readdirSync(root) : []) {
            if (!THREAD_ID.test(id)) continue;
            const dir = join(root, id);
            const watches = join(dir, 'watches.json');
            let any = false;
            try {
                any = ((JSON.parse(readFileSync(watches, 'utf8')) as { watches?: unknown[] }).watches ?? []).length > 0;
            } catch {
                // none saved
            }
            if (!any && Date.now() - statSync(dir).mtimeMs > 14 * 24 * 3600 * 1000 && !claimant(dir)?.runs) rmSync(dir, { recursive: true, force: true });
        }
    } catch {
        // best effort
    }

    // Muse says which session this process serves, so a resumed session's watches start again at once.
    if (!off && museSessionId) {
        try {
            const saved = JSON.parse(readFileSync(join(base, 'threads', museSessionId, 'watches.json'), 'utf8')) as { watches?: unknown[] };
            if ((saved.watches ?? []).length) void discover().then(() => { if (!stopping) sessionFor(museSessionId); });
        } catch {
            // nothing saved for this session
        }
    }

    const tick = setInterval(() => {
        for (const s of sessions.values()) if (!s.manager.owner) s.start();
        rechecks.revisit(new Set([...sessions.values()].flatMap((s) => s.manager.waitingFor)));
    }, 5000);
    tick.unref();

    async function stop(): Promise<void> {
        if (stopping) return;
        stopping = true;
        clearInterval(tick);
        await discovery?.catch(() => {});
        await Promise.all([...sessions.values()].map((s) => s.stop().catch(() => {})));
        await Promise.all([...connections.values()].map((c) => c.close().catch(() => {})));
        log('stopped');
        process.removeListener('unhandledRejection', unexpected);
    }
    return { api, stop };
}
