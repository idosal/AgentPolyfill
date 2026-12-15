import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { BundleContext, PiHost, Registrations } from './host.ts';
import { familyOff, type Family } from '../../../core/src/bundle/family.ts';
import { readList } from '../../../core/src/bundle/settings.ts';
import { elect } from '../../../core/src/bundle/election.ts';
import { bundleSettings, choose, saved, type ChoiceOptions } from './choices.ts';
import { inventoryChannel, fullChannel, type FullArrival } from './family.ts';
import { packageOf, type Package } from './package.ts';
import type { PiConfig } from './servers.ts';

type Owner<C> = { name: string; key: string; root: string; folder: string; base: string; prefix: string; context: C };
export type OwnerRuntime<T> = { tools: T; stop(withdrawn: string[]): Promise<void> };
type Hide = () => void | Promise<void>;

export type CopyOptions<T, Extra extends object, C extends BundleContext> = ChoiceOptions & {
    toolNames: readonly string[];
    piConfig: PiConfig;
    stateDirectory?: () => string | undefined;
    /** Owner runtimes with their own Pi shutdown hooks close themselves at session end. */
    ownsShutdown?: boolean;
    session?: (base: string, ctx: C) => (ownerPrefix: string) => Extra;
    open: (owner: Owner<C> & Extra, rows: Registrations) => OwnerRuntime<T>;
    publish: (prefix: string, owners: Map<string, T>, ctx: C) => Hide | Promise<Hide>;
};

// The inventory wire fields are shared with installed v1 copies of the same family.
type Member<T, Extra extends object, C extends BundleContext> = Pick<CopyOptions<T, Extra, C>, 'publish'> & {
    pkg: Package; version: string; settings: ReturnType<typeof bundleSettings>; stateKey: string; folder: string;
    registrations: () => Registrations;
    ownRows: (rows: Registrations) => Registrations;
    serve: CopyOptions<T, Extra, C>['open'];
};
type Scan<T, Extra extends object, C extends BundleContext> = { full: boolean; members: Member<T, Extra, C>[] };
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const copyPaths = 'agentpolyfill.pi.bundle-entries.v1';

function oldFull<C extends BundleContext>(pi: PiHost<C>, { family, toolNames }: { family: Family; toolNames: readonly string[] }) {
    return pi.getAllTools().some(t => toolNames.includes(t.name) && packageOf(t.sourceInfo.path)?.name === family.full);
}

function prefixFor<T extends { pkg: Package; stateKey: string }>(family: Family, member: T, members: T[]) {
    const { name } = member.pkg;
    const short = /^[a-z][a-z0-9]{0,22}$/.test(name) && !members.some(m => m !== member && m.pkg.name === name);
    return family.key + '_' + (short ? name : name.replace(/[^a-z0-9]/g, '_').slice(0, 14) + '_' + member.stateKey.slice(0, 16)) + '_';
}

export function registerCopy<T, Extra extends object, C extends BundleContext>(pi: PiHost<C>, entry: string, marker: { name: string; version: string } | undefined, options: CopyOptions<T, Extra, C>) {
    const { family } = options;
    if (marker?.name !== family.marker || !marker.version) return;
    const pkg = packageOf(entry, true);
    if (!pkg) return;
    const entryPath = pkg.path;
    // Pi reports the declaring extension on each registration. Include relocated copies
    // in the exclusion across families, irrespective of the order Pi loads them in.
    pi.events.on(copyPaths, data => { (data as Set<string>).add(entryPath); });
    if (familyOff(family, process.env)) return;
    const skipped = new Set(readList(join(dirname(entryPath), 'bundle.json'), 'skipServers', 4096));
    const self: Member<T, Extra, C> = {
        pkg, version: marker.version, settings: bundleSettings(family, dirname(entryPath)), stateKey: hash(pkg.name + '\0' + pkg.root),
        folder: dirname(entryPath),
        registrations: () => pi.getMcpServers(),
        ownRows: rows => {
            const paths = new Set<string>();
            pi.events.emit(copyPaths, paths);
            return rows.filter(row => !skipped.has(row.name) && packageOf(row.extensionPath, false, paths)?.root === pkg.root);
        },
        serve: options.open, publish: options.publish,
    };
    const channel = inventoryChannel(family);
    pi.events.on(channel, data => { (data as Scan<T, Extra, C>).members.push(self); });
    let lifetime: AbortController | undefined;
    pi.on('session_shutdown', () => lifetime?.abort());
    pi.on('session_start', (_event, ctx) => {
        const scan: Scan<T, Extra, C> = { full: false, members: [] };
        pi.events.emit(channel, scan);
        if (scan.full || scan.members[0] !== self || lifetime || oldFull(pi, options) || !options.piConfig.piRunsMcp(pi.getCommands())) return;
        lifetime = new AbortController();
        // RPC reads dialog responses after startup returns.
        void start(pi, scan.members, ctx, lifetime.signal, options).catch(() => {
            if (!lifetime?.signal.aborted && ctx.hasUI) ctx.ui.notify('Pi could not start ' + family.label + '.', 'warning');
        });
    });
}

async function start<T, Extra extends object, C extends BundleContext>(pi: PiHost<C>, copies: Member<T, Extra, C>[], ctx: C, shutdown: AbortSignal, options: CopyOptions<T, Extra, C>) {
    type Peer = Member<T, Extra, C>;
    const { family } = options;
    const command = family.key + ' preference';
    const takeover = new AbortController();
    const signal = AbortSignal.any([shutdown, takeover.signal]);
    // The root breaks ties between installations with identical names and versions.
    const candidates = copies.map(copy => ({
        copy, owner: copy.pkg.name, version: copy.version, combine: true, permitted: true,
    }));
    candidates.sort((a, b) => a.copy.pkg.root < b.copy.pkg.root ? -1 : a.copy.pkg.root > b.copy.pkg.root ? 1 : 0);
    const sorted = elect(candidates).combined.map(row => row.copy);
    const members = sorted.filter((m, i) => sorted.findIndex(peer => peer.pkg.root === m.pkg.root) === i);
    const home = options.piConfig.agentDir(), base = options.stateDirectory?.() || join(home, family.names.state);
    const choiceFile = (m: Peer) => join(home, family.names.choices, m.stateKey, 'choice');
    function allowed(owner: Peer) {
        const answer = saved(choiceFile(owner));
        return owner.settings.ask ? ctx.hasUI && answer === true : answer !== false;
    }
    const permitted = new Set(members.filter(allowed));
    const active = new Map<Peer, { server: Peer; rows: Registrations; runtime: OwnerRuntime<T> }>();
    const groups = new Map<Peer, { members: Peer[]; hide: Hide }>();
    const failedStarts = new Set<Peer>();
    const extras = options.session?.(base, ctx);

    function failed(owner: Peer) {
        if (signal.aborted || failedStarts.has(owner)) return;
        failedStarts.add(owner);
        if (ctx.hasUI) ctx.ui.notify('Pi could not start ' + family.label + ' for ' + memberLabel(owner) + '.', 'warning');
    }

    function memberLabel(owner: Peer) {
        return members.some(m => m !== owner && m.pkg.name === owner.pkg.name)
            ? owner.pkg.name + '@' + owner.stateKey.slice(0, 16) : owner.pkg.name;
    }

    function serving(owner: Peer) {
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
        const rows = new Map<Peer, Registrations>();
        const observationsForSession = permitted.size ? observations() : [];
        for (const owner of permitted) rows.set(owner, owner.ownRows(observationsForSession));
        const retiring: Promise<void>[] = [];
        for (const [server, group] of groups) {
            if (group.members.some(owner => !permitted.has(owner) || serving(owner) !== server ||
                !isDeepStrictEqual(active.get(owner)?.rows, rows.get(owner) ?? []))) {
                groups.delete(server);
                retiring.push(Promise.resolve(group.hide()));
            }
        }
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
            const prefix = prefixFor(family, server, members);
            const registered = rows.get(owner) ?? [];
            const name = memberLabel(owner);
            const extra = extras?.(prefixFor(family, owner, members));
            let runtime: OwnerRuntime<T>;
            try {
                runtime = server.serve({
                    ...extra as Extra, name, prefix, key: owner.stateKey, base: join(base, owner.stateKey),
                    context: ctx, root: owner.pkg.root, folder: owner.folder,
                }, registered);
            } catch {
                failed(owner);
                continue;
            }
            if (signal.aborted) {
                await runtime.stop(takeover.signal.aborted ? registered.map(row => row.name) : []);
                return;
            }
            active.set(owner, { server, rows: registered, runtime });
            const previous = groups.get(server);
            if (previous) {
                groups.delete(server);
                await previous.hide();
            }
        }
        if (signal.aborted) return;
        for (const server of new Set([...active.values()].map(service => service.server))) {
            if (groups.has(server)) continue;
            const owners = [...active.keys()].filter(m => active.get(m)!.server === server);
            const tools = new Map(owners.map(m => [memberLabel(m), active.get(m)!.runtime.tools]));
            let hide: Hide;
            try {
                const result = server.publish(prefixFor(family, server, members), tools, ctx);
                hide = typeof result === 'function' ? result : await result;
            }
            catch {
                owners.forEach(failed);
                continue;
            }
            if (signal.aborted) { await hide(); return; }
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
        const unavailable = [...failedStarts].filter(owner => permitted.has(owner) && !groups.get(serving(owner))?.members.includes(owner));
        if (unavailable.length) {
            event.systemPromptOptions.sections['mcp_' + family.key.replaceAll('-', '_') + '_bundled_unavailable'] = 'Not available: ' +
                unavailable.map(owner => memberLabel(owner) + ' (bundled ' + family.label + ' could not start)').join(', ');
        }
    });
    function stop(takingOver: boolean) {
        const stopping = [...groups.values()].map(group => group.hide());
        groups.clear();
        for (const { runtime, rows } of active.values()) stopping.push(runtime.stop(takingOver ? rows.map(row => row.name) : []));
        active.clear();
        // A refresh can already be draining a runtime that left the active map.
        pending = Promise.all([pending, ...stopping]).then(() => {});
    }
    const offFull = pi.events.on(fullChannel(family), data => {
        takeover.abort();
        stop(true);
        (data as FullArrival<C>).session = { context: ctx, shutdown, stopped: pending };
    });
    signal.addEventListener('abort', () => { offServers(); offCatalog(); offFull(); }, { once: true });
    pi.on('session_shutdown', () => {
        if (!options.ownsShutdown && !takeover.signal.aborted) stop(false);
        return pending;
    });
    await refresh();
    if (!ctx.hasUI || signal.aborted) return;
    // Families are bundled separately but Pi can show only one foreground picker.
    // Share the queue on this Pi bus. Each family still owns its choices and deadlines.
    const channel = 'agentpolyfill.pi.choice-queue.v1';
    type Queue = { tail: Promise<void> };
    const request: { queue?: Queue } = {};
    pi.events.emit(channel, request);
    const queue = request.queue ?? { tail: Promise.resolve() };
    const offQueue = pi.events.on(channel, data => { (data as typeof request).queue ??= queue; });
    signal.addEventListener('abort', offQueue, { once: true });
    async function updateChoice(owner: Peer, context: C, change = false) {
        if (!change && saved(choiceFile(owner)) !== undefined) return;
        const dialog = queue.tail.then(() => choose(options, choiceFile(owner), memberLabel(owner), context, signal, change));
        queue.tail = dialog.catch(() => {});
        await dialog;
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
    // One Pi picker for all active families. Changes still go through the
    // owning family's normal preference dialog, queue and claim checks.
    const preferences = 'agentpolyfill.pi.preferences.v1';
    type Preference = { label: string; change: (context: C) => Promise<void> };
    const offPreferences = pi.events.on(preferences, data => {
        if (signal.aborted) return;
        for (const owner of members) {
            const state = allowed(owner) ? 'On' : 'Off';
            (data as Preference[]).push({
                label: `${memberLabel(owner)} · ${family.label} · ${state}`,
                change(context) { return updateChoice(owner, context, true); }
            });
        }
    });
    signal.addEventListener('abort', offPreferences, { once: true });
    pi.on('input', async (event, inputCtx) => {
        if (event.source === 'extension' || !inputCtx.hasUI || signal.aborted) return;
        const text = event.text.trim();
        if (text === 'polyfill preferences') {
            const items: Preference[] = [];
            pi.events.emit(preferences, items);
            items.sort((a, b) => a.label.localeCompare(b.label));
            const picker = queue.tail.then(() => inputCtx.ui.select('MCP extensions', items.map(item => item.label), { signal }));
            queue.tail = picker.then(() => {}, () => {});
            const label = await picker.catch(() => undefined);
            if (label && !signal.aborted) await items.find(item => item.label === label)?.change(inputCtx);
            return { action: 'handled' };
        }
        if (!text.startsWith(command) || (text.length > command.length && !/\s/.test(text[command.length]!))) return;
        const owner = members.find(m => text === command + ' ' + memberLabel(m));
        if (!owner) {
            const names = members.map(memberLabel);
            const article = /^[aeiou]/i.test(family.label) ? 'an' : 'a';
            inputCtx.ui.notify(`Expected one plugin with ${article} ${family.label} preference. ` + (names.length > 1
                ? `Type "${command}" and one of: ${names.join(', ')}.`
                : `Type "${command} ${names[0]}".`), 'warning');
            return { action: 'handled' };
        }
        const change = () => updateChoice(owner, inputCtx, true);
        changes = changes.then(change, change);
        // A failed change is reported here and leaves the person's prompt alone.
        try { await changes; }
        catch { inputCtx.ui.notify('Pi could not apply the ' + family.label + ' preference for ' + memberLabel(owner) + '.', 'warning'); }
        return { action: 'handled' };
    });
    await changes;
}
