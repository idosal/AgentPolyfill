// MCP Events for Grok Bot on servers that need a login, from the user's Mac.
//
// Grok can't lend its own sign-in, and no login should pass through a service. So the user signs in
// once more, here: the login stays in this Mac's Keychain and goes only to the server it is for.
// The Events Cloud (../cloud) is the mailbox. It lists what Grok asked to watch, this helper asks
// the server with events/poll, and hands back the events, which wake Grok's routine.
//
// The cloud decides nothing about the login. Whatever it lists, only servers the user signed in to
// for that link are contacted, and only with events/list and events/poll.

import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { login as signIn, openBrowser } from '../../../skills/grok-bot/owner-login/login.mjs';
import { acquireProfile, authorizedSession, keychain, lockProfile, patient, protectedMetadata } from '../../../skills/grok-bot/owner-login/session.mjs';
import { revokePublisherGrant } from '../../../skills/grok-bot/owner-login/revocation.mjs';
import { EventsConnection, EventsError, errorCode, type Occurrence } from '../../core/src/events-client.ts';
import { configureHost } from '../../core/src/host.ts';
import { secrets } from '../../core/src/untrusted.ts';
import { ask, type Ask } from './consent.ts';

configureHost({ client: { name: 'agentpolyfill-events', version: '0.1.0' } });

const CHECK_MS = 60_000;
/** Rounds in a row a server may refuse a login before the helper takes it as ended. */
const REFUSALS = 3;
/** The most events one watch hands back in a round; the rest come with the next. */
const ROUND_EVENTS = 100;
const TIMEOUT_MS = 20_000;
const KEY_RE = /^ape_[A-Za-z0-9_-]{43}$/;
const CODE_RE = /^apl_[A-Za-z0-9_-]{43}$/;

type Login = { id: string; link: string; url: string; issuer: string; scope: string; ended?: boolean };
type State = { version: 1; links: Record<string, { hub: string; operator: string | null }>; logins: Login[] };
type Watch = { id: string; server: string; event: string; arguments: Record<string, unknown>; cursor: string | null; created: string; fresh: boolean };
/** `skipped`: the server said some events since the last check are gone. */
type Result = { watch: string; events?: Occurrence[]; cursor?: string | null; skipped?: true; problem?: string };
/** From the cloud: Grok's routine has not checked since then, or never has. */
type Stalled = { since?: unknown; never?: unknown };
type Store = { read(): Promise<any>; write(value: unknown): Promise<void>; forget(): Promise<void>; serializeRefresh?<T>(fn: () => Promise<T>): Promise<T> };
export type Deps = {
    dir: string;
    fetch: typeof fetch;
    open: (url: URL) => Promise<void>;
    store: (item: { key: string }) => Store;
    say: (line: string) => void;
    /** Shows the user something on their Mac, as a notification, when nothing else would. */
    notify?: (line: string) => void;
    /** Keeps the helper running after the user signs in, until they sign out. */
    background: { on(): void; off(): void };
};

const sha = (...parts: string[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
export const defaultDir = () => process.env.AGENTPOLYFILL_EVENTS_HOME || join(homedir(), 'Library', 'Application Support', 'AgentPolyfill', 'Grok Events');

// ---- What is kept on disk: which servers and which cloud. Keys and logins are in the Keychain. ----

function readState(dir: string): State {
    const file = join(dir, 'state.json');
    if (!existsSync(file)) return { version: 1, links: {}, logins: [] };
    const st = lstatSync(file);
    if (!st.isFile() || st.uid !== process.getuid!() || st.mode & 0o077) throw Error('The Events helper\'s state file must be private and yours.');
    const state = JSON.parse(readFileSync(file, 'utf8')) as State;
    if (state.version !== 1) throw Error('The Events helper\'s state was written by another version.');
    return state;
}
async function changeState(dir: string, change: (s: State) => void): Promise<State> {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const unlock = await acquireProfile({ key: 'grok-events-state-' + sha(dir).slice(0, 16) });
    try {
        const state = readState(dir);
        change(state);
        const tmp = join(dir, '.' + randomUUID());
        writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
        renameSync(tmp, join(dir, 'state.json'));
        return state;
    } finally {
        unlock();
    }
}
const keyItem = (link: string) => ({ key: sha('grok-events-key', link) });
/** One Keychain item for each sign-in, never reused by a later one. */
const profileOf = (l: Pick<Login, 'id' | 'url' | 'issuer' | 'scope'>) => ({ label: 'events', resource: l.url, issuer: l.issuer, scope: l.scope, events: true, key: sha('grok-events-login', l.id, l.url, l.issuer) });

// ---- The Events Cloud ----------------------------------------------------------------------------

class Gone extends Error {}

export function hubOf(value: string): string {
    const url = URL.canParse(value) ? new URL(value) : undefined;
    const local = url?.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost');
    if (!url || (url.protocol !== 'https:' && !local) || url.username || url.password || url.href !== url.origin + '/') throw Error('Use the command exactly as Grok gave it.');
    return url.origin;
}
async function cloud(d: Deps, hub: string, path: string, body: unknown, key?: string): Promise<any> {
    const res = await d.fetch(hub + path, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { 'content-type': 'application/json', ...(key ? { authorization: 'Bearer ' + key } : {}) }, body: JSON.stringify(body) })
        .catch((cause) => { throw Error('Could not reach the Events Cloud.', { cause }); });
    const text = await res.text();
    if (res.status === 410) throw new Gone('This watch key was deleted.');
    if (res.status === 404 && path === '/helper/link') throw Error('This code was already used or is older than 15 minutes. Ask Grok to start the sign-in again.');
    if (!res.ok) throw Error(`The Events Cloud answered HTTP ${res.status}.`);
    return JSON.parse(text);
}

// ---- Asking a server -----------------------------------------------------------------------------

async function connection(d: Deps, l: Login): Promise<EventsConnection> {
    const session = await authorizedSession(profileOf(l), d.store(profileOf(l)), patient((async (input: RequestInfo | URL, init?: RequestInit) => {
        const bearer = new Headers(init?.headers).get('authorization');
        if (bearer) secrets.add(bearer, bearer.slice('Bearer '.length));
        return d.fetch(input, init);
    }) as typeof fetch));
    const conn = new EventsConnection(new URL(l.url).host, { url: l.url }, { preStandard: true, publisherAccess: { id: l.id, url: l.url, check() {}, fetch: session.fetch as typeof fetch } });
    await conn.connect(TIMEOUT_MS);
    if (!conn.declaration) {
        await conn.close();
        throw Error(`${new URL(l.url).host} does not offer MCP Events to this login.`);
    }
    await conn.list();
    return conn;
}

const typesOf = (l: Login, conn: EventsConnection) => ({ url: l.url, types: conn.eventTypes.map((t) => ({ name: t.name, description: t.description, delivery: t.delivery, inputSchema: t.inputSchema })), more: conn.nextCursor !== undefined });

const said = (e: unknown) => String((e as Error)?.message) + ' ' + String(((e as Error)?.cause as Error)?.message ?? '');
/** Only the user can fix it: the login was ended, or can't be renewed. */
const ended = (e: unknown) => /requires a new sign-in|Sign in to this publisher first|Publisher OAuth endpoint returned HTTP 40[013]|invalid_grant/i.test(said(e));
/** The server refused the login. That can pass, as when a proxy answers for it, so it ends only after REFUSALS rounds in a row. */
const refused = (e: unknown) => /\b401\b|unauthori[sz]ed|invalid_token/i.test(said(e));

/** Why a watch can't work, in our own words: a server's error text would reach a model. */
function refusal(e: unknown, w: Watch, host: string): string | undefined {
    const code = errorCode(e);
    if (code === EventsError.NotFound) return `${host} has no event "${w.event}".`;
    if (code === EventsError.Forbidden) return `This login has no access to what "${w.event}" was asked to watch on ${host}.`;
    if (code === EventsError.Unsupported) return `${host} doesn't deliver "${w.event}" when asked, so it can't be watched here.`;
    if (code === -32602) return `${host} rejected the arguments of "${w.event}", for example an id it doesn't know.`;
    return undefined;
}
function slim(e: Occurrence): Occurrence {
    // Whatever the server sends back, a login it holds doesn't leave this Mac.
    const safe = secrets.scrubDeep({ eventId: e.eventId, name: e.name, timestamp: e.timestamp, data: e.data ?? {} });
    const data = JSON.stringify(safe.data);
    return data.length > 4096 ? { ...safe, data: { truncated: data.slice(0, 4096) } } : safe;
}

async function check(conn: EventsConnection, w: Watch): Promise<Result> {
    const host = new URL(w.server).host;
    const type = await conn.find(w.event);
    if (!type) return { watch: w.id, problem: `${host} has no event "${w.event}". It offers: ${conn.eventTypes.map((t) => t.name).slice(0, 20).join(', ') || 'none'}.` };
    if (!type.delivery.includes('poll')) return { watch: w.id, problem: `${host} doesn't deliver "${w.event}" when asked, so it can't be watched here.` };
    const events: Occurrence[] = [];
    let skipped = false;
    let cursor = w.cursor;
    // The first time, ask for what happened since the user asked Grok: they may have signed in minutes later.
    let since = w.fresh && cursor === null ? { maxAgeMs: Math.max(0, Date.now() - Date.parse(w.created)) } : {};
    // A page at a time, up to ROUND_EVENTS: the cursor handed back is the one after the last page sent.
    for (let pages = 0; pages < 10 && events.length < ROUND_EVENTS; pages++) {
        const r = await conn.poll({ name: w.event, arguments: w.arguments, cursor, ...since });
        events.push(...r.events.map(slim));
        // Without a position to go on from, nothing was skipped.
        skipped ||= r.truncated === true && cursor !== null;
        cursor = r.cursor ?? null;
        since = {};
        if (!r.hasMore || cursor === null) break;
    }
    return { watch: w.id, events, cursor, ...(skipped ? { skipped } : {}) };
}

// ---- The loop ------------------------------------------------------------------------------------

export class Watcher {
    #open = new Map<string, EventsConnection>();
    #told = new Set<string>();
    #refusals = new Map<string, number>();
    readonly d: Deps;
    constructor(d: Deps) { this.d = d; }

    /** One round: what each cloud link wants watched, asked of the servers the user signed in to for it. */
    async round(): Promise<void> {
        const state = readState(this.d.dir);
        for (const id of this.#open.keys()) if (!state.logins.some((l) => l.id === id && !l.ended)) await this.#close(id);
        for (const [link, { hub }] of Object.entries(state.links)) {
            try {
                await this.#link(link, hub, state.logins.filter((l) => l.link === link && !l.ended));
            } catch (e) {
                if (!(e instanceof Gone)) { this.d.say(`${hub}: ${(e as Error).message}`); continue; }
                this.d.say('Grok deleted these watches, so this Mac is signing out of their servers.');
                await disconnect(this.d, (l) => l.link === link, link);
            }
        }
    }

    async #link(link: string, hub: string, logins: Login[]) {
        const key = (await this.d.store(keyItem(link)).read())?.key;
        if (!KEY_RE.test(key)) throw Error('The watch key is missing from the Keychain. Ask Grok to sign in again.');
        const { watches, routineStalled } = (await cloud(this.d, hub, '/helper/sync', {}, key)) as { watches: Watch[]; routineStalled?: Stalled };
        if (routineStalled && this.#once(`stalled:${link}:${String(routineStalled.since)}`)) this.#stalled(routineStalled);
        const results: Result[] = [];
        const servers: ReturnType<typeof typesOf>[] = [];
        const signedOutOf: string[] = [];
        for (const l of logins) {
            const mine = watches.filter((w) => w.server === l.url);
            if (!mine.length) continue;
            const host = new URL(l.url).host;
            try {
                let conn = this.#open.get(l.id);
                if (!conn?.connected) {
                    this.#open.set(l.id, (conn = await connection(this.d, l)));
                    servers.push(typesOf(l, conn));
                }
                for (const w of mine) {
                    try {
                        const r = await check(conn, w);
                        if (r.problem ? this.#once(w.id + r.problem) : r.events!.length || r.skipped || r.cursor !== w.cursor || w.fresh) results.push(r);
                    } catch (e) {
                        if (ended(e) || refused(e)) throw e;
                        const problem = refusal(e, w, host);
                        if (problem) { if (this.#once(w.id + problem)) results.push({ watch: w.id, problem }); continue; }
                        this.d.say(`${host}: could not check ${w.event}, trying again in a minute.`);
                        await this.#close(l.id);
                        break;
                    }
                }
                this.#refusals.delete(l.id);
            } catch (e) {
                await this.#close(l.id);
                const times = refused(e) ? (this.#refusals.get(l.id) ?? 0) + 1 : 0;
                if (!ended(e) && times < REFUSALS) {
                    if (times) this.#refusals.set(l.id, times);
                    this.d.say(times ? `${host}: refused the login, trying again in a minute.` : `${host}: could not connect, trying again in a minute.`);
                    continue;
                }
                this.#refusals.delete(l.id);
                // Say so once, and stop asking: only a new sign-in helps.
                for (const w of mine) results.push({ watch: w.id, problem: `The user's login to ${host} has ended. To go on, call sign_in for ${l.url} and follow its result.` });
                signedOutOf.push(l.url);
                await changeState(this.d.dir, (s) => { for (const x of s.logins) if (x.id === l.id) x.ended = true; });
            }
        }
        if (results.length || servers.length || signedOutOf.length) await cloud(this.d, hub, '/helper/sync', { results, servers, signedOut: signedOutOf }, key);
    }

    /**
     * Grok checks a routine less often after failed checks and can pause it, without a word. The
     * cloud says so after hours without a check, while the events this Mac sends wait there: say it
     * here, once per stop. Re-saving the routine restarts it.
     */
    #stalled(s: Stalled) {
        const since = typeof s.since === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(s.since) ? new Date(s.since) : undefined;
        const line = since && s.never !== true
            ? `Grok hasn't checked for your events since ${since.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. Open Grok and ask it to re-save the "AgentPolyfill events" routine.`
            : 'Grok hasn\'t started checking for your events. Open Grok and ask it to set up the "AgentPolyfill events" routine.';
        this.d.say(line);
        this.d.notify?.(line);
    }

    #once(what: string): boolean {
        if (this.#told.has(what)) return false;
        this.#told.add(what);
        return true;
    }
    async #close(id: string) {
        await this.#open.get(id)?.close();
        this.#open.delete(id);
    }
}

export async function run(d: Deps): Promise<void> {
    let unlock;
    try {
        unlock = lockProfile({ key: 'grok-events-run-' + sha(d.dir).slice(0, 16) });
    } catch (e) {
        if ((e as { code?: string }).code !== 'PROFILE_BUSY') throw e;
        return d.say('The Events helper is already running.');
    }
    try {
        const watcher = new Watcher(d);
        while (Object.keys(readState(d.dir).links).length) {
            await watcher.round().catch((e) => d.say((e as Error).message));
            await delay(CHECK_MS);
        }
    } finally {
        unlock();
    }
}

// ---- Signing in and out --------------------------------------------------------------------------

// What a login needs for Events where the server doesn't say. Hugging Face reads a job's status with `jobs`.
const KNOWN: Record<string, string[]> = { 'https://huggingface.co/mcp?login': ['read-mcp', 'jobs'] };
const ABOUT: Record<string, string> = { 'read-mcp': 'use the MCP server', jobs: 'run and see your Jobs. Hugging Face has no read-only version; this helper only reads their status' };

export async function connect(d: Deps, hubArg: string, code: string): Promise<void> {
    const hub = hubOf(hubArg ?? '');
    if (!CODE_RE.test(code ?? '')) throw Error('Use the command exactly as Grok gave it.');
    const got = (await cloud(d, hub, '/helper/link', { code })) as { key: string; server: string; event?: string; note?: string | null; operator: string | null };
    const url = URL.canParse(got.server) ? new URL(got.server) : undefined;
    if (!KEY_RE.test(got.key) || url?.protocol !== 'https:' || url.username || url.password || url.hash) throw Error('The Events Cloud named no usable server.');

    const { advertised, challenge } = await protectedMetadata(url.href, d.fetch, true);
    const issuer = advertised.authorization_servers?.[0];
    if (!issuer) throw Error(`${url.host} doesn't say where to sign in.`);
    const wanted = challenge.scope?.split(' ').filter(Boolean) ?? KNOWN[url.href] ?? [];
    const names = [...new Set([...wanted, ...(advertised.scopes_supported ?? [])])].slice(0, 32);
    const request: Ask = { server: url.href, event: got.event, note: got.note, hub, operator: got.operator,
        scopes: names.map((name) => ({ name, about: ABOUT[name], on: wanted.length ? wanted.includes(name) : /read/i.test(name) && !/write/i.test(name) })) };
    d.say(`Opening a page in your browser to sign in to ${url.host}…`);
    const answer = await ask(request, d.open);
    if (!answer) return d.say('Cancelled. Nothing was saved.');
    // With no permission chosen, the server would decide what the login may do.
    if (names.length && !answer.scopes.length) {
        answer.fail('No permission was chosen, so nothing was signed in.');
        throw Error('No permission was chosen, so nothing was signed in. Ask Grok to start the sign-in again, and keep at least one permission ticked.');
    }

    const link = sha(hub, got.key).slice(0, 32);
    const l: Login = { id: randomUUID(), link, url: url.href, issuer, scope: [...new Set(answer.scopes)].sort().join(' ') };
    const profile = profileOf(l);
    const store = d.store(profile);
    try {
        await signIn(profile, store, { transport: d.fetch, open: answer.go, clientName: 'AgentPolyfill Events (this Mac)', onUnstored: async (record: unknown) => d.say(await revokePublisherGrant(profile, record, d.fetch)) });
    } catch (e) {
        answer.fail((e as Error).message);
        throw e;
    }
    let replaced: Login[] = [];
    try {
        const conn = await connection(d, l);
        const servers = [typesOf(l, conn)];
        await conn.close();
        await d.store(keyItem(link)).write({ key: got.key });
        await changeState(d.dir, (s) => {
            s.links[link] = { hub, operator: got.operator };
            replaced = s.logins.filter((x) => x.link === link && x.url === l.url);
            s.logins = [...s.logins.filter((x) => !replaced.includes(x)), l];
        });
        await cloud(d, hub, '/helper/sync', { servers }, got.key);
    } catch (e) {
        await signOut(d, l);
        await changeState(d.dir, (s) => { s.logins = s.logins.filter((x) => x.id !== l.id); if (!s.logins.some((x) => x.link === link)) delete s.links[link]; });
        throw e;
    }
    for (const old of replaced) await signOut(d, old);
    d.background.on();
    d.say(`Signed in to ${url.host}. Grok will tell you when something happens, while this Mac is on.`);
    d.say(`To sign out later, ask Grok, or run: node "${ownCopy(d.dir)}" disconnect`);
}

async function signOut(d: Deps, l: Login): Promise<string> {
    const store = d.store(profileOf(l));
    const record = await store.read().catch(() => undefined);
    if (record) await store.forget();
    return revokePublisherGrant(profileOf(l), record, d.fetch);
}

/** Signs out of the chosen servers, forgets a link that has none left, and stops the helper when nothing is. */
export async function disconnect(d: Deps, which: (l: Login) => boolean, dropLink?: string): Promise<void> {
    const before = readState(d.dir);
    const gone = before.logins.filter(which);
    // Forgotten here first, so the running helper stops using them before the server is asked to end them.
    const left = await changeState(d.dir, (s) => {
        s.logins = s.logins.filter((l) => !gone.some((g) => g.id === l.id));
        for (const link of Object.keys(s.links)) if (link === dropLink || !s.logins.some((l) => l.link === link)) delete s.links[link];
    });
    for (const l of gone) d.say(`${new URL(l.url).host}: signed out on this Mac. ${await signOut(d, l)}`);
    // The cloud is told, so the next watch on that server asks for a new sign-in.
    for (const link of new Set(gone.map((l) => l.link))) {
        const key = link === dropLink ? undefined : (await d.store(keyItem(link)).read().catch(() => undefined))?.key;
        if (key) await cloud(d, before.links[link]!.hub, '/helper/sync', { signedOut: gone.filter((l) => l.link === link).map((l) => l.url) }, key)
            .catch((e) => e instanceof Gone || d.say('The Events Cloud could not be told. To watch something there again, ask Grok to sign in first.'));
    }
    for (const link of new Set([...gone.map((l) => l.link), ...(dropLink ? [dropLink] : [])])) if (!left.links[link]) await d.store(keyItem(link)).forget().catch(() => {});
    if (!Object.keys(left.links).length) d.background.off();
}

export function status(d: Deps): void {
    const { logins, links } = readState(d.dir);
    if (!logins.length) return d.say('Not signed in to any server.');
    for (const l of logins) d.say(`${new URL(l.url).host}: ${l.ended ? 'the login has ended; ask Grok to sign in again' : 'signed in'} (events go to ${links[l.link]?.hub})`);
}

// ---- Keeping it running: a login item that starts a copy of this file --------------------------

const LABEL = 'org.agentpolyfill.grok-events';
const ownCopy = (dir: string) => join(dir, 'events.mjs');
/** Where Grok puts the plugin's copy of this file to start a sign-in: a folder every Mac has. */
const brought = () => join(homedir(), 'Library', 'Caches', 'agentpolyfill-events.mjs');
const nativeBinding = (dir: string) => join(dir, `keyring-${process.arch}.node`);
/** The node the login item starts: Homebrew's opt link, not the versioned Cellar folder an upgrade deletes. */
export function lastingNode(exec = process.execPath): string {
    const cellar = /^(.+)\/Cellar\/([^/]+)\/[^/]+\/bin\/node$/.exec(exec);
    const opt = cellar ? join(cellar[1]!, 'opt', cellar[2]!, 'bin', 'node') : '';
    return opt && existsSync(opt) ? opt : exec;
}
const xml = (v: string) => v.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);

export function loginItem(dir: string, self: string): Deps['background'] {
    const plist = join(homedir(), 'Library', 'LaunchAgents', LABEL + '.plist');
    const domain = 'gui/' + process.getuid!();
    const ctl = (...args: string[]) => spawnSync('/bin/launchctl', args, { encoding: 'utf8', timeout: 10_000 }).status === 0;
    return {
        on() {
            const copy = ownCopy(dir);
            if (self !== copy) { copyFileSync(self, copy); chmodSync(copy, 0o600); }
            if (self === brought()) rmSync(self);
            mkdirSync(join(homedir(), 'Library', 'LaunchAgents'), { recursive: true });
            writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key><string>${LABEL}</string>
<key>ProgramArguments</key><array>${[lastingNode(), copy, 'run'].map((a) => `<string>${xml(a)}</string>`).join('')}</array>
<key>EnvironmentVariables</key><dict><key>AGENTPOLYFILL_EVENTS_HOME</key><string>${xml(dir)}</string></dict>
<key>RunAtLoad</key><true/><key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict><key>ThrottleInterval</key><integer>60</integer>
<key>ProcessType</key><string>Background</string></dict></plist>
`, { mode: 0o600 });
            ctl('bootout', `${domain}/${LABEL}`);
            // A job that was just stopped may take a moment to leave.
            for (let i = 0; i < 20 && !ctl('bootstrap', domain, plist); i++) {
                if (i === 19) throw Error(`Signed in, but macOS did not start the helper. Run: node "${copy}" run`);
                Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
            }
        },
        off() {
            // Only the login item that runs this folder's copy.
            const installed = existsSync(plist) && readFileSync(plist, 'utf8').includes(`<string>${xml(ownCopy(dir))}</string>`);
            if (installed) rmSync(plist);
            rmSync(ownCopy(dir), { force: true });
            rmSync(nativeBinding(dir), { force: true });
            // Last: when the helper itself is the caller, this ends it.
            if (installed) ctl('bootout', `${domain}/${LABEL}`);
        },
    };
}

/** A macOS notification. The text goes to the script as an argument, never into it. */
export function notify(line: string): void {
    spawnSync('/usr/bin/osascript', ['-e', 'on run argv', '-e', 'display notification (item 1 of argv) with title "AgentPolyfill Events"', '-e', 'end run', line.slice(0, 300)], { timeout: 10_000, stdio: 'ignore' });
}

/** The Keychain, through a small native module. It comes inside this file, and macOS loads it only from its own. */
export function keychainStore(dir: string, native: () => Uint8Array): Deps['store'] {
    let Entry: unknown;
    return (item) => {
        if (!Entry) {
            const binding = nativeBinding(dir);
            mkdirSync(dir, { recursive: true, mode: 0o700 });
            const tmp = binding + '.' + randomUUID();
            writeFileSync(tmp, native(), { flag: 'wx', mode: 0o600 });
            renameSync(tmp, binding);
            Entry = createRequire(import.meta.url)(binding).AsyncEntry;
        }
        return keychain(item, Entry) as Store;
    };
}

const USAGE = `connect <url> <code>   sign in to a server, with the code the Events Cloud gave Grok
status                 the servers this Mac is signed in to
disconnect [server]    sign out, of one server or all
run                    watch in this window instead of in the background`;

export async function main(argv: string[], self: string, native: () => Uint8Array): Promise<void> {
    const [action, ...args] = argv;
    if (process.platform !== 'darwin') throw Error('Signing in needs macOS: the login is kept in its Keychain.');
    const dir = defaultDir();
    const foreground = args.includes('--foreground');
    const d: Deps = { dir, fetch, open: openBrowser, store: keychainStore(dir, native), say: (line) => console.log(line), notify,
        background: foreground ? { on() {}, off() {} } : loginItem(dir, self) };
    const rest = args.filter((a) => a !== '--foreground');
    if (action === 'connect' && rest.length === 2) {
        await connect(d, rest[0]!, rest[1]!);
        if (foreground) await run(d);
    } else if (action === 'status' && !rest.length) status(d);
    else if (action === 'disconnect' && rest.length < 2) {
        const named = readState(dir).logins.filter((l) => !rest[0] || l.url === rest[0] || new URL(l.url).host === rest[0]);
        if (!named.length) return d.say(rest[0] ? `Not signed in to ${rest[0]}.` : 'Not signed in to any server.');
        await disconnect(d, (l) => named.some((n) => n.id === l.id));
    } else if (action === 'run' && !rest.length) await run(d);
    else throw Error(USAGE);
}
