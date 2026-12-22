import { appendFileSync, existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { EventRechecks } from '../../core/src/bundle/event-rechecks.ts';
import { EventsConnection, preStandardPolicy } from '../../core/src/events-client.ts';
import { oneLine } from '../../core/src/format.ts';
import { ProjectState, Spool } from '../../core/src/store.ts';
import { createTools, type Unavailable } from '../../core/src/tools.ts';
import { describeError, secrets } from '../../core/src/untrusted.ts';
import { WatchManager } from '../../core/src/watcher.ts';
import { isHttp, type ServerTable } from '../../core/src/upstream.ts';
import { readRelaySettings } from '../../core/src/relay.ts';
import { serve } from '../../codex/src/mcp-server.ts';
import { ownArgs, type Surface } from '../../../server-cards/antigravity/src/gate.ts';
import { readServers } from './config.ts';
import { redeemConversation } from './conversation.ts';
import { pending, recordSurface, requestWake } from './pending.ts';
import { milliseconds, settings } from './settings.ts';
import { wakeAvailability } from './sidecar.ts';
import { INSTRUCTIONS, TOOLS, VERSION } from './words.ts';

export function logger(base: string) {
    const file = join(base, 'mcp-events.log');
    return (line: string) => {
        try {
            if (existsSync(file) && statSync(file).size > 2 * 1024 * 1024) renameSync(file, `${file}.1`);
            if (!existsSync(file)) writeFileSync(file, '', { mode: 0o600 });
            appendFileSync(file, `${new Date().toISOString()} [${process.pid}] ${oneLine(secrets.scrub(line), 600)}\n`);
        } catch {}
    };
}

export function eventsRuntime(base: string, env: NodeJS.ProcessEnv, log: (s: string) => void,
    read: (names: Set<string>) => ServerTable, off: () => boolean, publisher?: string, sessionEnabled = (_id: string) => true,
    inventoryIssues?: () => Record<string, string>) {
    const pluginNames = new Set<string>();
    const table = off() ? { servers: {}, skipped: {} } : read(pluginNames);
    const connections = new Map<string, EventsConnection>();
    const unavailable: Unavailable[] = Object.entries(table.skipped).map(([name, why]) => ({ name, why }));
    const timeout = Math.max(1, milliseconds(env.MCP_EVENTS_CONNECT_TIMEOUT_MS, 10000));
    const preStandard = preStandardPolicy(env.MCP_EVENTS_PRE_STANDARD);
    secrets.add(env.MCP_EVENTS_RELAY_ACCESS_KEY, readRelaySettings(env)?.accessKey);
    for (const cfg of Object.values(table.servers)) {
        if (isHttp(cfg)) {
            secrets.add(...Object.values(cfg.headers ?? {}));
            try { const u = new URL(cfg.url); secrets.add(u.username, u.password, ...u.searchParams.values()); } catch {}
        } else secrets.add(...Object.values(cfg.env ?? {}));
    }
    const rechecks = new EventRechecks(unavailable);
    let discovering: Promise<void> | undefined;
    let stopping = false;
    const discover = () => discovering ??= Promise.all(Object.entries(table.servers).map(([name, cfg]) => rechecks.start(name, cfg, async (_key, defer) => {
        const eligible = () => !stopping && !off() && table.servers[name] === cfg;
        if (!eligible()) return;
        const c = new EventsConnection(name, cfg, { preStandard: preStandard(name) });
        c.log = log;
        try {
            await c.connect(timeout);
            if (!c.declaration) {
                if (c.outsideTheSpec) unavailable.push({ name, why: c.outsideTheSpec });
                else defer();
                await c.close(); return;
            }
            await c.list();
            if (!eligible()) { await c.close(); return; }
            connections.set(name, c);
            for (const s of sessions.values()) s.manager.resume(name);
        } catch (e) {
            defer(undefined, true);
            unavailable.push({ name, why: c.error ?? describeError(e) });
            await c.close();
        }
    }))).then(() => {});

    const sessions = new Map<string, { manager: WatchManager; tools: ReturnType<typeof createTools> }>();
    let refreshing: Promise<void> | undefined;
    function checkPlugins(): Promise<void> | undefined {
        if (refreshing || !pluginNames.size) return refreshing;
        const enabled = new Set<string>();
        const current = read(enabled);
        const removed = [...pluginNames].filter(n => !enabled.has(n) || !isDeepStrictEqual(table.servers[n], current.servers[n]));
        if (!removed.length) return;
        refreshing = Promise.all(removed.map(async name => {
            pluginNames.delete(name);
            delete table.servers[name];
            await Promise.all([...sessions.values()].map(s => s.manager.suspend(name)));
            const conn = connections.get(name);
            connections.delete(name);
            await conn?.close();
        })).then(() => {}).finally(() => { refreshing = undefined; });
        return refreshing;
    }
    const session = (id: string) => {
        let s = sessions.get(id);
        if (!s) {
            const project = new ProjectState(base, `Antigravity conversation ${id}`, { dir: join(base, 'threads', id) });
            const spool = new Spool(base, id);
            const manager = new WatchManager({ connections, project, spool, session: id, env, log, connectTimeoutMs: timeout, redact: secrets });
            spool.onAppend = () => { try { requestWake(base, id, env); } catch { log('could not write a wake request; events remain stored'); } };
            s = { manager, tools: createTools(() => [...connections.values()], () => unavailable.concat(Object.entries(inventoryIssues?.() ?? {}).map(([name, why]) => ({ name, why }))), manager) };
            sessions.set(id, s);
        }
        s.manager.start();
        if (pending(base, id)?.delivery.pending) requestWake(base, id, env);
        return s;
    };
    return {
        async call(name: string, args: Record<string, unknown>, id: string, surface: Surface) {
            if (!sessionEnabled(id)) return {text:'Events is unavailable in this conversation.',isError:true};
            if (!discovering) await checkPlugins();
            await discover();
            await rechecks.refresh(name, args);
            await checkPlugins();
            if (stopping || off() || !sessionEnabled(id)) return { text: 'mcp-events is turned off.', isError: true };
            try { recordSurface(base, id, surface); } catch { log('could not record where the conversation lives'); }
            const r = await session(id).tools.call(name, ownArgs(args));
            if (name !== 'list_watches' && name !== 'watch_event') return r;
            let last = '';
            try { const error = JSON.parse(readFileSync(join(base, 'sessions', id, 'wake-error.json'), 'utf8')); if (typeof error.why === 'string') last = ` Last wake: ${oneLine(error.why, 200)}.`; } catch {}
            return { ...r, text: `${r.text}\n\n${wakeAvailability(base, Date.now(), surface, publisher)}${last}` };
        },
        tick() {
            if ([...sessions.values()].some(s => s.manager.watches.length)) void checkPlugins();
            rechecks.revisit(new Set([...sessions.values()].flatMap(s => s.manager.waitingFor)));
            for (const [id, s] of sessions) {
                if (!sessionEnabled(id)) {
                    sessions.delete(id);
                    void s.manager.stop();
                } else if (!s.manager.owner) session(id);
            }
        },
        async stop() {
            stopping = true;
            await discovering;
            await Promise.all([...sessions.values()].map(s => s.manager.stop().catch(() => {})));
            await Promise.all([...connections.values()].map(c => c.close().catch(() => {})));
            sessions.clear(); connections.clear();
        }
    };
}

export function runServer(base: string, env: NodeJS.ProcessEnv, log: (s: string) => void) {
    const off = () => settings(base).MCP_EVENTS_OFF === '1';
    const runtime = eventsRuntime(base, env, log, names => readServers(env, names), off);
    let stopping = false;
    const names = new Set(TOOLS.map(t => t.name));
    const server = serve({
        name: 'mcp-events', title: 'MCP Events', version: VERSION,
        instructions: off() ? 'mcp-events is turned off (MCP_EVENTS_OFF=1).' : INSTRUCTIONS,
        tools: () => off() ? [] : TOOLS,
        log, onClose: () => void stop(),
        async call(name, args) {
            if (off() || !names.has(name)) return { text: 'mcp-events is turned off or has no tool by that name.', isError: true };
            const ticket = redeemConversation(base, name, args);
            if (!ticket.ok) return { text: 'Call refused: ' + ticket.why + '.', isError: true };
            return runtime.call(name, args, ticket.conversationId, ticket.surface);
        }
    });
    const parent = process.ppid;
    const tick = setInterval(() => {
        if (process.ppid !== parent) return void stop();
        if (off()) void runtime.stop();
        else runtime.tick();
    }, 5000);
    tick.unref();
    async function stop() {
        if (stopping) return;
        stopping = true; clearInterval(tick); server.close();
        setTimeout(() => process.exit(0), 8000).unref();
        await runtime.stop();
        log('stopped'); process.exit(0);
    }
    process.on('SIGTERM', () => void stop()); process.on('SIGINT', () => void stop()); process.on('SIGHUP', () => void stop());
    process.on('unhandledRejection', e => log(`unexpected failure: ${describeError(e)}`));
    log(`mcp-events ${VERSION} for Antigravity started${off() ? ' (turned off)' : ''}`);
}
