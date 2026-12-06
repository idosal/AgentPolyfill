import { joinSession } from '@github/copilot-sdk/extension';
import { realpathSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { localLock, sharedClaims } from './bundle-lock.ts';
import { THREAD_ID } from '../../codex/src/waker.ts';
import { allocate, environmentFor, inventory, type Member } from './bundle.ts';
import { sessionBudget } from './bundle-wake.ts';
import { changeChoice, choice, firstUnavailableNotice, saveChoice, terminalOpen } from './choice.ts';
import { choiceCommand, shellQuote } from './choice-command.ts';
import { rememberMount } from './mounted-copies.ts';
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
    const firstMessage = new AbortController();
    const off = session.on('user.message', e => { if (isThePersons(e.data, e.agentId)) firstMessage.abort(); });
    const rows = async () => (await session.rpc?.plugins?.list?.())?.plugins ?? [];
    const plugins = await startupRows(session);
    const listing = async () => inventory(await rows(), home);
    const self = inventory(plugins, home).find(m => m.folder === folder);
    try {
        await replyInventory(rendezvous(home, id, folder), self ? plugins : []);
    } catch (error) { off(); throw error; }
    if (!self) { off(); return; }
    let forgetMount;
    try { forgetMount = rememberMount(home, id, self); }
    catch { await report(session, 'Events could not record the folder for ' + self.owner + '. Check permissions on events-mounts in your Copilot home.'); }
    if (forgetMount) {
        process.once('exit', forgetMount);
        const end = () => process.exit(0);
        session.on('session.shutdown', end);
        for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, end);
    }
    const finished = (async () => {
        try {
            if (!self.ask || self.permitted || choice(home, self.key)) return;
            while (!terminalOpen(home, id)) {
                if (firstMessage.signal.aborted) {
                    if (!(await listing()).some(m => m.key === self.key) || choice(home, self.key)) return;
                    if (terminalOpen(home, id)) break;
                    await reportUnavailable(session, home, self);
                    return;
                }
                try { await delay(80, undefined, { signal: firstMessage.signal }); }
                catch (error) { if (!firstMessage.signal.aborted) throw error; }
            }
            await askOwner(session, home, self, listing);
        } finally { off(); }
    })();
    return { finished, mounted: !!forgetMount };
}

function question(owner: Member) {
    return `Turn on Events for ${owner.owner}? ${owner.owner}'s servers can then notify Copilot (for example when a job finishes), and Copilot starts a turn in this session when they do.`;
}

function change(owner: Member, answer: 'on' | 'off') {
    const mount = owner.origin.startsWith('path:') ? 'Keep copilot --experimental --plugin-dir ' + shellQuote(owner.root) + ' open. ' : '';
    return mount + 'To turn it ' + answer + ', run ' + choiceCommand(owner.folder, owner.owner, owner.origin, answer);
}

async function reportUnavailable(session: Session, home: string, owner: Member) {
    if (firstUnavailableNotice(home, owner.key)) {
        await report(session, question(owner) + ' Events for ' + owner.owner + ' is off because Copilot could not show the question. ' + change(owner, 'on'));
    }
}

async function report(session: Session, text: string) {
    if (session.log) {
        try { await session.log(text); return; }
        catch { /* Some hosts have no session timeline. */ }
    }
    process.stderr.write(text + '\n');
}

async function askOwner(session: Session, home: string, owner: Member, listing: () => Promise<Member[]>) {
    let granted = false;
    await changeChoice(home, owner.key, async () => {
        if (choice(home, owner.key) || !(await listing()).some(m => m.key === owner.key)) return;
        let answer: string | null;
        try {
            if (!session.capabilities?.ui?.elicitation || !session.ui?.select) throw Error();
            answer = await session.ui.select(question(owner), ['Not now', 'Turn on']);
        } catch {
            if ((await listing()).some(m => m.key === owner.key)) {
                if (terminalOpen(home, session.sessionId)) saveChoice(home, owner.key, 'off');
                await reportUnavailable(session, home, owner);
            }
            return;
        }
        if (!(await listing()).some(m => m.key === owner.key)) return;
        granted = answer === 'Turn on';
        const state = granted ? 'on' : 'off';
        saveChoice(home, owner.key, state);
        await report(session, 'Events for ' + owner.owner + ' is ' + state + '. ' + change(owner, granted ? 'off' : 'on'));
    });
    if (granted) {
        try { await session.rpc!.plugins!.reload!(); }
        catch { await report(session, 'Restart this Copilot session to use Events for ' + owner.owner + '.'); }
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
