import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readList } from '../../../core/src/bundle/settings.ts';
import { familyOff } from '../../../core/src/bundle/family.ts';
import { allocate, inventory, type Member } from './bundle.ts';
import { localLock, sharedClaims } from './bundle-lock.ts';
import { LookupFailure, notice, pluginListFailure, warn } from './diagnostics.ts';
import { choice } from './choice.ts';
import { copilotHome, startupRows, THREAD_ID } from './host.ts';
import { inspect } from './inspect.ts';
import { declaredServers, installedRows } from './servers.ts';
import { rendezvous, requestInventory } from './session-inventory.ts';
import type { BundleOptions, BundleSession, Dispatch, OwnerScope } from './types.ts';

export { defineFamily, type Family } from '../../../core/src/bundle/family.ts';
export { inventory, allocate, type CopilotFamily, type Member } from './bundle.ts';
export { sharedClaims, localLock } from './bundle-lock.ts';
export { copilotHome, serverTerminalOpen, startedByClaudeCode } from './host.ts';
export { askServerOwner, type SelectChoice } from './question.ts';
export { installedPlugins, runChoice } from './choice-cli.ts';
export type { BundleOptions, BundleSession, BundleTool, Dispatch, OwnerScope, ToolResult } from './types.ts';

export function createCopilotBundle<S extends BundleSession>(options: BundleOptions<S>) {
    return { inspect: () => inspect(options), run: () => run(options) };
}

async function run<S extends BundleSession>(options: BundleOptions<S>) {
    const { family, moduleUrl } = options;
    if (familyOff(family, process.env)) return;
    const home = copilotHome(process.env), id = process.env.SESSION_ID;
    if (!id || !THREAD_ID.test(id)) return;
    const folder = realpathSync(dirname(fileURLToPath(moduleUrl)));
    let members;
    try {
        members = inventory(family, await requestInventory(family, rendezvous(family, home, id, folder)), home);
    } catch (e) {
        if (!(e instanceof LookupFailure)) throw e;
        await reportStartup(e);
        return;
    }

    async function reportStartup(error: LookupFailure) {
        let session;
        try { session = await options.joinSession({}); } catch { warn(error.message); return; }
        if (session.sessionId !== id) return;
        try {
            const current = inventory(family, await startupRows(session), home, folder).find(m => m.folder === folder);
            if (!current || choice(family, home, current.key) === 'off') return;
        } catch { /* The failed lookup cannot authorize tools. */ }
        await notice(session, error.message);
    }
    const self = members.find(m => m.folder === folder);
    if (!self?.permitted) return;
    const sessionKey = id.toLowerCase();
    const starting = 'starting:' + process.pid;
    const store = sharedClaims(family, home, sessionKey, self.owner);
    const claims = await store?.take(starting).catch(() => false) ? store : undefined;
    const locked = new Map<Member, () => void>();
    const release = async (owner: Member) => {
        const unlock = locked.get(owner);
        if (!unlock) return;
        locked.delete(owner);
        unlock();
        await claims?.release('owner:' + owner.owner);
    };
    try {
        const targets = claims ? await allocate(self, members, claims) : [self];
        for (const owner of targets) {
            const unlock = localLock(family, home, sessionKey, 'owner:' + owner.owner);
            if (unlock) locked.set(owner, unlock);
            else await claims?.release('owner:' + owner.owner);
        }
        if (locked.size) return await serve(options, home, id, self, [...locked.keys()], release);
        // A healthy secondary extension must stay joined. The launcher exits on
        // a falsy return and Copilot records that exit as an extension failure.
        return await options.joinSession({});
    } catch (e) {
        for (const owner of locked.keys()) await release(owner);
        if (e instanceof LookupFailure) { await reportStartup(e); return; }
        throw e;
    } finally { await claims?.release(starting); }
}

async function serve<S extends BundleSession>(options: BundleOptions<S>, home: string, id: string,
    leader: Member, owned: Member[], release: (owner: Member) => Promise<void>) {
    const { family } = options;
    const stops: (() => Promise<void>)[] = [];
    let dispatch: Dispatch | undefined;
    let ready!: () => void;
    const initialized = new Promise<void>(resolve => { ready = resolve; });
    let closing = false;
    const active = new Set<Promise<unknown>>();
    let reason: string | undefined;
    const failed = (name: string, message: string) => options.unavailable?.(name, message) ??
        { textResultForLlm: message, resultType: 'failure' as const };
    const tools = options.tools(leader.owner, owned.map(m => m.owner), async (name, args) => {
        await initialized;
        if (closing || !dispatch) return reason ? failed(name, reason) :
            { textResultForLlm: family.label + ' access ended.', resultType: 'failure' };
        const result = dispatch(name, args);
        active.add(result);
        try {
            const answer = await result;
            return reason ? failed(name, reason) : answer;
        } finally { active.delete(result); }
    });
    const additionalContext = options.context?.(leader.owner, owned.map(m => m.owner));
    const session = await options.joinSession(additionalContext ? { tools, hooks: { onSessionStart: async () => ({ additionalContext }) } } : { tools });
    const listing = async (startup = false) => {
        try {
            const members = inventory(family, startup ? await startupRows(session) : await installedRows(session.rpc), home, leader.folder);
            reason = undefined;
            return members;
        } catch (e) {
            const message = (e instanceof LookupFailure ? e : pluginListFailure()).message;
            reason = message;
            await notice(session, message);
            return [];
        }
    };
    let stopping: Promise<void> | undefined;
    function stop() {
        closing = true;
        return stopping ??= (async () => {
            await initialized;
            for (const signal of signals) process.removeListener(signal, end);
            await Promise.allSettled(active);
            for (const close of stops) await close();
            for (const owner of owned) await release(owner);
        })();
    }
    const end = () => {
        if (closing) return;
        // A pending dialog may never return. Process exit also invalidates the claims.
        setTimeout(() => process.exit(0), 4000).unref();
        void stop().finally(() => process.exit(0));
    };
    const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
    for (const signal of signals) process.once(signal, end);
    try {
        if (session.sessionId !== id || !(await listing(true)).some(m => m.key === leader.key && m.permitted)) return;
        const scopes: OwnerScope[] = [];
        for (const owner of owned) {
            const allowed = async (startup = false) => {
                if (closing || familyOff(family, process.env)) return false;
                const current = await listing(startup).catch(() => []);
                const match = (m: Member, original: Member) => m.key === original.key && m.folder === original.folder && m.permitted;
                return !closing && current.some(m => match(m, leader) && (owner.key === leader.key || m.combine))
                    && current.some(m => match(m, owner) && (owner.key === leader.key || m.combine));
            };
            if (!await allowed(true)) { await release(owner); continue; }
            scopes.push({
                ...owner, allowed, stateFolder: join(options.stateRoot || home, family.names.state, owner.key),
                declaredServers: async skipped => await allowed()
                    ? declaredServers(family.label, family.full, session.rpc, owner.plugin, home, process.env, skipped,
                        new Set(readList(join(owner.folder, 'bundle.json'), 'skipServers', 4096))) : {}
            });
        }
        if (!scopes.length || closing) return;
        dispatch = await options.serve({ home, session, leader: leader.owner, owners: scopes, onStop: fn => stops.push(fn) });
        return { stop };
    } catch (e) {
        if (!(e instanceof LookupFailure)) throw e;
        reason = e.message;
        await notice(session, reason);
    } finally {
        ready();
        if (!dispatch || closing) await stop();
    }
}
