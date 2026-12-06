import { realpathSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { familyOff, type Family } from '../../../core/src/bundle/family.ts';
import { inventory, type Member } from './bundle.ts';
import { changeChoice, choice, firstUnavailableNotice, saveChoice, terminalOpen } from './choice.ts';
import { choiceCommand, shellQuote } from './choice-command.ts';
import { copilotHome, isThePersons, startupRows, THREAD_ID } from './host.ts';
import { rememberMount } from './mounted-copies.ts';
import { rendezvous, replyInventory } from './session-inventory.ts';
import type { BundleOptions, BundleSession } from './types.ts';

export async function inspect<S extends BundleSession>({ family, moduleUrl, joinSession, questionDetail }: BundleOptions<S>) {
    if (familyOff(family, process.env)) return;
    const session = await joinSession({});
    const home = copilotHome(process.env), id = session.sessionId;
    if (!THREAD_ID.test(id) || id !== process.env.SESSION_ID) return;
    const folder = realpathSync(dirname(fileURLToPath(moduleUrl)));
    const firstMessage = new AbortController();
    const off = session.on('user.message', e => { if (isThePersons(e.data, e.agentId)) firstMessage.abort(); });
    const rows = async () => (await session.rpc?.plugins?.list?.())?.plugins ?? [];
    const plugins = await startupRows(session);
    const listing = async () => inventory(family, await rows(), home);
    const self = inventory(family, plugins, home).find(m => m.folder === folder);
    try {
        await replyInventory(rendezvous(family, home, id, folder), self ? plugins : []);
    } catch (error) { off(); throw error; }
    if (!self) { off(); return; }
    let forgetMount;
    try { forgetMount = rememberMount(family, home, id, self); }
    catch { await report(session, `${family.label} could not record the folder for ${self.owner}. Check permissions on ${family.names.mounts} in your Copilot home.`); }
    if (forgetMount) {
        process.once('exit', forgetMount);
        const end = () => process.exit(0);
        session.on('session.shutdown', end);
        for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, end);
    }
    const detail = questionDetail?.(self.owner);
    const question = `Turn on ${family.label} for ${self.owner}?` + (detail ? ' ' + detail : '');
    const finished = (async () => {
        try {
            if (!self.ask || self.permitted || choice(family, home, self.key)) return;
            while (!terminalOpen(home, id)) {
                if (firstMessage.signal.aborted) {
                    if (!(await listing()).some(m => m.key === self.key) || choice(family, home, self.key)) return;
                    if (terminalOpen(home, id)) break;
                    await reportUnavailable(family, question, session, home, self);
                    return;
                }
                try { await delay(80, undefined, { signal: firstMessage.signal }); }
                catch (error) { if (!firstMessage.signal.aborted) throw error; }
            }
            await askOwner(family, question, session, home, self, listing);
        } finally { off(); }
    })();
    return { finished, mounted: !!forgetMount };
}

function change(owner: Member, answer: 'on' | 'off') {
    const mount = owner.origin.startsWith('path:') ? 'Keep copilot --experimental --plugin-dir ' + shellQuote(owner.root) + ' open. ' : '';
    return mount + 'To turn it ' + answer + ', run ' + choiceCommand(owner.folder, owner.owner, owner.origin, answer);
}

async function reportUnavailable(family: Family, question: string, session: BundleSession, home: string, owner: Member) {
    if (firstUnavailableNotice(family, home, owner.key)) {
        await report(session, question + ' ' + family.label + ' for ' + owner.owner + ' is off because Copilot could not show the question. ' + change(owner, 'on'));
    }
}

async function report(session: BundleSession, text: string) {
    if (session.log) {
        try { await session.log(text); return; }
        catch { /* Some hosts have no session timeline. */ }
    }
    process.stderr.write(text + '\n');
}

async function askOwner(family: Family, question: string, session: BundleSession, home: string, owner: Member, listing: () => Promise<Member[]>) {
    let granted = false;
    await changeChoice(family, home, owner.key, async () => {
        if (choice(family, home, owner.key) || !(await listing()).some(m => m.key === owner.key)) return;
        let answer: string | null;
        try {
            if (!session.capabilities?.ui?.elicitation || !session.ui?.select) throw Error();
            answer = await session.ui.select(question, ['Not now', 'Turn on']);
        } catch {
            if ((await listing()).some(m => m.key === owner.key)) {
                if (terminalOpen(home, session.sessionId)) saveChoice(family, home, owner.key, 'off');
                await reportUnavailable(family, question, session, home, owner);
            }
            return;
        }
        if (!(await listing()).some(m => m.key === owner.key)) return;
        granted = answer === 'Turn on';
        const state = granted ? 'on' : 'off';
        saveChoice(family, home, owner.key, state);
        await report(session, family.label + ' for ' + owner.owner + ' is ' + state + '. ' + change(owner, granted ? 'off' : 'on'));
    });
    if (granted) {
        try { await session.rpc!.plugins!.reload!(); }
        catch { await report(session, `Restart this Copilot session to use ${family.label} for ` + owner.owner + '.'); }
    }
}
