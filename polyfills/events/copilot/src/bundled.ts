import { joinSession } from '@github/copilot-sdk/extension';
import { realpathSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { localLock, sharedClaims } from './bundle-lock.ts';
import { THREAD_ID } from '../../codex/src/waker.ts';
import { allocate, environmentFor, inventory, type Member } from './bundle.ts';
import { sessionBudget } from './bundle-wake.ts';
import { changeChoice, choice, saveChoice, terminalOpen } from './choice.ts';
import { copilotHome } from './copilot-config.ts';
import { start, type JoinedSession } from './main.ts';
import { rendezvous, replyInventory, requestInventory } from './session-inventory.ts';
import { bundledTools, callOwners, type OwnerTools } from './bundle-tools.ts';
import { isThePersons } from './waker.ts';

type Session = JoinedSession & {
    log?(text: string): Promise<void>;
    capabilities?: { ui?: { elicitation?: boolean } };
    rpc?: JoinedSession['rpc'] & { plugins?: { reload?: () => Promise<unknown> } };
};

async function startupRows(session: Session) {
    for (let attempt = 1; ; attempt++) {
        try { return (await session.rpc?.plugins?.list?.())?.plugins ?? []; }
        catch {
            if (attempt === 3) return [];
            await delay(50 * attempt);
        }
    }
}

export async function inspect() {
    if (process.env.MCP_EVENTS_OFF === '1') return;
    const session = await joinSession({}) as Session;
    const home = copilotHome(process.env), id = session.sessionId;
    if (!THREAD_ID.test(id) || id !== process.env.SESSION_ID) return;
    const folder = realpathSync(dirname(fileURLToPath(import.meta.url)));
    const rows = async () => (await session.rpc?.plugins?.list?.())?.plugins ?? [];
    const plugins = await startupRows(session);
    const listing = async () => inventory(await rows(), home);
    const self = inventory(plugins, home).find(m => m.folder === folder);
    await replyInventory(rendezvous(home, id, folder), self ? plugins : []);
    if (!self?.ask || self.permitted || choice(home, self.key)) return;
    // Return control to Copilot so a terminal can finish opening during first-run folder trust.
    const finished = (async () => {
        let received!: () => void;
        const firstMessage = new Promise<void>(resolve => { received = resolve; });
        const off = session.on('user.message', e => { if (isThePersons(e.data, e.agentId)) received(); });
        try {
            for (let n = 0; n < 10 && !terminalOpen(home, id); n++) await delay(80);
            if (!terminalOpen(home, id)) await firstMessage;
            if (terminalOpen(home, id)) await askOwner(session, home, self, listing);
        } finally { off(); }
    })();
    return { finished };
}

async function askOwner(session: Session, home: string, owner: Member, listing: () => Promise<Member[]>) {
    const change = 'Run node choice.mjs ' + owner.owner + ' ' + ("'" + owner.origin.replaceAll("'", "'\"'\"'") + "'") + ' on in the bundle folder, then reload plugins.';
    let granted = false;
    await changeChoice(home, owner.key, async () => {
        if (choice(home, owner.key) || !(await listing()).some(m => m.key === owner.key)) return;
        let answer: string | null;
        try {
            if (!session.capabilities?.ui?.elicitation || !session.ui?.select) throw Error('No terminal dialog.');
            answer = await session.ui.select('Turn on Events for ' + owner.owner + ' so its servers can wake this session when a watch receives an event?', ['Not now', 'Turn on']);
        } catch {
            if (!terminalOpen(home, session.sessionId)) return;
            await session.log?.(owner.owner + ' Events is off because this host cannot ask. ' + change);
            saveChoice(home, owner.key, 'off');
            return;
        }
        if (!(await listing()).some(m => m.key === owner.key)) return;
        saveChoice(home, owner.key, answer === 'Turn on' ? 'on' : 'off');
        granted = answer === 'Turn on';
    });
    if (granted) {
        try { await session.rpc!.plugins!.reload!(); }
        catch { await session.log?.('Events is on for ' + owner.owner + '. Reload plugins to use it.'); }
    }
}

export async function run() {
    if (process.env.MCP_EVENTS_OFF === '1') return;
    const home = copilotHome(process.env), id = process.env.SESSION_ID;
    if (!id || !THREAD_ID.test(id)) return;
    const folder = realpathSync(dirname(fileURLToPath(import.meta.url)));
    const members = inventory(await requestInventory(rendezvous(home, id, folder)), home);
    const self = members.find(m => m.folder === folder);
    if (!self?.permitted) return;
    const sessionKey = id.toLowerCase();
    const starting = 'starting:' + process.pid;
    const store = sharedClaims(home, sessionKey, self.owner);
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
            const unlock = localLock(home, sessionKey, 'owner:' + owner.owner);
            if (unlock) locked.set(owner, unlock);
            else await claims?.release('owner:' + owner.owner);
        }
        if (locked.size) return await serve(home, id, self, [...locked.keys()], release);
    } catch (e) {
        for (const owner of locked.keys()) await release(owner);
        throw e;
    } finally { await claims?.release(starting); }
}

async function serve(home: string, id: string, leader: Member, owned: Member[], release: (owner: Member) => Promise<void>) {
    const stops: (() => Promise<void>)[] = [];
    const services: OwnerTools = new Map();
    let ready!: () => void;
    const initialized = new Promise<void>(resolve => { ready = resolve; });
    let closing = false;
    const active = new Set<Promise<unknown>>();
    const tools = bundledTools(leader.owner, owned.map(m => m.owner), async (name, args) => {
        await initialized;
        if (closing) return { textResultForLlm: 'Events access ended.', resultType: 'failure' };
        const result = callOwners(services, session, name, args);
        active.add(result);
        try { return await result; } finally { active.delete(result); }
    });
    const session = await joinSession({ tools }) as Session;
    const listing = async (startup = false) => inventory(startup ? await startupRows(session) : (await session.rpc?.plugins?.list?.())?.plugins ?? [], home);
    async function stop() {
        if (closing) return;
        closing = true;
        ready();
        await Promise.allSettled(active);
        for (const close of stops) await close();
        for (const owner of owned) await release(owner);
    }
    const end = () => {
        if (closing) return;
        // A pending dialog may never return. Process exit also invalidates the claims.
        setTimeout(() => process.exit(0), 4000).unref();
        void stop().finally(() => process.exit(0));
    };
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, end);
    try {
        if (session.sessionId !== id || !(await listing(true)).some(m => m.key === leader.key && m.permitted)) {
            await stop();
            return;
        }
        const budget = sessionBudget(home, session, process.env);
        session.on('user.message', e => { if (isThePersons(e.data, e.agentId)) void budget.spoke().catch(() => {}); });
        for (const owner of owned) {
            const allowed = async (startup = false) => {
                if (closing) return false;
                const current = await listing(startup).catch(() => []);
                const match = (m: Member, original: Member) => m.key === original.key && m.folder === original.folder && m.permitted;
                return !closing && current.some(m => match(m, leader) && (owner.key === leader.key || m.combine))
                    && current.some(m => match(m, owner) && (owner.key === leader.key || m.combine));
            };
            const env = environmentFor(owner, home, process.env);
            if (!await allowed(true)) { await release(owner); continue; }
            const service = await start(async config => {
                services.set(owner.owner, config.tools ?? []);
                return session;
            }, env, { plugin: owner.plugin, serving: leader.owner, allowed, wake: async text => await allowed() ? budget.send(owner.owner, text) : { ok: false, why: 'Events access ended.' } });
            stops.push(service.stop);
        }
        if (!services.size) { await stop(); return; }
        ready();
        return { stop };
    } catch (e) { await stop(); throw e; }
}
