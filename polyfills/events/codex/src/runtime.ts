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

import { DiscoveryRetry, discoveryKey } from '../../core/src/bundle/discovery.ts';
import * as oauthClient from '../../core/src/oauth-client.ts';
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { familyOff } from '../../core/src/bundle/family.ts';
import { takeOverWatches } from '../../core/src/bundle/watch-takeover.ts';
import { eventsBundle, eventsFamily } from './events-family.ts';
import { EventsConnection, preStandardPolicy } from '../../core/src/events-client.ts';
import { oneLine } from '../../core/src/format.ts';
import { configureHost } from '../../core/src/host.ts';
import { readRelaySettings, withPluginRelay } from '../../core/src/relay.ts';
import { claimant, pruneSessions, writeAtomic } from '../../core/src/store.ts';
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

    const bundled = join(env.MCP_EVENTS_STATE || codexHome(env), eventsFamily.names.choices);
    const origins = new Map<string, string>();
    const readTable = (rows: unknown[] | 'stdio') => readCodexServers(process.env, log, { pluginScope: owner ?? 'all', inventoryRows: rows, origins });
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

    // Never suppress a saved watch. Negative discovery is keyed by publisher,
    // server label and configuration, independently of watch identity.
    const PROBE_TTL_MS = 60_000;
    const retry = new DiscoveryRetry();
    const waited = new DiscoveryRetry();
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
    function savedServers(thread: string): Set<string> {
        const out = new Set<string>();
        try {
            const state = JSON.parse(readFileSync(join(base, 'threads', thread, 'watches.json'), 'utf8'));
            for (const w of state.watches ?? []) if (typeof w.server === 'string' && w.status !== 'ended') out.add(w.server);
        } catch { /* The normal store handles a missing or invalid file. */ }
        return out;
    }

    async function look(name: string, watched: Set<string>) {
        const cfg = table.servers[name]!;
        const login = logins.get(name);
        const c = new EventsConnection(name, cfg, { preStandard: preStandard(name), httpSession: login });
        c.log = log;
        const key = discoveryKey([owner?.id, name, cfg]);
        if (!watched.has(name) && (retry.blocked(name, key) ||
            (typeof without[key] === 'number' && Date.now() >= without[key]! && Date.now() - without[key]! < PROBE_TTL_MS))) return;
        try {
            await c.connect(timeout);
        } catch {
            unavailable.push({ name, why: login?.notice ?? c.error ?? (c.needsSignIn ? 'needs sign-in' : 'could not connect') });
            log(`${name}: not connected: ${c.error}`);
            return;
        }
        if (!c.declaration) {
            const why = c.outsideTheSpec;
            if (why) {
                unavailable.push({ name, why });
                log(`${name}: ${why}`);
            } else {
                retry.miss(name, key);
                remember(key, false);
            }
            await c.close();
            return;
        }
        try {
            await c.list();
            retry.clear(name);
            remember(key, true);
            if (stopping) { await c.close(); return; }
            connections.set(name, c);
            for (const s of sessions.values()) s.manager.resume(name);
            log(`${name}: ${c.eventTypes.length} event type(s) (protocol revision ${c.revision}${c.declaration === 'pre-standard' ? '; it advertises events in the form from before the standard' : ''})`);
        } catch (e) {
            unavailable.push({ name, why: `events/list failed: ${describeError(e)}` });
            await c.close();
        }
    }
    const probes = new Map<string, Promise<void>>();
    function discover(name: string, watched: Set<string>) {
        if (!Object.hasOwn(table.servers, name) || connections.has(name) || stopping) return;
        const previous = probes.get(name);
        if (previous) return previous;
        for (let i = unavailable.length - 1; i >= 0; i--) if (unavailable[i]!.name === name) unavailable.splice(i, 1);
        const pending = look(name, watched).finally(() => probes.delete(name));
        probes.set(name, pending);
        return pending;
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
                ...[...probes.keys()].filter(name => !connections.has(name)).map(name => ({name, why:'Still checking. Call list_event_types again for an update.'})),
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
            for (const [id] of sessions) {
                const saved = savedServers(id);
                for (const name of saved) if (Object.hasOwn(extra, name)) void discover(name, saved);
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
            const label = typeof args.server === 'string' ? args.server : '';
            // A signed-in server may arrive after local stdio discovery. Wait
            // before the first watch-store claim only if bundles were installed.
            if (!owner && !sessions.has(thread) && localReady && existsSync(bundled)) await localReady;
            if (!owner && !sessions.has(thread) && origins.size) {
                const home = codexHome(env);
                try {
                    takeOverWatches(thread, { host: 'codex', base, bundled,
                        origins, servers: table.servers, allowed: key => eventsBundle.choice(eventsBundle.choiceFile(home, key)) !== 'off' });
                } catch { log('Could not import watches from the bundled installation.'); }
            }
            const saved = savedServers(thread);
            // Resume each saved cursor independently. Named operations wait only for their server.
            const wanted = name === 'list_event_types' ? (label ? [label] : Object.keys(table.servers)) :
                name === 'watch_event' || name === loginTool.name ? [label] : [...saved];
            for (const server of saved) if (!wanted.includes(server)) void discover(server, saved);
            const pending = Promise.all(wanted.map(server => discover(server, saved)));
            let timer: NodeJS.Timeout | undefined;
            try {
                const budget = name === 'list_event_types' ? 1500 : timeout + 5000;
                await Promise.race([pending, new Promise<void>(resolve => { timer = setTimeout(resolve, budget).unref(); })]);
            } finally { clearTimeout(timer); }
            const login = logins.get(label);
            if (name === loginTool.name) {
                if (!login) return {text:'Choose a configured HTTP server that supports separate sign-in.', isError:true};
                const result = await login.manage(args.action, loginApproval(meta, ask));
                if (result.isError || result.unchanged) return result;
                await Promise.all([...sessions.values()].map(s => s.manager.suspend(label)));
                await connections.get(label)?.close();
                connections.delete(label);
                for (let i = unavailable.length - 1; i >= 0; i--) if (unavailable[i]!.name === label) unavailable.splice(i, 1);
                retry.clear(label);
                await discover(label, new Set([label]));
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
        // A server that saved watches wait for (it could not be reached, or offered no events) is asked
        // again without a call, at growing intervals up to five minutes.
        for (const name of new Set([...sessions.values()].flatMap((s) => s.manager.waitingFor))) {
            if (!Object.hasOwn(table.servers, name) || probes.has(name)) continue;
            const key = discoveryKey([owner?.id, name, table.servers[name]]);
            if (waited.blocked(name, key)) continue;
            waited.miss(name, key);
            void discover(name, new Set([name]));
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
