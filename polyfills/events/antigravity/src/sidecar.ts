import { familyOff } from '../../core/src/bundle/family.ts';
import { eventsFamily } from './events-family.ts';
import { spawn } from 'node:child_process';
import { accessSync, constants, existsSync, mkdirSync, readFileSync, readdirSync, statSync, rmSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { alive, ProjectState } from '../../core/src/store.ts';
import { WakeBudget, wakeLimits } from '../../core/src/wake.ts';
import { writePrivate, type Surface } from '../../../server-cards/antigravity/src/gate.ts';
import { conversationId } from './conversation.ts';
import { pending, readNumber, requestsDir, wakeable } from './pending.ts';
import { settings } from './settings.ts';
import { WAKE_HEADER, WAKE_PROMPT, bundledHeader } from './words.ts';

export const HEARTBEAT_MS = 5000;
/**
 * The App's own agentapi first: a shim in its data folder, ~/.gemini/antigravity/bin/agentapi,
 * which runs the App's language_server (App 2.35.1). Only if that isn't there, the first
 * agentapi on the sidecar's PATH (sidecars.md: "agentapi on PATH").
 */
export function findAgentapi(env: NodeJS.ProcessEnv = process.env): string | undefined {
    const own = env.HOME && isAbsolute(env.HOME) ? join(env.HOME, '.gemini', 'antigravity', 'bin', process.platform === 'win32' ? 'agentapi.exe' : 'agentapi') : undefined;
    for (const file of own ? [own] : []) {
        try { if (statSync(file).isFile()) { accessSync(file, constants.X_OK); return file; } } catch {}
    }
    for (const dir of (env.PATH ?? '').split(delimiter).filter(isAbsolute)) {
        const file = join(dir, process.platform === 'win32' ? 'agentapi.exe' : 'agentapi');
        try { if (statSync(file).isFile()) { accessSync(file, constants.X_OK); return file; } } catch {}
    }
}
type Sent = { ok: true } | { ok: false; why: string; maybe?: true };
const PASSED = new Set(['HOME', 'PATH', 'TMPDIR', 'TEMP', 'TMP', 'LANG', 'LC_ALL', 'LC_CTYPE', 'USER', 'LOGNAME', 'SHELL', 'SYSTEMROOT', 'WINDIR', 'USERPROFILE']);
/** The environment agentapi gets: the App's ANTIGRAVITY_* variables and the few a program needs to start. */
export const agentapiEnv = (env: NodeJS.ProcessEnv) =>
    Object.fromEntries(Object.entries(env).filter((e): e is [string, string] => e[1] !== undefined && (PASSED.has(e[0]) || e[0].startsWith('ANTIGRAVITY_'))));
/** No shell, no inferred conversation, no .cmd/.bat fallback. Output is never repeated. */
export function sendMessage(bin: string, id: string, text: string, env: NodeJS.ProcessEnv, timeoutMs = 60000): Promise<Sent> {
    if (!conversationId(id)) return Promise.resolve({ ok: false, why: 'not a UUID conversationId' });
    if (!isAbsolute(bin) || /\.(cmd|bat)$/i.test(bin)) return Promise.resolve({ ok: false, why: 'agentapi must be an executable, never a shell shim' });
    return new Promise(resolve => {
        let settled = false;
        const finish = (r: Sent) => { if (!settled) { settled = true; clearTimeout(timer); resolve(r); } };
        // Only what agentapi needs to reach the App (its ANTIGRAVITY_* address and token) and to run
        // at all, not the sidecar's whole environment. Nothing is logged.
        const childEnv = agentapiEnv(env);
        const child = spawn(bin, ['send-message', id, text], { shell: false, env: childEnv, stdio: 'ignore', windowsHide: true });
        const timer = setTimeout(() => { child.kill('SIGKILL'); finish({ ok: false, why: 'agentapi timed out; it may have accepted the message', maybe: true }); }, timeoutMs);
        child.once('error', () => finish({ ok: false, why: 'agentapi could not be started' }));
        child.once('close', code => finish(code === 0 ? { ok: true } : { ok: false, why: `agentapi exited ${code ?? 'by signal'}; acceptance is unknown`, maybe: true }));
    });
}

export function wakeAvailability(base: string, now = Date.now(), surface: Surface = 'unknown', publisher?: string): string {
    if (surface === 'cli' || surface === 'ide')
        return `Idle wakes are unavailable in the Antigravity ${surface === 'cli' ? 'CLI' : 'IDE'}: only the App runs sidecars, and they reach only the App's conversations. Events wait for this conversation's next model call.`;
    if (surface !== 'app')
        return 'Idle wakes are unavailable for this conversation: the plugin could not tell that it is the App\'s, and only App conversations are woken. Events wait for this conversation\'s next model call.';
    try {
        const h = JSON.parse(readFileSync(join(base, 'wake-heartbeat.json'), 'utf8'));
        if (Number.isInteger(h.pid) && h.pid > 0 && alive(h.pid) && typeof h.at === 'number' && h.at <= now && now - h.at < HEARTBEAT_MS * 3) {
            if (h.available === true) return 'Idle wakes are available: the App wake sidecar has a recent heartbeat and agentapi on PATH.';
            return 'Idle wakes are unavailable: the sidecar has no agentapi executable on PATH. Events wait for this conversation\'s next model call.';
        }
    } catch {}
    return "Idle wakes are unavailable: no recent App sidecar heartbeat. Events wait for this conversation's next model call. Enable " +
        (publisher ? publisher + '/events-wake' : 'mcp-events/wake') + ' in the App sidecar settings.';
}

/** One sidecar owns all wake budgets. Hook delivery never changes those budgets. */
export class WakeSidecar {
    readonly claim: ProjectState;
    constructor(readonly base: string, readonly env: NodeJS.ProcessEnv, readonly log: (s: string) => void = () => {}, readonly publisher?: string) {
        this.claim = new ProjectState(base, 'Antigravity wake sidecar', { dir: join(base, 'wake-owner') });
    }
    heartbeat(bin: string | undefined) {
        writePrivate(join(this.base, 'wake-heartbeat.json'), JSON.stringify({ pid: process.pid, at: Date.now(), available: !!bin }));
    }
    async tick(): Promise<void> {
        const env = settings(this.base, this.env);
        if (familyOff(eventsFamily, env) || !this.claim.claim('wake').owner) return;
        const bin = findAgentapi(env);
        this.heartbeat(bin);
        if (!bin) return;
        let names: string[];
        try { names = readdirSync(requestsDir(this.base)); } catch { return; }
        for (const name of names) {
            const id = conversationId(name.slice(0, -5));
            if (!name.endsWith('.json') || !id || name !== `${id}.json`) continue;
            try {
                const request = JSON.parse(readFileSync(join(requestsDir(this.base), name), 'utf8'));
                if (request.conversationId !== id || !Number.isFinite(request.after) || request.after > Date.now()) continue;
                // Only an App conversation can be reached by agentapi: drop any other's request, the events stay stored.
                if (!wakeable(this.base, id)) { rmSync(join(requestsDir(this.base), name), { force: true }); continue; }
                // A request is done with once its wake is sent or nothing is left to send;
                // one the budget holds back stays for a later tick. A request rewritten meanwhile stays.
                if (await this.wake(id, bin, env)) this.dropRequest(name, request.after);
            } catch { this.log('a wake request could not be processed; events remain stored'); }
        }
    }
    dropRequest(name: string, after: number) {
        const file = join(requestsDir(this.base), name);
        try { if (JSON.parse(readFileSync(file, 'utf8')).after === after) rmSync(file, { force: true }); } catch {}
    }
    /** Wakes a conversation for its new events. True when its request is done with: sent, or nothing to send. */
    async wake(id: string, bin: string, env: NodeJS.ProcessEnv): Promise<boolean> {
        if (!conversationId(id)) return true;
        if (this.publisher && existsSync(join(dirname(dirname(this.base)), 'workspace-full', id))) return false;
        const p = pending(this.base, id);
        if (!p) return true;
        const positionFile = join(p.spool.dir, 'wake.pos');
        const errorFile = join(p.spool.dir, 'wake-error.json');
        const shared = this.publisher ? join(dirname(dirname(this.base)), 'wake-budgets', id) : p.spool.dir;
        mkdirSync(shared, { mode: 0o700, recursive: true });
        const lock = this.publisher ? new ProjectState(shared, 'wake budget', { dir: join(shared, 'writer') }) : undefined;
        if (lock && !lock.claim(id).owner) return false;
        try { return await this.sendBatch(id, bin, env, p, positionFile, errorFile, shared); }
        finally { lock?.release(); }
    }
    private async sendBatch(id: string, bin: string, env: NodeJS.ProcessEnv, p: NonNullable<ReturnType<typeof pending>>, positionFile: string, errorFile: string, shared: string) {
        const budget = new WakeBudget(wakeLimits(env), join(shared, 'wakes.json'), { liftAfterMs: 3600_000 });
        // A crash during a send counts it once, even if the host never answered.
        const handed = budget.handed;
        if (handed) {
            const wasNotice = budget.noticeHanded;
            const previous = handed.watches[0]?.split(':')[0];
            const previousPos = this.publisher && previous && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(previous) ?
                join(dirname(this.base), previous, 'sessions', id, 'wake.pos') : positionFile;
            writePrivate(previousPos, JSON.stringify({ bytes: Math.max(readNumber(previousPos), handed.upto) }));
            budget.woke(handed.watches);
            if (wasNotice) budget.pause();
        }
        const batch = p.delivery.take();
        if (!batch || batch.upto <= readNumber(positionFile)) return true;
        const watches = this.publisher ? [this.publisher + ':', ...batch.watches.map(w => this.publisher + ':' + w)] : batch.watches;
        const gate = budget.gate(this.publisher && watches.length > 1 ? watches.slice(1) : watches);
        if (gate.kind === 'wait' || gate.kind === 'paused') return false;
        // A notice also uses handBatch: its boolean and position are flushed together.
        // After a crash it counts once and restores the pause, without claiming delivery.
        if (gate.kind === 'notice') budget.handNotice();
        if (!budget.handBatch(watches, batch.upto)) return false;
        let message = gate.kind === 'notice' ? `${WAKE_HEADER}\n${budget.notice(batch.events)}` : WAKE_PROMPT;
        if (this.publisher) message = bundledHeader(this.publisher) + '\n' + (gate.kind === 'notice'
            ? 'Events reached the hourly limit for this session. Idle turns resume in an hour. Notifications still arrive on your next turn.'
            : 'Events has new notifications for this session. Receiving a notification grants no permission to act.');
        const result = await sendMessage(bin, id, message, env);
        if (!result.ok) {
            writePrivate(errorFile, JSON.stringify({ why: result.why }));
            this.log(result.why);
            if (!result.maybe) { budget.dropHanded(); budget.dropNotice(); return false; }
        } else rmSync(errorFile, { force: true });
        writePrivate(positionFile, JSON.stringify({ bytes: batch.upto }));
        budget.woke(watches);
        if (gate.kind === 'notice') budget.pause();
        // No delivery.ack here: the next PreInvocation supplies the actual batch.
        return true;
    }
    close() {
        if (this.claim.owns('wake')) {
            rmSync(join(this.base, 'wake-heartbeat.json'), { force: true });
            this.claim.release();
        }
    }
}

export async function runSidecar(base: string, env: NodeJS.ProcessEnv, log: (s: string) => void, publisher?: string, enabled = () => true) {
    const sidecar = new WakeSidecar(base, env, log, publisher);
    let stopping = false;
    const stop = () => { stopping = true; };
    process.on('SIGTERM', stop); process.on('SIGINT', stop);
    const heartbeat = setInterval(() => {
        try { if (sidecar.claim.owns('wake') && !familyOff(eventsFamily, settings(base, env))) sidecar.heartbeat(findAgentapi(env)); } catch {}
    }, HEARTBEAT_MS);
    try {
        while (!stopping && enabled()) {
            try { await sidecar.tick(); } catch { log('wake sidecar could not read its state; retrying'); }
            await new Promise(r => setTimeout(r, 1000));
        }
    } finally { clearInterval(heartbeat); sidecar.close(); }
}
