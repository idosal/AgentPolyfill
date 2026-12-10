import { createHash, createHmac } from 'node:crypto';
import { sealedRecords } from './sealed-records.mjs';
import { nativeReplyJournal } from './native-reply-journal.mjs';
import { canonical } from './agent-client.mjs';

const digest = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const hour = 3600000, maxBytes = 96 * 1024 * 1024;
export function retainedResults(db, config, names, env = process.env, now = Date.now) {
    const setting = config.resultRetention;
    if (setting === undefined || setting === false) return;
    if (!Number.isInteger(setting?.hours) || setting.hours < 1 || setting.hours > 168 ||
        !/^[A-Za-z_][A-Za-z0-9_]*$/.test(setting.keyEnv ?? '')) throw Error('Invalid resultRetention hours or keyEnv.');
    const hex = env[setting.keyEnv];
    if (!/^[a-f0-9]{64}$/i.test(hex ?? '')) throw Error('Result retention requires a 32-byte hex key.');
    const key = Buffer.from(hex, 'hex');
    const scope = digest([config.chatId, config.socket, config.endpoints ?? {}, config.sendblue?.fromNumber ?? null,
        config.blooio?.channelId ?? null, config.blooio?.teamId ?? null, config.blooio?.bundleId ?? null, config.sendblue?.teamId ?? null, config.sendblue?.bundleId ?? null]);
    const policy = new Map(names.filter(n => config.mcpServers[n].retainResults !== false)
        .map(n => [n, digest([config.mcpServers[n], config.approvedDomains ?? [], config.sendblue?.preview ?? null])]));
    const {seal, open} = sealedRecords(key, scope);
    db.exec(`PRAGMA secure_delete=ON;
        CREATE TABLE IF NOT EXISTS paired_identity (id INTEGER PRIMARY KEY CHECK(id=1), value BLOB NOT NULL);
        CREATE TABLE IF NOT EXISTS saved_results (id TEXT PRIMARY KEY, created INTEGER NOT NULL, deadline INTEGER NOT NULL,
            details BLOB NOT NULL, original BLOB NOT NULL) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS spent_view_ports (port INTEGER PRIMARY KEY);`);
    const mac = value => createHmac('sha256',key).update(JSON.stringify([scope,value])).digest('hex');
    const replies = nativeReplyJournal(db, {seal,open,mac,now});
    const previous = db.prepare('SELECT value FROM paired_identity').get();
    // A wrong key, moved database or different conversation must never reissue the old pairing.
    let identity = previous ? open('board', previous.value) : undefined;
    const consent = digest([[...names].sort().map(n => {
        const {retainResults, ...server} = config.mcpServers[n];
        return [n,server];
    }), config.approvedDomains ?? []]);
    if (identity && identity.consent !== consent) {
        db.exec('BEGIN IMMEDIATE; DELETE FROM paired_identity; DELETE FROM saved_results; DELETE FROM native_replies; COMMIT;');
        identity = undefined;
    }
    const index = new Map();
    const drop = db.prepare('DELETE FROM saved_results WHERE id=?');
    const deadline = (created, until) => Math.min(until, created + setting.hours * hour);
    function valid(id) {
        const row = index.get(id);
        if (row && now() < row.expires) return row;
        if (row) { index.delete(id); drop.run(id); }
    }
    const label = (id, created, until, kind) => [id, created, until, kind];
    for (const {id, created, deadline:until, details} of db.prepare('SELECT id,created,deadline,details FROM saved_results ORDER BY created').all()) {
        if (now() < deadline(created, until)) {
            const key = label(id, created, until, 'meta');
            let meta;
            try { meta = open(key, details); } catch { drop.run(id); continue; }
            const expires = Math.min(meta.expires ?? until, deadline(created, until));
            if (now() < expires && policy.has(meta.source) && meta.policy === policy.get(meta.source)) {
                // A shorter retention policy is durable even across another shutdown.
                if (expires < (meta.expires ?? until)) {
                    meta.expires = expires;
                    db.prepare('UPDATE saved_results SET details=? WHERE id=?').run(seal(key,meta), id);
                }
                index.set(id, {meta, created, until, expires});
                continue;
            }
        }
        drop.run(id);
    }
    const prune = () => {
        replies.prune();
        for (const id of index.keys()) valid(id);
        let bytes = db.prepare('SELECT COALESCE(sum(length(details)+length(original)),0) AS n FROM saved_results').get().n;
        while (index.size > 128 || bytes > maxBytes) {
            const id = index.keys().next().value;
            bytes -= db.prepare('SELECT length(details)+length(original) AS n FROM saved_results WHERE id=?').get(id).n;
            index.delete(id); drop.run(id);
        }
    };
    return {
        replies:policy.size ? replies : undefined,
        identity, saveIdentity: value => db.prepare('INSERT INTO paired_identity VALUES (1,?)').run(seal('board', {...value,consent})),
        reservePort: port => db.prepare('INSERT OR IGNORE INTO spent_view_ports VALUES (?)').run(port).changes === 1,
        list() { return [...index.keys()].filter(valid).map(id => ({id,title:index.get(id).meta.title})); },
        has: id => !!valid(id),
        metadata: id => valid(id)?.meta,
        save(id, source, title, app, preview, attempt) {
            // Even when one app opts out, preserve the membership of a mixed turn.
            // Only its opaque ID is recorded. A missing member cannot be silently replaced.
            if (!policy.has(source)) {
                replies.settle(attempt,id);
                return;
            }
            const created = now(), until = created + setting.hours * hour;
            const {tool,args,result,html,csp,warnings,domain,prefersBorder} = app;
            const meta = {source, title, policy:policy.get(source), ...preview};
            const original = seal(label(id,created,until,'app'), {tool,args,result,html,csp,warnings,domain,prefersBorder});
            if (original.length > maxBytes / 1.5) { replies.settle(attempt,id); return; }
            db.exec('BEGIN IMMEDIATE');
            try {
                db.prepare('INSERT INTO saved_results VALUES (?,?,?,?,?)').run(id, created, until,
                    seal(label(id,created,until,'meta'), meta), original);
                replies.settle(attempt,id);
                db.exec('COMMIT');
            } catch (error) { db.exec('ROLLBACK'); throw error; }
            index.set(id, {meta,created,until,expires:until});
            prune();
        },
        update(id, changes) {
            const row = valid(id);
            if (!row) return;
            Object.assign(row.meta, changes);
            db.prepare('UPDATE saved_results SET details=? WHERE id=?').run(
                seal(label(id,row.created,row.until,'meta'),row.meta), id);
            prune();
        },
        read(id) {
            const row = valid(id);
            if (!row) return;
            const raw = db.prepare('SELECT original FROM saved_results WHERE id=?').get(id);
            try {
                return {meta:row.meta, expires:row.expires, app:open(label(id,row.created,row.until,'app'),raw.original)};
            } catch {
                index.delete(id); drop.run(id);
            }
        },
        revoke() {
            db.exec('BEGIN IMMEDIATE; DELETE FROM saved_results; DELETE FROM paired_identity; DELETE FROM native_replies; COMMIT;');
            index.clear();
        },
        prune,
    };
}
