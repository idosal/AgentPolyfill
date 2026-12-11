// SQLite serializes decisions made by the MCP server and the short-lived Muse hooks.
// A question also needs its session's permit. A hook can withdraw that permit even
// while another process owns the database write lock. Only a new question creates one.
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { chmodSync, closeSync, fsyncSync, ftruncateSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const CONFIRM_TTL_MS = 15 * 60_000;
export const TYPEABLE = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,63}$/;
const digest = (text: string) => createHash('sha256').update(text).digest('hex');
const permits = (base: string) => join(base, 'files-permits');
const permit = (base: string, session: string) => join(permits(base), digest(session));
const missing = (e: unknown) => (e as NodeJS.ErrnoException).code === 'ENOENT';
const busy = (e: unknown) => ((e as { errcode?: number }).errcode ?? 0) % 256 === 5;

function syncDir(dir: string) {
    const fd = openSync(dir, 'r');
    try { fsyncSync(fd); } finally { closeSync(fd); }
}

function remove(file: string) {
    try { unlinkSync(file); } catch (e) { if (!missing(e)) throw e; }
}

// The permit already exists when a yes can be spent. Truncation needs neither a
// writable directory nor space for another file. Sync the empty inode before
// unlinking it so even a recovered directory entry cannot authorize the call.
function withdraw(file: string) {
    try {
        const fd = openSync(file, 'r+');
        try { ftruncateSync(fd, 0); fsyncSync(fd); } finally { closeSync(fd); }
    } catch (e) {
        if (missing(e)) return;
        // An unwritable inode can still be removed from a writable directory.
        remove(file);
        syncDir(dirname(file));
        return;
    }
    try { remove(file); } catch { /* A durably empty permit is already invalid. */ }
}

function entries(dir: string) {
    try { return readdirSync(dir, { withFileTypes: true }); }
    catch (e) { if (!missing(e)) throw e; return []; }
}

// The shared permit can invalidate the entire profile when SQLite is locked and an
// individual permit cannot be withdrawn. Only a transaction clearing the old rows
// may renew it. A fresh generation prevents a rollback from reviving those rows.
const profilePermit = (base: string) => join(base, 'files-profile-permit');
const pendingPurge = (base: string) => join(base, 'files-purge-pending');
const needsPurge = new Set<string>();

function generationMatches(base: string, db: DatabaseSync): boolean {
    if (needsPurge.has(base) || lstatSync(pendingPurge(base), { throwIfNoEntry: false })) return false;
    const generation = db.prepare('SELECT generation FROM permit_generation').get()?.generation;
    try { return readFileSync(profilePermit(base), 'utf8') === generation; }
    catch (e) { if (!missing(e)) throw e; return false; }
}

function renewGeneration(base: string, db: DatabaseSync) {
    const generation = randomUUID();
    db.prepare('INSERT OR REPLACE INTO permit_generation (id,generation) VALUES (1,?)').run(generation);
    writeFileSync(profilePermit(base), generation, { mode: 0o600, flush: true });
}

function transaction<T>(base: string, run: (db: DatabaseSync) => T): T {
    mkdirSync(base, { recursive: true, mode: 0o700 });
    chmodSync(base, 0o700);
    const file = join(base, 'files-confirmation.sqlite');
    // Opening and closing an existing database inode outside SQLite can release
    // another connection's POSIX locks in this process. Only create it exclusively.
    try { writeFileSync(file, '', { flag: 'wx', mode: 0o600 }); }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e; }
    chmodSync(file, 0o600);
    const db = new DatabaseSync(file);
    try {
        db.exec('PRAGMA busy_timeout=1000; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON; PRAGMA temp_store=MEMORY; BEGIN IMMEDIATE');
        const version = db.prepare('PRAGMA user_version').get()!.user_version;
        if (version === 0) {
            db.exec(`CREATE TABLE IF NOT EXISTS issued_codes (code INTEGER PRIMARY KEY);
                     CREATE TABLE IF NOT EXISTS questions (session TEXT PRIMARY KEY, binding TEXT NOT NULL,
                        code INTEGER NOT NULL, phrase TEXT NOT NULL, question TEXT NOT NULL,
                        issued INTEGER NOT NULL, approved INTEGER NOT NULL DEFAULT 0);
                     ALTER TABLE questions ADD COLUMN approved_instance TEXT;
                     CREATE TABLE server_instances (instance TEXT PRIMARY KEY, pid INTEGER NOT NULL UNIQUE);
                     PRAGMA user_version=1`);
            // Old approvals have no record of whether a server was alive. Keep only pending questions.
            for (const row of db.prepare('SELECT session FROM questions WHERE approved=1').all()) spend(base, db, String(row.session));
        }

        if (version === 0 || version === 1) {
            db.exec('CREATE TABLE permit_generation (id INTEGER PRIMARY KEY, generation TEXT NOT NULL); PRAGMA user_version=2');
            renewGeneration(base, db);
        } else if (version !== 2 && version !== 3) throw Error('Unknown confirmation database version');

        if (version !== 3) {
            // Earlier codes appeared in model-visible replies. Retire every outstanding code,
            // preserve the never-reuse history, and securely delete the old raw questions.
            for (const row of db.prepare('SELECT session FROM questions').all()) spend(base, db, String(row.session));
            db.exec("ALTER TABLE questions ADD COLUMN shown INTEGER NOT NULL DEFAULT 0; ALTER TABLE questions ADD COLUMN display_ref TEXT NOT NULL DEFAULT ''; PRAGMA user_version=3");
        }
        const result = run(db);
        db.exec('COMMIT');
        return result;
    } finally {
        db.close(); // SQLite rolls back an uncommitted transaction, including on process death.
    }
}

type Question = { session: string; binding: string; code: number; phrase: string; question: string; issued: number; shown: number; display_ref: string; approved: number };
const read = (db: DatabaseSync, session: string) => db.prepare('SELECT * FROM questions WHERE session=?').get(session) as Question | undefined;
const fresh = (q: Question, now: number) => now >= q.issued && now - q.issued <= CONFIRM_TTL_MS;

function permitted(base: string, q: Question) {
    try { return readFileSync(permit(base, q.session), 'utf8') === String(q.code); }
    catch (e) { if (!missing(e)) throw e; return false; }
}

function spend(base: string, db: DatabaseSync, session: string) {
    let claimed = true;
    try { unlinkSync(permit(base, session)); }
    catch (e) { if (!missing(e)) throw e; claimed = false; }
    db.prepare('DELETE FROM questions WHERE session=?').run(session);
    return claimed;
}

export type Asked = { ready: number } | { pending: string; reference: string } | { unavailable: string };
type Options = { sending?: boolean; now?: () => number; drawCode?: () => number };

export function askTyped(base: string, session: string | undefined, server: string, tool: string, question: string, bound: string, options: Options = {}): Asked {
    if (!session) return { unavailable: 'Muse did not say which session this call is from' };
    if (!TYPEABLE.test(server) || !TYPEABLE.test(tool)) return { unavailable: "the server's or the tool's name can't be written in a phrase to type" };
    const binding = digest(question + '\0' + bound);
    try {
        return transaction(base, db => {
            if (!generationMatches(base, db)) {
                db.exec('DELETE FROM questions');
                renewGeneration(base, db);
                // If COMMIT fails, the new file still disagrees with the old database generation.
                remove(pendingPurge(base));
                needsPurge.delete(base);
            }
            const previous = read(db, session);
            const now = (options.now ?? Date.now)();
            if (previous?.binding === binding && fresh(previous, now) && permitted(base, previous)) {
                if (previous.approved) return { ready: previous.code };
                const reference = randomUUID();
                db.prepare('UPDATE questions SET display_ref=?, shown=0 WHERE session=?').run(reference, session);
                return { pending: previous.phrase, reference };
            }
            const reserve = db.prepare('INSERT INTO issued_codes VALUES (?) ON CONFLICT DO NOTHING');
            const draw = options.drawCode ?? (() => randomInt(1_000_000, 10_000_000));
            for (let tries = 0; tries < 64; tries++) {
                const code = draw();
                if (!Number.isInteger(code) || code < 1_000_000 || code >= 10_000_000) throw Error('Invalid confirmation code');
                if (!reserve.run(code).changes) continue;
                const phrase = `${options.sending ? 'send' : 'save'} ${server} ${tool} ${code}`;
                const reference = randomUUID();
                db.prepare('INSERT OR REPLACE INTO questions (session,binding,code,phrase,question,issued,display_ref) VALUES (?, ?, ?, ?, ?, ?, ?)')
                    .run(session, binding, code, phrase, digest(question), now, reference);
                mkdirSync(permits(base), { recursive: true, mode: 0o700 });
                writeFileSync(permit(base, session), String(code), { mode: 0o600, flush: true });
                return { pending: phrase, reference };
            }
            if (previous) spend(base, db, session);
            return { unavailable: 'could not allocate a fresh confirmation code' };
        });
    } catch (e) {
        if (busy(e)) return { unavailable: 'the confirmation database is busy; try again' };
        throw e;
    }
}

function withdrawAll(base: string) {
    let complete = true;
    try {
        for (const f of entries(permits(base))) {
            if (!/^[a-f0-9]{64}$/.test(f.name)) continue;
            try { withdraw(join(permits(base), f.name)); }
            catch { complete = false; }
        }
    } catch { complete = false; }
    if (!complete) {
        try {
            if (lstatSync(profilePermit(base), { throwIfNoEntry: false })) {
                withdraw(profilePermit(base));
                return;
            }
        } catch { /* Record the purge separately if the profile permit is inaccessible. */ }
        needsPurge.add(base);
        try {
            writeFileSync(pendingPurge(base), '', { mode: 0o600, flush: true });
            syncDir(base);
        } catch { /* The observing process must still clear all rows before issuing another permit. */ }
    }
}

function clear(db: DatabaseSync, base: string) {
    // This also covers an off observation in the final policy lookup. If COMMIT
    // fails later, its rollback cannot resurrect the withdrawn permits.
    withdrawAll(base);
    db.exec('DELETE FROM questions');
}

/** Called at the shared client's final dispatch check. The unique code identifies the question and its binding. */
export function consume(base: string, session: string, code: number, policy: () => 'current' | 'changed' | 'off', clock = Date.now): boolean {
    return transaction(base, db => {
        const q = read(db, session);
        if (!q?.approved || !q.shown || q.code !== code) return false;
        const status = policy();
        if (status === 'off') { clear(db, base); return false; }
        if (!generationMatches(base, db)) return false;
        const allowed = status === 'current' && permitted(base, q) && fresh(q, clock());
        // Removing the permit also arbitrates with a timed-out hook outside SQLite.
        const claimed = spend(base, db, session);
        return allowed && claimed && generationMatches(base, db);
    });
}

export const ASK_AGAIN = 'Muse could not confirm that the full Files question was shown. Please ask again.';

export function confirmFromPrompt(base: string, session: string, prompt: string, enabled = true, clock = Date.now): string | undefined {
    try {
        return transaction(base, db => {
            const q = read(db, session);
            if (!q) return;
            if (!enabled || !generationMatches(base, db) || !fresh(q, clock()) || !permitted(base, q)) {
                spend(base, db, session);
                return;
            }
            if (prompt.trim().replace(/\s+/g, ' ') !== q.phrase) {
                if (q.approved || /^(?:no|cancel|decline|decline this file call)[.!]?$/i.test(prompt.trim())) spend(base, db, session);
                return;
            }
            if (!q.shown) { spend(base, db, session); return ASK_AGAIN; }
            if (q.approved) return;
            const instance = liveInstance(db);
            db.prepare('UPDATE questions SET approved=1, approved_instance=? WHERE session=?').run(instance, session);
            return q.phrase.split(' ').slice(1, 3).join(' / ');
        });
    } catch {
        // No SQLite lock or free data blocks are needed to withdraw an existing permit.
        withdraw(permit(base, session));
    }
}

export function openQuestion(base: string, session: string, clock = Date.now) {
    return transaction(base, db => {
        const q = read(db, session);
        if (q && !q.approved && generationMatches(base, db) && fresh(q, clock()) && permitted(base, q)) return { questionHash: q.question, phrase: q.phrase, reference: q.display_ref };
    });
}

export function displayRequest(question: string, reference: string) {
    return ['Review the Files confirmation in Muse. If the full question and phrase do not appear, ask again.',
        'Files question ' + reference, question, 'End Files question ' + reference].join('\n');
}

/** Deliver exactly this pending question and record the successful trusted output together. */
export function showQuestion(base: string, session: string, response: unknown, deliver: (question: string, phrase: string) => void, clock = Date.now) {
    return transaction(base, db => {
        const q = read(db, session);
        if (!q || q.approved || !generationMatches(base, db) || !fresh(q, clock()) || !permitted(base, q)) return false;
        const begin = 'Files question ' + q.display_ref + '\n';
        const end = '\nEnd Files question ' + q.display_ref;
        const extract = (v: unknown, depth = 0): string | undefined => {
            if (depth > 4) return;
            if (typeof v === 'string') {
                const at = v.indexOf(begin);
                const stop = v.indexOf(end, at + begin.length);
                if (at >= 0 && stop >= 0) {
                    const text = v.slice(at + begin.length, stop);
                    if (digest(text) === q.question) return text;
                }
                try { return extract(JSON.parse(v), depth + 1); } catch { return; }
            }
            if (Array.isArray(v)) {
                for (const child of v) {
                    const text = extract(child, depth + 1);
                    if (text !== undefined) return text;
                }
            } else if (v && typeof v === 'object') {
                const block = v as Record<string, unknown>;
                return extract(block.type === 'text' ? block.text : block.content, depth + 1);
            }
        };
        const text = extract(response);
        if (text === undefined) return false;
        deliver(text, q.phrase);
        db.prepare('UPDATE questions SET shown=1 WHERE session=? AND code=?').run(session, q.code);
        return true;
    });
}

export function sweep(base: string, clock = Date.now) {
    transaction(base, db => {
        const expired = db.prepare('SELECT session FROM questions WHERE issued < ?').all(clock() - CONFIRM_TTL_MS);
        for (const row of expired) spend(base, db, String(row.session));
    });
}

// Several Muse sessions can have servers open on the same profile. Prefer the most
// recent live registration and remove registrations left behind by dead processes.
function liveInstance(db: DatabaseSync): string | null {
    let latest: string | null = null;
    for (const row of db.prepare('SELECT instance, pid FROM server_instances ORDER BY rowid').all()) {
        try { process.kill(Number(row.pid), 0); }
        catch (e) {
            const code = (e as NodeJS.ErrnoException).code;
            if (code === 'ESRCH') {
                db.prepare('DELETE FROM server_instances WHERE instance=?').run(row.instance);
                continue;
            }
            if (code !== 'EPERM') throw e;
        }
        latest = String(row.instance);
    }
    return latest;
}

export function registerServer(base: string): string {
    const instance = randomUUID();
    try {
        transaction(base, db => {
            // Every stored instance ID predates this registration. NULL means the hook saw no live server.
            for (const row of db.prepare('SELECT session FROM questions WHERE approved=1 AND approved_instance IS NOT NULL').all()) {
                spend(base, db, String(row.session));
            }
            liveInstance(db); // Reap dead registrations even on runs with no approval.
            db.prepare('INSERT OR REPLACE INTO server_instances (instance,pid) VALUES (?,?)').run(instance, process.pid);
        });
    } catch (e) {
        withdrawAll(base);
        throw e;
    }
    return instance;
}

export function unregisterServer(base: string, instance: string): void {
    transaction(base, db => db.prepare('DELETE FROM server_instances WHERE instance=?').run(instance));
}

/** Every observed off state ends all outstanding questions across the profile. */
export function purge(base: string) {
    try { transaction(base, db => clear(db, base)); }
    catch (e) {
        // A busy or broken database cannot allow its outstanding approvals to survive off.
        withdrawAll(base);
        throw e;
    }
}

/** Old processes must be stopped on upgrade. Never import a legacy approval. */
export function cleanLegacy(base: string) {
    const threads = join(base, 'threads');
    for (const session of entries(threads)) {
        if (!session.isDirectory() || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(session.name)) continue;
        const dir = join(threads, session.name);
        for (const f of entries(dir)) {
            if (f.isFile() && /^(?:files\.lock|files-confirmation\.json(?:\.\d+\.[0-9a-f]{8}\.tmp)?)$/.test(f.name)) remove(join(dir, f.name));
        }
    }
}
