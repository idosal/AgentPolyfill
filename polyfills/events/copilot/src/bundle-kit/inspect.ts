import { realpathSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { familyOff } from '../../../core/src/bundle/family.ts';
import { LookupFailure, notice, pluginListFailure } from './diagnostics.ts';
import { inventory } from './bundle.ts';
import { choice, terminalOpen } from './choice.ts';
import { askOwner, ownerQuestion, reportUnavailable } from './question.ts';
import { copilotHome, isThePersons, startupRows, THREAD_ID } from './host.ts';
import { installedRows } from './servers.ts';
import { rememberMount } from './mounted-copies.ts';
import { handoffFailure, rendezvous, replyInventory } from './session-inventory.ts';
import type { BundleOptions, BundleSession } from './types.ts';

export async function inspect<S extends BundleSession>({ family, moduleUrl, joinSession, questionDetail }: BundleOptions<S>) {
    if (familyOff(family, process.env)) return;
    const session = await joinSession({});
    const home = copilotHome(process.env), id = session.sessionId;
    if (!THREAD_ID.test(id) || id !== process.env.SESSION_ID) return;
    const folder = realpathSync(dirname(fileURLToPath(moduleUrl)));
    const firstMessage = new AbortController();
    const off = session.on('user.message', e => { if (isThePersons(e.data, e.agentId)) firstMessage.abort(); });
    const listing = async () => {
        try { return inventory(family, await installedRows(session.rpc), home, folder); }
        catch (e) {
            await notice(session, (e instanceof LookupFailure ? e : pluginListFailure()).message);
            return [];
        }
    };
    let plugins, self;
    try {
        plugins = await startupRows(session);
        self = inventory(family, plugins, home, folder, true).find(m => m.folder === folder);
    } catch (e) {
        await notice(session, (e instanceof LookupFailure ? e : pluginListFailure()).message);
    }
    try {
        await replyInventory(rendezvous(family, home, id, folder), self && plugins ? plugins : []);
    } catch (error) {
        off();
        // The service reports directory failures after joining without tools.
        if (!(error instanceof LookupFailure)) await notice(session, handoffFailure(family).message);
        return;
    }
    if (!self) { off(); return; }
    let forgetMount;
    try { forgetMount = rememberMount(family, home, id, self); }
    catch (e) {
        await notice(session, e instanceof LookupFailure ? e.message :
            `${family.label} could not record the folder for ${self.owner}, so check permissions on ${family.names.mounts} in your Copilot home.`);
    }
    if (forgetMount) {
        process.once('exit', forgetMount);
        const end = () => process.exit(0);
        session.on('session.shutdown', end);
        for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, end);
    }
    const detail = questionDetail?.(self.owner);
    const question = ownerQuestion(family, self, detail);
    const tell = (text: string) => report(session, text);
    const finished = (async () => {
        try {
            if (!self.ask || self.permitted || choice(family, home, self.key)) return;
            while (!terminalOpen(home, id)) {
                if (firstMessage.signal.aborted) {
                    if (!(await listing()).some(m => m.key === self.key) || choice(family, home, self.key)) return;
                    if (terminalOpen(home, id)) break;
                    await reportUnavailable(family, question, tell, home, self);
                    return;
                }
                try { await delay(80, undefined, { signal: firstMessage.signal }); }
                catch (error) { if (!firstMessage.signal.aborted) throw error; }
            }
            const granted = await askOwner({ family, home, owner: self, detail, tell,
                select: session.capabilities?.ui?.elicitation && session.ui?.select
                    ? (message, options) => session.ui!.select!(message, options) : undefined,
                current: async () => (await listing()).some(m => m.key === self.key)
            }, () => terminalOpen(home, id));
            if (granted) {
                try { await session.rpc!.plugins!.reload!(); }
                catch { await tell(`Restart this Copilot session to use ${family.label} for ` + self.owner + '.'); }
            }
        } finally { off(); }
    })();
    return { finished, mounted: !!forgetMount };
}

async function report(session: BundleSession, text: string) {
    if (session.log) {
        try { await session.log(text); return; }
        catch { /* Some hosts have no session timeline. */ }
    }
    process.stderr.write(text + '\n');
}
