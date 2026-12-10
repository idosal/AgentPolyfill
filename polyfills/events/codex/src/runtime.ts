// mcp-events for Codex: the plugin's MCP server.
//
// Codex starts this (plugin/.mcp.json) for each session, over stdio. It serves the six
// tools; each call says, in `_meta.threadId`, which Codex session it is from, and a
// watch belongs to that session. The Events client (polyfills/events/core) connects
// to the MCP servers in Codex's configuration, runs the watches, and stores every
// event; then `codex queue --resume` hands the session a message saying what is new,
// which wakes it if it is idle. Only a session whose calls say it is open in Codex's own app is
// woken: in an app that runs Codex through an app server of its own, a wake could run unseen.
//
// It ends when Codex closes its standard input (the session was closed or unloaded).

import * as oauthClient from '../../core/src/oauth-client.ts';
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { familyOff } from '../../core/src/bundle/family.ts';
import { eventsFamily } from './events-family.ts';
import { EventsConnection, preStandardPolicy } from '../../core/src/events-client.ts';
import { oneLine } from '../../core/src/format.ts';
import { configureHost } from '../../core/src/host.ts';
import { readRelaySettings, withPluginRelay } from '../../core/src/relay.ts';
import { pruneSessions, writeAtomic } from '../../core/src/store.ts';
import type { Unavailable } from '../../core/src/tools.ts';
import { describeError, secrets } from '../../core/src/untrusted.ts';
import { isHttp, type ServerTable } from '../../core/src/upstream.ts';
import { refreshRows, supportsListChanged } from './bundle-kit/account.ts';
import { codexHome, readCodexServers } from './codex-config.ts';
import type { ServerOptions } from './mcp-server.ts';
import { isThePersons, shownBy, threadOf } from './meta.ts';
import { ThreadSession } from './threads.ts';
import { VERSION } from './version.ts';
import { codexNotFound, findCodex, queueMessage, THREAD_ID, type Wake } from './waker.ts';
import type { BundleMember } from './plugin-inventory.ts';
import { loginTool, loginApproval } from './publisher-form.ts';
import { publisherSessions } from './publisher-login.ts';
import { wordsFor } from './words.ts';

export function runtimeEnvironment(owner?: BundleMember, inherited = process.env) {
    const env = withPluginRelay(inherited, owner?.copyFolder, owner?.name);
    let forwarder: string | undefined;
    if (owner) {
        const prefix = owner.name.toUpperCase().replaceAll('-', '_') + '_EVENTS_';
        for (const key of ['RECEIVER_PORT', 'PUBLIC_URL']) {
            const variable = prefix + key;
            if (env[variable]) {
                env['MCP_EVENTS_' + key] = env[variable];
                if (key === 'PUBLIC_URL') forwarder = variable;
            }
            delete env[variable];
        }
    }
    return { env, forwarder };
}

export function runtime(owner?: BundleMember, serving?: string, inventory?: ServerTable): ServerOptions {
    const { env, forwarder } = runtimeEnvironment(owner);
    const { name: serverName, instructions, tools: eventTools, words, wakeHeader } = wordsFor(owner?.name, forwarder, serving);
    configureHost(words);
    const off = familyOff(eventsFamily, env);
    const base = owner ? join(env.MCP_EVENTS_STATE || codexHome(env), eventsFamily.names.choices, owner.id) : env.MCP_EVENTS_STATE || join(codexHome(env), 'mcp-events');
    mkdirSync(base, { recursive: true, mode: 0o700 });

    // The log is for the user: private to them, kept to a few megabytes, and with known secrets taken out.
    const logFile = join(base, serverName + '.log');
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
    process.on('unhandledRejection', (e) => log(`unexpected failure (${describeError(e)})`));
    log(`${serverName} ${VERSION} for Codex started${off ? ' (MCP_EVENTS_OFF=1: doing nothing)' : ''}`);

    // ---- Which servers ----

    const readTable = (rows: unknown[] | 'stdio') => readCodexServers(process.env, log, { pluginScope: owner ?? 'all', inventoryRows: rows });
    const table = off ? { servers: {}, skipped: {} } : inventory ?? readTable('stdio');
    secrets.add(env.MCP_EVENTS_RELAY_ACCESS_KEY, readRelaySettings(env)?.accessKey);
    function protect(servers: ServerTable['servers']) {
        for (const cfg of Object.values(servers)) {
            if (isHttp(cfg)) {
                secrets.add(...Object.values(cfg.headers ?? {}));
                try {
                    const u = new URL(cfg.url);
                    secrets.add(u.password, u.username, ...[...u.searchParams.values()]);
                } catch {
                    // not an address: it will fail to connect
                }
            } else secrets.add(...Object.values(cfg.env ?? {}));
        }
    }
    protect(table.servers);
    const unavailable: Unavailable[] = Object.entries(table.skipped).map(([name, why]) => ({ name, why }));
    const logins = publisherSessions(oauthClient, codexHome(env), table.servers, () => owner?.id ?? 'mcp-events', v => secrets.add(v));
    const tools = () => logins.size ? [...eventTools, loginTool] : eventTools;
    const connections = new Map<string, EventsConnection>();
    const preStandard = preStandardPolicy(env.MCP_EVENTS_PRE_STANDARD);
    const timeout = Number(env.MCP_EVENTS_CONNECT_TIMEOUT_MS ?? 10000);

    // A server that turned out not to offer events is not connected to again in every session (for a
    // local server that means starting it a second time): the answer is kept for a day, by how the
    // server is reached. A server a saved watch names is always asked.
    const PROBE_TTL_MS = 24 * 60 * 60 * 1000;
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
            writeAtomic(probeFile, JSON.stringify(without));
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

    async function look(name: string, watched: Set<string>) {
        const cfg = table.servers[name]!;
        const login = logins.get(name);
        const c = new EventsConnection(name, cfg, { preStandard: preStandard(name), httpSession: login });
        c.log = log;
        if (!watched.has(name) && typeof without[c.fingerprint] === 'number' && Date.now() - without[c.fingerprint]! < PROBE_TTL_MS) return;
        try {
            await c.connect(timeout);
        } catch {
            if (c.needsSignIn || login?.notice) unavailable.push({ name, why: login?.notice ?? c.error ?? 'needs sign-in' });
            log(`${name}: not connected: ${c.error}`);
            return;
        }
        if (!c.declaration) {
            const why = c.outsideTheSpec;
            if (why) {
                unavailable.push({ name, why });
                log(`${name}: ${why}`);
            } else remember(c.fingerprint, false);
            await c.close();
            return;
        }
        try {
            await c.list();
            remember(c.fingerprint, true);
            connections.set(name, c);
            log(`${name}: ${c.eventTypes.length} event type(s) (protocol revision ${c.revision}${c.declaration === 'pre-standard' ? '; it advertises events in the form from before the standard' : ''})`);
        } catch (e) {
            unavailable.push({ name, why: `events/list failed: ${describeError(e)}` });
            await c.close();
        }
    }
    let discovery: Promise<void> | undefined;
    function discover() {
        const watched = watchedServers();
        return discovery ??= Promise.all(Object.keys(table.servers).map(name => look(name, watched))).then(() => {});
    }

    // ---- Sessions ----

    const codex = findCodex(env);
    if (!off && !codex) log(`${codexNotFound()}; events are stored, but cannot wake a session`);
    const wake: Wake = async (thread, text) => {
        if (!codex) return { ok: false, why: codexNotFound() };
        return queueMessage(codex, thread, text, env);
    };

    const sessions = new Map<string, ThreadSession>();
    const sessionFor = (id: string): ThreadSession => {
        let s = sessions.get(id);
        if (!s) {
            s = new ThreadSession(id, { base, connections, unavailable: () => [
                ...unavailable.filter(row => !logins.get(row.name)?.notice),
                ...[...logins].flatMap(([name, login]) => login.notice ? [{name, why:login.notice}] : [])
            ], wake, wakeHeader, log, env, connectTimeoutMs: timeout });
            sessions.set(id, s);
            s.start();
        }
        return s;
    };

    let notifyTools: (() => void) | undefined;
    let localReady: Promise<void> | undefined;
    if (!off && !owner && !inventory && !env.MCP_EVENTS_CONFIG && !Object.hasOwn(table.skipped, '(all servers)')) {
        let localDone!: () => void;
        localReady = new Promise(resolve => { localDone = resolve; });
        void refreshRows(codexHome(env), env, codex, async rows => {
            if (stopping) return;
            const fresh = readTable(rows).servers;
            const extra = Object.fromEntries(Object.entries(fresh).filter(([name]) => !Object.hasOwn(table.servers, name)));
            const hadLogin = logins.size > 0;
            protect(extra);
            for (const [name, login] of publisherSessions(oauthClient, codexHome(env), extra, () => 'mcp-events', v => secrets.add(v))) logins.set(name, login);
            Object.assign(table.servers, extra);
            if (discovery && Object.keys(extra).length) {
                const watched = watchedServers();
                discovery = Promise.all([discovery, ...Object.keys(extra).map(name => look(name, watched))]).then(() => {});
            }
            localDone();
            if (!hadLogin && logins.size && await supportsListChanged(env, codex)) notifyTools?.();
        }).catch(() => {}).finally(localDone);
    }
    const server: ServerOptions = {
        name: serverName,
        title: owner ? serverName : 'MCP Events',
        version: VERSION,
        instructions: off ? 'mcp-events is installed but turned off (MCP_EVENTS_OFF=1).' : instructions,
        tools: () => (off ? [] : tools()),
        ...(localReady && { onToolsChanged: (send: () => void) => { notifyTools = send; } }),
        log,
        onClose: () => void stop(),
        async call(name, args, meta, ask) {
            if (localReady && (!Object.keys(table.servers).length ||
                (typeof args.server === 'string' && !Object.hasOwn(table.servers, args.server)))) await localReady;
            if (off || !tools().some(t => t.name === name)) return { text: `${serverName} has no tool by that name.`, isError: true };
            const thread = threadOf(meta);
            const trigger = (meta['x-codex-turn-metadata'] as { turn_trigger?: unknown } | undefined)?.turn_trigger;
            log(`${name} from session ${thread?.slice(0, 8) ?? '(none)'} (turn started by ${typeof trigger === 'string' ? oneLine(trigger, 40) : 'unknown'})`);
            if (!thread) return { text: `${serverName} needs Codex to say which session this call is from (\`_meta.threadId\` on the call), and this call did not. Codex 0.170 or newer says so.`, isError: true };
            // A tool called while the servers are still being looked at waits for them, within reason.
            await Promise.race([discover(), new Promise((r) => setTimeout(r, timeout + 5000).unref())]);
            const label = typeof args.server === 'string' ? args.server : '';
            const login = logins.get(label);
            if (name === loginTool.name) {
                if (!login) return {text:'Choose a configured HTTP server that supports separate sign-in.', isError:true};
                const result = await login.manage(args.action, loginApproval(meta, ask));
                if (result.isError || result.unchanged) return result;
                await Promise.all([...sessions.values()].map(s => s.manager.suspend(label)));
                await connections.get(label)?.close();
                connections.delete(label);
                for (let i = unavailable.length - 1; i >= 0; i--) if (unavailable[i]!.name === label) unavailable.splice(i, 1);
                await look(label, new Set([label]));
                if (connections.has(label)) for (const s of sessions.values()) s.manager.resume(label);
                return result;
            }
            if (name === 'watch_event' && login?.notice) return {text:login.notice, isError:true};
            const s = sessionFor(thread);
            if (!s.manager.owner) s.start();
            // Before anything is handed over: whether the app this call came from shows a wake (meta.ts).
            s.shown(shownBy(meta));
            if (isThePersons(meta)) s.spoke();
            return s.call(name, args);
        }
    };

    // Saved sessions that ended long ago have nobody left to read their events.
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
            if (!any && Date.now() - statSync(dir).mtimeMs > 14 * 24 * 3600 * 1000) rmSync(dir, { recursive: true, force: true });
        }
    } catch {
        // best effort
    }

    // A second process with the same session open (a second window) leaves the watches to the first;
    // if the first goes, this one takes them over.
    const parent = process.ppid;
    const tick = setInterval(() => {
        // Orphaned: whoever started this is gone, and stdin may not say so.
        if (process.ppid !== parent) return void stop();
        for (const s of sessions.values()) {
            if (!s.manager.owner && s.start()) log(`[${s.id.slice(0, 8)}] the process that ran this session's watches has gone; this one runs them now`);
            s.recheck();
        }
    }, 5000);
    tick.unref();

    let stopping = false;
    async function stop(): Promise<void> {
        if (stopping) return;
        stopping = true;
        clearInterval(tick);
        // Whatever happens below, this process ends.
        setTimeout(() => process.exit(0), 8000).unref();
        await Promise.all([...sessions.values()].map((s) => s.stop().catch(() => {})));
        await Promise.all([...connections.values()].map((c) => c.close().catch(() => {})));
        log('stopped');
        process.exit(0);
    }
    process.on('SIGTERM', () => void stop());
    process.on('SIGHUP', () => void stop());
    process.on('SIGINT', () => void stop());
    return server;
}
