// mcp-events for OpenCode: a V2 server plugin.
//
// OpenCode loads it into its server, once per location (project folder). It
// adds six tools (`ctx.tool.transform`); a call says, in its executor's
// `sessionID`, which session it is from, and a watch belongs to that session.
// Starting or stopping a watch is put to OpenCode's permission rules first
// (`ctx.permission.assert`). The Events client (polyfills/events/core) connects
// to the MCP servers in OpenCode's configuration, runs the watches, and stores
// every event; then `ctx.session.synthetic` hands the session a message saying
// what is new, which wakes it if it is idle.
//
// An explicit watch first asks OpenCode about this exact server and type.
// Only fallback watches use the shared client and the session's event store.

import { isDeepStrictEqual } from 'node:util';
import { nativePush, sameTrigger, type Request } from './native.ts';
export { NATIVE_EVENTS_TOOL } from './native.ts';
import { EventRechecks } from '../../core/src/bundle/event-rechecks.ts';
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { stateDir } from './state.ts';
import { ownerKey, ownerLabel } from './bundle-settings.ts';
export { stateDir } from './state.ts';
import { join } from 'node:path';
import { EventsConnection, preStandardPolicy } from '../../core/src/events-client.ts';
import { oneLine } from '../../core/src/format.ts';
import { configureHost } from '../../core/src/host.ts';
import { readRelaySettings, withPluginRelay } from '../../core/src/relay.ts';
import { pruneSessions } from '../../core/src/store.ts';
import type { Unavailable } from '../../core/src/tools.ts';
import { describeError, NAME, secrets } from '../../core/src/untrusted.ts';
import { isHttp, type ServerTable } from '../../core/src/upstream.ts';
import { askByDefault, askByDefaultOff } from './consent.ts';
import { OpenCodeServers } from './config.ts';
import type { Context, ToolCallContext } from './opencode.ts';
import { OpenCodeSession, type Wake } from './sessions.ts';
import { VERSION } from './version.ts';
import { ACTIONS, NATIVE_PUSH, OPENCODE } from './words.ts';

const SESSION_ID = /^ses_[A-Za-z0-9_-]{1,120}$/;

/** A name as a permission request shows it: printable ASCII as it is, anything else as `\\u{…}`. */
export const visible = (name: string): string => name.replace(/[^\x20-\x7e]/gu, (c) => `\\u{${c.codePointAt(0)!.toString(16)}}`);

/**
 * What a watch is asked about: the resource `<server>:<event type>`, shown as `visible` writes it, and
 * the rule "Allow always" saves. Only plain names save one: a name a server chose that holds `*` or
 * `?` (a wildcard in OpenCode's rules) or any other character would save a rule wider than what was
 * asked about, or one that reads as something else.
 */
export function watchPermission(server: string, event: string): { resource: string; save: string[] } {
    const resource = `${visible(server)}:${visible(event)}`;
    return { resource, save: NAME.test(server) && NAME.test(event) ? [resource] : [] };
}

/**
 * Characters a permission prompt can't show: controls, line and paragraph separators, interlinear
 * marks, and every default-ignorable code point (tag characters, zero-width and direction marks). The
 * same set as ard-discovery's HIDDEN.
 */
const UNSHOWABLE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\ufff9-\ufffb\u2800\p{Default_Ignorable_Code_Point}]/u;
const MAX_NOTE = 500;
const MAX_ARGUMENTS = 2000;

/**
 * Why a watch's note or filters can't be put to the person, or nothing. What a watch sends the server
 * (its filters) and repeats with every event (its note) is the model's text; OpenCode's TUI shows the
 * call, not an escaped form, so text with characters nobody sees is refused rather than asked about.
 */
export function watchTextProblem(p: { note?: unknown; arguments?: unknown }): string | undefined {
    if (p.note !== undefined) {
        if (typeof p.note !== 'string') return '"note" must be text';
        if (p.note.length > MAX_NOTE) return `"note" must be at most ${MAX_NOTE} characters`;
        if (UNSHOWABLE.test(p.note)) return '"note" holds a control or hidden character, which the question to the user cannot show: write it on one line, in plain text';
    }
    if (p.arguments !== undefined) {
        const json = JSON.stringify(p.arguments);
        if (json === undefined || json.length > MAX_ARGUMENTS) return `"arguments" must be at most ${MAX_ARGUMENTS} characters as JSON`;
        const strings: string[] = [];
        const walk = (v: unknown) => {
            if (typeof v === 'string') strings.push(v);
            else if (Array.isArray(v)) v.forEach(walk);
            else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) (strings.push(k), walk(x));
        };
        walk(p.arguments);
        if (strings.some((x) => UNSHOWABLE.test(x))) return 'a filter in "arguments" holds a control or hidden character, which the question to the user cannot show: use plain text';
    }
    return undefined;
}

function makeLog(base: string) {
    const file = join(base, 'mcp-events.log');
    try {
        if (existsSync(file) && statSync(file).size > 2 * 1024 * 1024) renameSync(file, file + '.1');
        if (!existsSync(file)) writeFileSync(file, '', { mode: 0o600 });
        chmodSync(file, 0o600);
    } catch {
        // logging is best effort
    }
    return (s: string) => {
        try {
            appendFileSync(file, `${new Date().toISOString()} [${process.pid}] ${oneLine(secrets.scrub(s), 600)}\n`);
        } catch {
            // the folder went away
        }
    };
}

/** The saved sessions of one location that have watches. */
function savedSessions(base: string, directory: string): string[] {
    const root = join(base, 'threads');
    const out: string[] = [];
    let names: string[] = [];
    try {
        names = readdirSync(root);
    } catch {
        return out;
    }
    for (const id of names) {
        if (!SESSION_ID.test(id)) continue;
        try {
            const where = JSON.parse(readFileSync(join(root, id, 'location.json'), 'utf8')) as { directory?: unknown };
            if (where.directory !== directory) continue;
            const watches = (JSON.parse(readFileSync(join(root, id, 'watches.json'), 'utf8')) as { watches?: unknown[] }).watches ?? [];
            if (watches.length) out.push(id);
        } catch {
            // nothing saved there
        }
    }
    return out;
}

export type RuntimeScope = {
    owner: string;
    folder?: string;
    namespace: string;
    base: string;
    servers: Pick<OpenCodeServers, 'table' | 'applied'>;
    active(): boolean;
};
export function runtimeEnvironment(hostEnv: NodeJS.ProcessEnv, scope?: Pick<RuntimeScope, 'owner' | 'folder'>) {
    const env = withPluginRelay(hostEnv, scope?.folder, scope?.owner);
    if (!scope) return env;
    const prefix = scope.owner.toUpperCase().replace(/[^A-Z0-9]/g, '_') + '_EVENTS_';
    for (const setting of ['PUBLIC_URL', 'RECEIVER_PORT']) {
        if (env[prefix + setting] !== undefined) env['MCP_EVENTS_' + setting] = env[prefix + setting];
    }
    return env;
}

export async function createRuntime(ctx: Context, hostEnv: NodeJS.ProcessEnv, scope?: RuntimeScope) {
    const env = runtimeEnvironment(hostEnv, scope);
    configureHost(OPENCODE);
    const base = scope?.base ?? stateDir(env);
    mkdirSync(base, { recursive: true, mode: 0o700 });
    const log = makeLog(base);
    const directory = ctx.location.directory;
    log(`mcp-events ${VERSION} for OpenCode ${ctx.app?.version ?? '?'} started in ${directory}`);
    let stopped = false;
    const active = () => !stopped && (!scope || scope.active());
    const calls = new Set<Promise<unknown>>();

    // Watches ask by default, whatever OpenCode's default rules say (consent.ts).
    const consent = askByDefaultOff(ctx.options?.askByDefault, env.MCP_EVENTS_ASK_BY_DEFAULT)
        ? async () => {}
        : await askByDefault(ctx, { actions: [ACTIONS.watch, ACTIONS.unwatch], prefix: scope ? 'mcp-events/' + ownerKey(scope.owner) : 'mcp-events', plugin: scope ? ownerLabel(scope.owner) : 'mcp-events', log });

    secrets.add(env.MCP_EVENTS_RELAY_ACCESS_KEY, readRelaySettings(env)?.accessKey);
    const servers = scope?.servers ?? new OpenCodeServers(ctx);
    const unavailable: Unavailable[] = [];
    let skipped: Record<string, string> = Object.create(null);
    const connections = new Map<string, EventsConnection>();
    const preStandard = preStandardPolicy(env.MCP_EVENTS_PRE_STANDARD);
    const timeout = Number(env.MCP_EVENTS_CONNECT_TIMEOUT_MS ?? 10000);

    const rechecks = new EventRechecks(unavailable);
    let discovery: Promise<void> | undefined;
    const discover = (): Promise<void> =>
        (discovery ??= (async () => {
            if (!active()) return;
            let table: ServerTable & { retry?: boolean };
            try {
                table = await servers.table();
            } catch (e) {
                log(`OpenCode's MCP configuration could not be read (${describeError(e)})`);
                return;
            }
            if (!active()) return;
            skipped = table.skipped;
            unavailable.length = 0;
            for (const [name, why] of Object.entries(skipped)) unavailable.push({ name, why });
            if (table.retry || (!Object.keys(table.servers).length && !Object.keys(table.skipped).length)) {
                // Nothing listed yet (OpenCode may not have applied its configuration): looked at again next time.
                discovery = undefined;
                return;
            }
            log(`OpenCode's MCP configuration: ${Object.keys(table.servers).length} server(s) to look at${Object.keys(table.skipped).length ? `, ${Object.keys(table.skipped).length} left alone` : ''}`);
            for (const cfg of Object.values(table.servers)) {
                if (isHttp(cfg)) {
                    secrets.add(...Object.values(cfg.headers ?? {}));
                    try {
                        const u = new URL(cfg.url);
                        secrets.add(u.password, u.username, ...u.searchParams.values());
                    } catch {
                        // not an address: it will fail to connect
                    }
                } else secrets.add(...Object.values(cfg.env ?? {}));
            }
            await Promise.all(
                Object.entries(table.servers).map(([name, cfg]) => rechecks.start(name, cfg, async (key, defer, retry) => {
                    if (!active()) return;
                    if (retry) {
                        const current = await servers.table();
                        if (!active() || JSON.stringify(current.servers[name]) !== JSON.stringify(cfg)) return;
                    }
                    const c = new EventsConnection(name, cfg, { preStandard: preStandard(name) });
                    c.log = log;
                    try {
                        await c.connect(timeout);
                    } catch {
                        defer(undefined, true);
                        unavailable.push({ name, why: c.error ?? (c.needsSignIn ? 'needs sign-in' : 'could not connect') });
                        log(`${name}: not connected: ${c.error}`);
                        return;
                    }
                    if (!c.declaration) {
                        if (!c.outsideTheSpec) defer();
                        if (c.outsideTheSpec) unavailable.push({ name, why: c.outsideTheSpec });
                        await c.close();
                        return;
                    }
                    try {
                        await c.list();
                        if (!active()) return c.close();
                        connections.set(name, c);
                        for (const s of sessions.values()) s.manager.resume(name);
                        log(`${name}: ${c.eventTypes.length} event type(s) (protocol revision ${c.revision})`);
                    } catch (e) {
                        defer(undefined, true);
                        unavailable.push({ name, why: `events/list failed: ${describeError(e)}` });
                        await c.close();
                    }
                }))
            );
        })());

    const wake: Wake = async (sessionID, text) => {
        if (!active()) return { ok:false, why:'Events is off' };
        try {
            await ctx.session.synthetic({ sessionID,
                text: scope ? `${text.replace('[mcp-events]', () => '[mcp-events] ['+ownerLabel(scope.owner)+']')}\nRead events with ${scope.namespace}_get_event and the declaring plugin ID.` : text,
                description: 'mcp-events: new events', metadata: { source: 'mcp-events', ...(scope && {declaringPlugin:scope.owner}) },
                delivery: 'queue', resume: true });
            return { ok: true };
        } catch (e) {
            // OpenCode names this error (Session.NotFoundError) and gives it no message.
            if (/not ?found/i.test(String((e as { name?: unknown })?.name))) return { ok: false, why: 'OpenCode no longer has this session', unreachable: true };
            return { ok: false, why: `OpenCode did not take the message (${describeError(e)})` };
        }
    };

    const sessions = new Map<string, OpenCodeSession>();
    const sessionFor = (id: string): OpenCodeSession => {
        let s = sessions.get(id);
        if (!s) {
            s = new OpenCodeSession(id, { base, directory, connections, unavailable: () => unavailable, wake, log, env, connectTimeoutMs: timeout });
            sessions.set(id, s);
            s.start();
        }
        return s;
    };

    /** Asks OpenCode's permission rules about a watch (watchPermission); resolves when allowed, and otherwise throws OpenCode's own error. */
    const ask = (call: ToolCallContext, action: string, server: string, event: string, metadata: Record<string, unknown>) => {
        const { resource, save } = watchPermission(server, event);
        return ctx.permission.assert({ sessionID: call.sessionID, agent: call.agent, source: { type: 'tool', messageID: call.messageID, id: call.id }, action, resources: [resource], save, metadata: { ...metadata, server: visible(server), event: visible(event) } });
    };

    const saved = savedSessions(base, directory);
    const ready = () => Promise.race([discover(), new Promise((r) => setTimeout(r, timeout + 5000).unref?.())]);
    const run = async (name: string, p: Record<string, unknown>, call: ToolCallContext): Promise<string> => {
        const live = () => active() && !call.signal.aborted;
        // Restore existing plugin watches before attempting a new native one.
        if (saved.includes(call.sessionID) && !sessions.has(call.sessionID)) await ready();
        if (!live()) return 'The call ended.';
        const s = sessionFor(call.sessionID);
        if (!s.manager.owner) s.start();
        if (name === 'watch_event' && typeof p.server === 'string' && typeof p.event === 'string') {
            const problem = watchTextProblem(p);
            if (problem) return `Error: ${problem}. Nothing was watched.`;
            if (p.arguments !== undefined && (!p.arguments || typeof p.arguments !== 'object' || Array.isArray(p.arguments)))
                return 'Error: "arguments" must be an object.';
            if (p.maxAgeMs !== undefined && !(typeof p.maxAgeMs === 'number' && Number.isSafeInteger(p.maxAgeMs) && p.maxAgeMs > 0))
                return 'Error: "maxAgeMs" must be a positive whole number.';
            if (!s.manager.owner) return 'Error: Another OpenCode process manages this session. Start the watch there.';
            const request = p as Request;
            const { server, event } = request;
            const previous = s.manager.watches.find(w => w.status !== 'ended' && sameTrigger(w, request));
            if (previous) return `Plugin watch ${previous.id} already covers this trigger. Its settings are unchanged. Check list_watches for status.`;
            const approve = (native: boolean) => ask(call, ACTIONS.watch, server, event, {
                arguments: p.arguments ?? {}, note: p.note ?? '',
                ...(native && { delivery: 'OpenCode automation', target: call.sessionID })
            });
            const connection = connections.get(server);
            let expected = connection?.cfg;
            // Re-read the effective entry after permission. In a bundled copy
            // table() also checks the declaring owner and excludes collisions.
            const current = async () => {
                const table = await servers.table();
                const config = Object.hasOwn(table.servers, server) && table.servers[server];
                if (!config) return false;
                expected ??= config;
                return isDeepStrictEqual(expected, config);
            };
            const known = connection?.knownEventTypes.find(t => t.name === event);
            if (!known || known.delivery.includes('push')) {
                const result = await nativePush(ctx, call, request, { active: live, current, approve: () => approve(true) });
                if (result !== undefined) return result;
            }
            if (!live()) return 'The call ended.';
            await ready();
            await rechecks.refresh(name, p);
            if (!live()) return 'The call ended.';
            const fallback = connections.get(server);
            if (scope && !fallback && Object.hasOwn(skipped, server)) return `Error: ${skipped[server]}`;
            // A connection that was lost took the list of event types with it.
            await s.manager.reconnect(server).catch(() => {});
            if (!fallback || !await fallback.find(event))
                return 'Error: Unknown event type. List this server’s events before starting a watch.';
            expected ??= fallback.cfg;
            await approve(false);
            if (!live() || !await current() || !live()) return 'The call ended or the server changed. No watch was started.';
        } else if (name === 'list_event_types') {
            await ready();
            await rechecks.refresh(name, p);
        } else if (name === 'unwatch_event' && typeof p.watch === 'string') {
            if (p.watch.startsWith('aut_')) return 'Manage OpenCode automations with /automation or automation_delete.';
            const w = s.manager.watches.find(x => x.id === p.watch);
            if (w) await ask(call, ACTIONS.unwatch, w.server, w.event, { watch: w.id });
        }
        if (!live()) return 'The call ended.';
        const answer = await s.call(name, p);
        if (answer.isError) return `Error: ${answer.text}`;
        return name === 'list_event_types' ? `${answer.text}\n\n${NATIVE_PUSH}` : answer.text;
    };

    // Parallel calls must not both pass the existing-watch check.
    const starting = new Set<string>();
    const execute = async (name: string, input: unknown, call: ToolCallContext): Promise<string> => {
        if (!active()) return 'Events is off.';
        if (!SESSION_ID.test(call.sessionID)) return 'mcp-events needs an OpenCode session.';
        const p = (typeof input === 'object' && input !== null && !Array.isArray(input) ? input : {}) as Record<string, unknown>;
        const key = name === 'watch_event' ? JSON.stringify([call.sessionID, p.server, p.event]) : undefined;
        if (key && starting.has(key)) return 'A watch request for this event is in progress. Check its result first.';
        if (key) starting.add(key);
        const pending = run(name, p, call);
        calls.add(pending);
        try {
            return await pending;
        } finally {
            if (key) starting.delete(key);
            calls.delete(pending);
        }
    };

    // The person wrote: a session paused at its hourly limit wakes again. Synthetic messages don't run this hook.
    const prompt = await ctx.session.hook('prompt', (event) => {
        sessions.get(event.sessionID)?.spoke();
    });

    // Sessions of this location that had watches when OpenCode last stopped resume from their cursors.
    if (saved.length)
        void servers.applied().then(discover).then(async () => {
            for (const id of saved) {
                if (!active()) return;
                try {
                    await ctx.session.get({ sessionID: id });
                } catch {
                    log(`[${id.slice(-8)}] OpenCode no longer has this session; its watches are left as they were`);
                    continue;
                }
                if (!active()) return;
                const s = sessionFor(id);
                log(`[${id.slice(-8)}] resumed ${s.manager.watches.length} watch(es)${s.manager.owner ? '' : ' (another OpenCode server runs them)'}`);
            }
        });

    try {
        const gone = pruneSessions(base, '');
        if (gone) log(`removed the stored events of ${gone} session(s) not heard from in two weeks`);
    } catch {
        // best effort
    }

    // A second OpenCode server with the same session open leaves the watches to the first; if the first goes, this one takes them over.
    const tick = setInterval(() => {
        if (!active()) return;
        for (const s of sessions.values()) if (!s.manager.owner && s.start()) log(`[${s.id.slice(-8)}] the process that ran this session's watches has gone; this one runs them now`);
        rechecks.revisit(new Set([...sessions.values()].flatMap((s) => s.manager.waitingFor)));
    }, 5000);
    tick.unref?.();

    async function stop() {
        stopped = true;
        clearInterval(tick);
        await prompt.dispose();
        await consent();
        await discovery;
        await Promise.allSettled(calls);
        await Promise.all([...sessions.values()].map((s) => s.stop().catch(() => {})));
        await Promise.all([...connections.values()].map((c) => c.close().catch(() => {})));
        log('stopped');
    }
    return { execute, stop };
}
