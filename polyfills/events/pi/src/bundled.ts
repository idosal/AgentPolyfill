import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, matchesGlob, relative, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';
import type { ExtensionAPI, ExtensionContext, ToolDefinition } from '@earendil-works/pi-coding-agent';
import type { ServerTable } from '../../core/src/upstream.ts';
import { configureHost } from '../../core/src/host.ts';
import { WakeBudget, wakeLimits } from '../../core/src/wake.ts';
import { BUNDLE_CHANNEL, FULL_CHANNEL, serveEvents, type FullArrival, type OwnerService } from './index.ts';
import { agentDir, parseEntry, piRunsMcp, readPiEntries, shellCommand } from './pi-config.ts';
import { bundleSettings, choose, saved } from './bundle-settings.ts';
import { PI, TOOLS, VERSION } from './words.ts';

export { bundleSettings } from './bundle-settings.ts';

type Package = { name: string; root: string };
type Member = {
    pkg: Package; version: string; settings: ReturnType<typeof bundleSettings>; stateKey: string;
    registrations: ExtensionAPI['getMcpServers'];
    ownRows: (rows: Registrations) => Registrations;
    serve: (service: Omit<OwnerService, 'table'>, rows: Registrations) => ReturnType<typeof serveEvents>;
    publish: (prefix: string, owners: Map<string, ToolDefinition[]>) => () => void;
};
type Scan = { full: boolean; members: Member[] };

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const compare = <T extends string | bigint>(a: T, b: T) => a < b ? -1 : a > b ? 1 : 0;
const packageName = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;

// Pi accepts file paths and glob patterns. A declared extension directory
// contributes its index, or its immediate extension files and child indexes.
function declares(root: string, entries: unknown, path: string): boolean {
    if (!Array.isArray(entries) || !entries.every(e => typeof e === 'string')) return false;
    const matches = (candidate: string, pattern: string) => matchesGlob(candidate, resolve(root, pattern));
    const exact = (pattern: string) => resolve(root, pattern) === path;
    if (entries.some(e => e.startsWith('-') && exact(e.slice(1)))) return false;
    if (!entries.some(e => e.startsWith('+') && exact(e.slice(1))) &&
        entries.some(e => e.startsWith('!') && (matches(path, e.slice(1)) || matchesGlob(basename(path), e.slice(1))))) return false;
    return entries.filter(e => !/^[!+-]/.test(e)).some(e => {
        if (matches(path, e)) return true;
        for (let dir = dirname(path); dir !== root && dir !== dirname(dir); dir = dirname(dir)) {
            if (!matches(dir, e)) continue;
            const rel = relative(dir, path);
            if (rel.split(/[/\\]/).some(s => s.startsWith('.') || s === 'node_modules')) continue;
            const index = ['index.ts', 'index.js'].map(f => join(dir, f)).find(existsSync);
            if (index) return path === index;
            return dirname(path) === dir || (dirname(dirname(path)) === dir && /^index\.(js|ts)$/.test(basename(path)));
        }
        return false;
    });
}

// A nested package and a dependency each have their own declarations. The
// canonical extension path also prevents a link from lending a package origin.
function packageOf(entry: string, bundle = false): Package | undefined {
    try {
        const path = realpathSync(entry);
        for (let dir = dirname(path); dir !== dirname(dir); dir = dirname(dir)) {
            if (basename(dir) === 'node_modules') return;
            const manifest = join(dir, 'package.json');
            if (!existsSync(manifest)) continue;
            const stat = statSync(manifest);
            if (!stat.isFile() || stat.size > 1024 * 1024) return;
            const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
            const entries = pkg.pi?.extensions;
            if (!pkg.pi) continue;
            if (typeof pkg.name !== 'string' || pkg.name.length > 214 || !packageName.test(pkg.name)) return;
            if (bundle ? !Array.isArray(entries) || !entries.some(e => typeof e === 'string' && resolve(dir, e) === path) : !declares(dir, entries, path)) return;
            return { root: dir, name: pkg.name };
        }
    } catch { /* No verified package origin. */ }
}

function precedence(a: Member, b: Member): number {
    const parts = (v: string) => v.split('+')[0]!.match(/^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/)!;
    const x = parts(a.version), y = parts(b.version);
    for (let i = 1; i <= 3; i++) {
        const order = compare(BigInt(y[i]!), BigInt(x[i]!));
        if (order) return order;
    }
    if (!!x[4] !== !!y[4]) return x[4] ? 1 : -1;
    const left = x[4]?.split('.') ?? [], right = y[4]?.split('.') ?? [];
    for (let i = 0; i < Math.min(left.length, right.length); i++) {
        const l = left[i]!, r = right[i]!;
        if (l === r) continue;
        const ln = /^\d+$/.test(l), rn = /^\d+$/.test(r);
        if (ln !== rn) return ln ? 1 : -1;
        return ln ? compare(BigInt(r), BigInt(l)) : compare(r, l);
    }
    return right.length - left.length || compare(a.pkg.name, b.pkg.name) || compare(a.pkg.root, b.pkg.root);
}

function oldFull(pi: ExtensionAPI) {
    // Releases before the inventory handshake register these tools at load.
    return pi.getAllTools().some(t => TOOLS.some(s => s.name === t.name) &&
        packageOf(t.sourceInfo.path)?.name === 'mcp-events');
}

function prefixFor(member: Member, members: Member[]) {
    const { name } = member.pkg;
    const short = /^[a-z][a-z0-9]{0,22}$/.test(name) && !members.some(m => m !== member && m.pkg.name === name);
    return 'events_' + (short ? name : name.replace(/[^a-z0-9]/g, '_').slice(0, 14) + '_' + member.stateKey.slice(0, 16)) + '_';
}

type Registrations = ReturnType<ExtensionAPI['getMcpServers']>;

function ownerTable(ctx: ExtensionContext, registered: Registrations): ServerTable {
    const options = { env: process.env, cwd: ctx.cwd, trusted: ctx.isProjectTrusted(), registered, runCommand: shellCommand };
    const { entries } = readPiEntries(options);
    const table: ServerTable = { servers: Object.create(null), skipped: Object.create(null) };
    for (const [name, { config, source }] of entries) {
        if (source !== 'extension') continue;
        const cfg = parseEntry(name, config, options);
        if (!cfg) continue;
        if ('skip' in cfg) table.skipped[name] = cfg.skip;
        else table.servers[name] = cfg;
    }
    return table;
}

function publishGroup(pi: ExtensionAPI, prefix: string, owners: Map<string, ToolDefinition[]>) {
    const plugins = [...owners.keys()];
    let live = true;
    const definitions: ToolDefinition[] = [];
    for (const [i, spec] of TOOLS.entries()) {
        const single = ['watch_event', 'get_event', 'unwatch_event'].includes(spec.name);
        const schema = spec.parameters;
        const tool: ToolDefinition = {
            name: prefix + spec.name, label: spec.label,
            description: spec.description.replace(/\b(list_event_types|get_event)\b/g, name => prefix + name) + ' Declaring plugins: ' + plugins.join(', ') + '.',
            annotations: spec.annotations,
            parameters: {
                ...schema,
                properties: { ...schema.properties as object, plugin: { type: 'string', enum: plugins, description: 'The plugin that declares the server and owns the watch and event IDs.' } },
                required: [...(schema.required as string[] ?? []), ...(single && plugins.length > 1 ? ['plugin'] : [])],
            } as never,
            async execute(id, params, signal, update, ctx) {
                const { plugin, ...args } = (params ?? {}) as Record<string, unknown>;
                const selected = plugin === undefined ? plugins : plugins.filter(p => p === plugin);
                if (!live || !selected.length || (single && selected.length !== 1)) {
                    return { content: [{ type: 'text', text: 'Choose a declaring plugin from the current Events tools (' + plugins.join(', ') + ').' }], details: {}, isError: true };
                }
                const answers = await Promise.all(selected.map(p => owners.get(p)![i]!.execute(id, args, signal, update, ctx)));
                return { content: answers.flatMap(a => a.content), details: {}, isError: answers.some(a => 'isError' in a && a.isError === true) };
            },
        };
        definitions.push(tool);
        pi.registerTool(tool);
    }
    return () => {
        live = false;
        // Pi retains definitions. Hidden tools are neither declared nor callable.
        for (const tool of definitions) pi.registerTool({ ...tool, exposure: 'hidden' });
    };
}

export function joinBundle(pi: ExtensionAPI, entry: string, version: string) {
    if (process.env.MCP_EVENTS_OFF === '1') return;
    const pkg = packageOf(entry, true);
    if (!pkg) return;
    const self: Member = {
        pkg, version, settings: bundleSettings(dirname(entry)), stateKey: hash(pkg.name + '\0' + pkg.root),
        registrations: () => pi.getMcpServers(),
        ownRows: rows => rows.filter(row => packageOf(row.extensionPath)?.root === pkg.root),
        serve: (service, rows) => serveEvents(pi, { ...service, table: () => ownerTable(service.context, rows) }),
        publish: (prefix, owners) => publishGroup(pi, prefix, owners),
    };
    pi.events.on(BUNDLE_CHANNEL, data => { (data as Scan).members.push(self); });
    let lifetime: AbortController | undefined;
    pi.on('session_shutdown', () => lifetime?.abort());
    pi.on('session_start', (_event, ctx) => {
        const scan: Scan = { full: false, members: [] };
        pi.events.emit(BUNDLE_CHANNEL, scan);
        if (scan.full || scan.members[0] !== self || lifetime || oldFull(pi) || !piRunsMcp(pi.getCommands())) return;
        lifetime = new AbortController();
        // RPC reads dialog responses after startup returns.
        void start(pi, scan.members, ctx, lifetime.signal).catch(() => {
            if (!lifetime?.signal.aborted && ctx.hasUI) ctx.ui.notify('Pi could not start Events.', 'warning');
        });
    });
}

async function start(pi: ExtensionAPI, copies: Member[], ctx: ExtensionContext, shutdown: AbortSignal) {
    const takeover = new AbortController();
    const signal = AbortSignal.any([shutdown, takeover.signal]);
    configureHost(PI);
    copies.sort(precedence);
    const members = copies.filter((m, i) => copies.findIndex(peer => peer.pkg.root === m.pkg.root) === i);
    const home = agentDir(), base = process.env.MCP_EVENTS_STATE || join(home, 'mcp-events');
    const choiceFile = (m: Member) => join(home, 'mcp-events-choices', m.stateKey, 'choice');
    function allowed(owner: Member) {
        const answer = saved(choiceFile(owner));
        return owner.settings.ask ? ctx.hasUI && answer === true : answer !== false;
    }
    const permitted = new Set(members.filter(allowed));
    const active = new Map<Member, { server: Member; rows: Registrations; runtime: ReturnType<typeof serveEvents> }>();
    const groups = new Map<Member, { members: Member[]; hide: () => void }>();
    const failedStarts = new Set<Member>();
    let budget: WakeBudget | undefined;

    function memberLabel(owner: Member) {
        return members.some(m => m !== owner && m.pkg.name === owner.pkg.name)
            ? owner.pkg.name + '@' + owner.stateKey.slice(0, 16) : owner.pkg.name;
    }

    function serving(owner: Member) {
        return owner.settings.combine ? members.find(m => permitted.has(m) && m.settings.combine) ?? owner : owner;
    }

    let latest: Registrations | undefined;
    function observations(): Registrations {
        if (latest) return latest;
        const seen = new Map<string, Registrations[number]>();
        for (const copy of members) {
            try { for (const row of copy.registrations()) seen.set(row.name, row); }
            catch { /* Other copies still report their registrations. */ }
        }
        return [...seen.values()];
    }

    async function reconcile() {
        if (signal.aborted) return;
        const rows = new Map<Member, Registrations>();
        const observationsForSession = permitted.size ? observations() : [];
        for (const owner of permitted) rows.set(owner, owner.ownRows(observationsForSession));
        for (const [server, group] of groups) {
            if (group.members.some(owner => !permitted.has(owner) || serving(owner) !== server ||
                !isDeepStrictEqual(active.get(owner)?.rows, rows.get(owner) ?? []))) {
                group.hide();
                groups.delete(server);
            }
        }
        const retiring: Promise<void>[] = [];
        for (const [owner, service] of active) {
            if (!permitted.has(owner) || service.server !== serving(owner) || !isDeepStrictEqual(service.rows, rows.get(owner) ?? [])) {
                active.delete(owner);
                const kept = rows.get(owner) ?? [];
                const revoked = service.rows.filter(old => !kept.some(row => isDeepStrictEqual(row, old)));
                retiring.push(service.runtime.stop(revoked.map(row => row.name)));
            }
        }
        // Close upstreams and release the declaring owner's cursors before takeover.
        if (retiring.length) await Promise.all(retiring);
        for (const owner of permitted) {
            if (signal.aborted || active.has(owner)) continue;
            const server = serving(owner);
            const prefix = prefixFor(server, members);
            if (!budget) {
                const folder = join(base, 'bundled', 'wake', hash(ctx.sessionManager.getSessionId()));
                mkdirSync(folder, { recursive: true, mode: 0o700 });
                budget = new WakeBudget(wakeLimits(process.env), join(folder, 'wakes.json'));
            }
            const registered = rows.get(owner) ?? [];
            const ownPrefix = prefixFor(owner, members);
            const name = memberLabel(owner);
            const transport = ownPrefix.toUpperCase();
            const env = { ...process.env };
            if (env[transport + 'PUBLIC_URL'] || env[transport + 'RECEIVER_PORT']) {
                env.MCP_EVENTS_PUBLIC_URL = env[transport + 'PUBLIC_URL'];
                env.MCP_EVENTS_RECEIVER_PORT = env[transport + 'RECEIVER_PORT'];
            }
            let runtime: ReturnType<typeof serveEvents>;
            try {
                runtime = server.serve({
                    name, env, prefix, key: owner.stateKey, base: join(base, 'bundled', owner.stateKey),
                    context: ctx, budget,
                }, registered);
            } catch {
                if (!signal.aborted && !failedStarts.has(owner)) {
                    failedStarts.add(owner);
                    if (ctx.hasUI) ctx.ui.notify('Pi could not start Events for ' + name + '.', 'warning');
                }
                continue;
            }
            if (signal.aborted) {
                await runtime.stop(takeover.signal.aborted ? registered.map(row => row.name) : []);
                return;
            }
            active.set(owner, { server, rows: registered, runtime });
            groups.get(server)?.hide();
            groups.delete(server);
        }
        if (signal.aborted) return;
        for (const { server } of active.values()) {
            if (groups.has(server)) continue;
            const owners = [...active.keys()].filter(m => active.get(m)!.server === server);
            const tools = new Map(owners.map(m => [memberLabel(m), active.get(m)!.runtime.tools]));
            const hide = server.publish(prefixFor(server, members), tools);
            if (signal.aborted) { hide(); return; }
            groups.set(server, { members: owners, hide });
        }
    }

    let pending = Promise.resolve();
    function refresh() {
        pending = pending.then(reconcile, reconcile);
        return pending;
    }
    const offServers = pi.on('mcp_servers_change', event => {
        latest = event.servers;
        return refresh();
    });
    const offCatalog = pi.on('before_agent_start', event => {
        if (signal.aborted) return;
        const unavailable = [...failedStarts].filter(owner => permitted.has(owner) && !active.has(owner));
        if (unavailable.length) {
            event.systemPromptOptions.sections.mcp_events_bundled_unavailable = 'Not available: ' +
                unavailable.map(owner => memberLabel(owner) + ' (bundled Events could not start)').join(', ');
        }
    });
    const offFull = pi.events.on(FULL_CHANNEL, data => {
        takeover.abort();
        for (const group of groups.values()) group.hide();
        groups.clear();
        // A refresh can already be draining a runtime that left the active map.
        const stopping = [...active.values()].map(({ runtime, rows }) => runtime.stop(rows.map(row => row.name)));
        active.clear();
        pending = Promise.all([pending, ...stopping]).then(() => {});
        (data as FullArrival).session = { context: ctx, shutdown, stopped: pending };
    });
    signal.addEventListener('abort', () => { offServers(); offCatalog(); offFull(); }, { once: true });
    pi.on('session_shutdown', () => pending);
    await refresh();
    if (!ctx.hasUI || signal.aborted) return;
    async function updateChoice(owner: Member, context: ExtensionContext, change = false) {
        await choose(choiceFile(owner), memberLabel(owner), context, signal, change);
        const on = allowed(owner);
        if (signal.aborted || (!change && on === permitted.has(owner))) return;
        if (on) permitted.add(owner);
        else permitted.delete(owner);
        await refresh();
    }
    // An unanswered dialog cannot hold up owners whose preferences permit them.
    let changes = (async () => {
        for (const owner of members) {
            if (signal.aborted) return;
            if (owner.settings.ask) await updateChoice(owner, ctx);
        }
    })();
    pi.on('input', async (event, inputCtx) => {
        if (event.source === 'extension' || !inputCtx.hasUI || signal.aborted) return;
        const text = event.text.trim();
        if (!/^events preference(?:\s|$)/.test(text)) return;
        const owner = members.find(m => text === 'events preference ' + memberLabel(m));
        if (!owner) {
            const names = members.map(memberLabel);
            inputCtx.ui.notify('Expected one plugin with an Events preference. ' + (names.length > 1
                ? `Type "events preference" and one of: ${names.join(', ')}.`
                : `Type "events preference ${names[0]}".`), 'warning');
            return { action: 'handled' };
        }
        const change = () => updateChoice(owner, inputCtx, true);
        changes = changes.then(change, change);
        // A failed change is reported here and leaves the person's prompt alone.
        try { await changes; }
        catch { inputCtx.ui.notify('Pi could not apply the Events preference for ' + memberLabel(owner) + '.', 'warning'); }
        return { action: 'handled' };
    });
    await changes;
}

export default function bundled(pi: ExtensionAPI) {
    joinBundle(pi, fileURLToPath(import.meta.url), VERSION);
}
