import { createHash, randomBytes } from 'node:crypto';
import { existsSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { claimOwners, ownerBase } from './claims.ts';
import { workspaceWarning } from './hooks.ts';
import { choiceCommand } from './choice.ts';
import type { Policy } from './index.ts';
import { ownerScope, type View } from './view.ts';
import type { LocalLock, Service } from './types.ts';

const failed = (text: string) => ({ text, isError: true });
function redeem(kit: Policy, s: View, name: string, args: Record<string, unknown>, digest?: string) {
    const nonce = args.agentpolyfill_ticket;
    if (typeof nonce !== 'string' || !/^[0-9a-f]{32}$/.test(nonce)) return { ok: false as const, why: 'The call needs an approval ticket.' };
    // Only one transport can rename the issued ticket. Turn revocation still sees the renamed file.
    const base = kit.gateBase(s);
    const file = (token: string) => join(base, 'tickets', createHash('sha256').update(token).digest('hex') + '.json');
    const claimed = randomBytes(16).toString('hex');
    try { renameSync(file(nonce), file(claimed)); }
    catch { return { ok: false as const, why: 'The approval ticket is unavailable.' }; }
    return kit.host.redeemConversation(base, name, { ...args, agentpolyfill_ticket: claimed }, kit.serverName(s.owner), digest);
}

export async function start(kit: Policy, service: Service, s: View, inspect: () => ReturnType<Policy['inspect']>, attended: boolean) {
    const reload = () => inspect().view;
    const { options, host, offer, enable } = kit;
    const { label } = options.family;
    const { background } = service;
    const parent = process.ppid;
    async function registry() {
        const view = reload();
        const copies = view?.copies ?? [];
        const roster = await claimOwners(view?.listing, s.owner, copies);
        // A host can open multiple MCP transports before identifying any conversation.
        // A sibling transport for this same publisher may advertise its names. Only the
        // conversation claim below gives a particular process permission to serve them.
        for (const copy of copies) {
            if (copy.permitted && !roster.owners.includes(copy.owner) && (await roster.store?.read(copy.owner))?.holder === s.owner)
                roster.owners.push(copy.owner);
        }
        return roster;
    }
    let roster = s.self.permitted ? await registry() : undefined;
    const sessions = new Map<string, { store: View['listing']; held: Set<string>; local: Map<string, LocalLock> }>();
    let closing = false;
    function members(view: View | undefined) {
        if (!view?.self.permitted) return [];
        return view.copies.filter(c => (view.listing ? roster?.owners.includes(c.owner) : c.owner === s.owner) &&
            c.permitted && (c.owner === s.owner || c.combine && view.self.combine));
    }
    async function acquire(id: string, owners: string[], shared: boolean) {
        let session = sessions.get(id);
        if (!session) { session = { store: shared ? kit.sharedClaims(join(s.base, 'claims'), id, s.owner) : undefined, held: new Set(), local: new Map() }; sessions.set(id, session); }
        let selected = owners.filter(owner => owner === s.owner);
        if (shared && session.store) {
            const missing = owners.filter(owner => !session.held.has(owner));
            if (missing.length) for (const owner of await session.store.takeMany(missing)) session.held.add(owner);
            selected = owners.filter(owner => session.held.has(owner));
        }
        // Both modes use the same per-publisher lock, including during a change of store permissions.
        for (const owner of selected) {
            if (session.local.has(owner)) continue;
            const dir = join(ownerBase(s.base, owner), 'service', id);
            const local = host.localLock(dir, label + ' service');
            if (local.claim(id).owner) session.local.set(owner, local);
        }
        return selected.filter(owner => session.local.has(owner));
    }
    const inFlight = new Set<ReturnType<typeof dispatch>>();
    async function dispatch(name: string, args: Record<string, unknown>) {
        kit.startup.end();
        const { view, reasons } = inspect();
        if (!view || closing || !kit.names.includes(name)) return failed(reasons[0] ?? label + ' is unavailable.');
        const ownArgs = host.ownArgs(args);
        const digest = name === 'enable' ? undefined :
            service.ticketDigest?.(name, ownArgs, members(view).map(copy => ownerScope(view, copy)));
        const ticket = redeem(kit, s, name, args, digest);
        if (!ticket.ok) return failed(ticket.why);
        const block = join(s.base, 'workspace-full', ticket.conversationId);
        if (existsSync(block)) {
            // Previous copies and confirmed full installations leave an empty marker.
            try { if (statSync(block).size === 'unverified'.length) return failed(workspaceWarning(label)); } catch {}
            return failed(`The full ${label} plugin serves this conversation.`);
        }
        if (name === 'enable') {
            if (!attended || !reload()?.self.ask || ticket.surface !== 'cli' || !ticket.generation ||
                !await kit.approve(s.base, s.owner, ticket.generation)) return failed('The approval is no longer current.');
            roster = await registry();
            return { text: `${label} is on for ${s.owner}. Reopen the conversation.\nTo turn it off, run ${choiceCommand(s.self.entry, 'off')}` };
        }
        const eligible = (current: View) => members(current).filter(c =>
            !c.ask || ticket.surface === 'app' || ticket.surface === 'cli' && attended);
        const allowed = eligible(view);
        const held = await acquire(ticket.conversationId, allowed.map(c => c.owner), !!view.listing && !!roster?.store);
        const currentScopes = () => {
            const fresh = reload();
            return fresh ? eligible(fresh).filter(copy => held.includes(copy.owner)).map(copy => ownerScope(fresh, copy)) : [];
        };
        const owners = currentScopes();
        if (!owners.length) return failed('No permitted plugin serves that selection.');
        if (service.ticketDigest && service.ticketDigest(name, ownArgs, owners) !== digest)
            return failed('The approved configuration has changed.');
        return service.serveOwners(owners, {
            name, args: ownArgs, conversationId: ticket.conversationId, surface: ticket.surface,
            currentScopes,
            conversationEnabled: id => !existsSync(join(s.base, 'workspace-full', id))
        });
    }
    const quiet = !roster?.owners.length && !offer(s, attended);
    const server = host.serve({
        name: kit.serverName(s.owner), title: label + ' for ' + s.owner, version: service.version, endAfterList: quiet,
        instructions: service.instructions,
        tools() {
            // A family can look again within the same answer, so the shared list ends after it.
            setImmediate(kit.startup.end);
            const view = reload();
            if (members(view).length) return options.tools;
            return view && offer(view, attended) ? [enable] : [];
        },
        call(name, args) {
            if (closing) return Promise.resolve(failed(label + ' is stopping.'));
            const operation = dispatch(name, args).finally(() => inFlight.delete(operation));
            inFlight.add(operation);
            return operation;
        },
        onClose: () => void close()
    });
    const tick = setInterval(async () => {
        if (closing) return;
        if (process.ppid !== parent) return void close();
        if (!background || !background.owners().length) return;
        const view = reload();
        if (!view) return void close();
        const active = members(view);
        for (const owner of background.owners()) {
            if (!active.some(c => c.owner === owner)) {
                await background.stop(owner);
                for (const session of sessions.values()) {
                    session.local.get(owner)?.release();
                    session.local.delete(owner);
                }
            }
            else background.tick(owner);
        }
    }, 5000);
    tick.unref();
    async function close() {
        if (closing) return;
        closing = true; clearInterval(tick); server.close();
        const timer = setTimeout(() => process.exit(0), 8000);
        try {
            await Promise.allSettled(inFlight);
            if (background) await Promise.all(background.owners().map(owner => background.stop(owner)));
            for (const { store, held, local } of sessions.values()) {
                for (const lock of local.values()) lock.release();
                for (const owner of held) await store?.release(owner);
            }
            if (roster) for (const owner of roster.owners) await roster.store?.release(owner);
        } finally { clearTimeout(timer); process.exit(0); }
    }
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.once(signal, () => void close());
}
