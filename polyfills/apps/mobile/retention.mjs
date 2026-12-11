import { DatabaseSync } from 'node:sqlite';
import { openSync, closeSync } from 'node:fs';
import { sealedRecords } from '../imessage/sealed-records.mjs';

const maxBytes = 96 * 1024 * 1024;
const maxResults = 128;

// The same record encryption as Messages, with mobile-specific AAD and
// lifetime. The database contains opaque IDs, deadlines and encrypted records.
export function retainedMobileResults({file = ':memory:', key, scope}) {
    if (file !== ':memory:') closeSync(openSync(file, 'a', 0o600));
    const db = new DatabaseSync(file);
    const {seal, open} = sealedRecords(key, ['agentpolyfill-mobile-v1', scope]);
    db.exec(`PRAGMA secure_delete=ON;
        CREATE TABLE IF NOT EXISTS results (
            id TEXT PRIMARY KEY, expires INTEGER NOT NULL, payload BLOB NOT NULL
        ) WITHOUT ROWID;
        CREATE INDEX IF NOT EXISTS results_expiration ON results (expires);`);
    const remove = db.prepare('DELETE FROM results WHERE id=?');
    const expire = db.prepare('DELETE FROM results WHERE expires<=?');
    const select = db.prepare('SELECT expires,payload FROM results WHERE id=?');
    const insert = db.prepare('INSERT INTO results VALUES (?,?,?)');
    const update = db.prepare('UPDATE results SET payload=? WHERE id=?');
    const totals = db.prepare('SELECT count(*) AS count, coalesce(sum(length(payload)),0) AS bytes FROM results');
    const oldest = db.prepare('SELECT id,length(payload) AS bytes FROM results WHERE id<>? ORDER BY expires,id LIMIT 1');
    function read(id, now) {
        const row = select.get(id);
        if (!row) return;
        if (row.expires <= now) {
            remove.run(id);
            return;
        }
        try { return {...open([id, row.expires], row.payload), expires: row.expires}; }
        catch { remove.run(id); }
    }
    return {
        read,
        save(id, expires, value, now) {
            const payload = seal([id, expires], value);
            if (payload.length > maxBytes / 2) throw Error('The result exceeds the retention limit.');
            db.exec('BEGIN IMMEDIATE');
            try {
                expire.run(now);
                insert.run(id, expires, payload);
                const size = totals.get();
                while (size.count > maxResults || size.bytes > maxBytes) {
                    const row = oldest.get(id);
                    remove.run(row.id);
                    size.count--;
                    size.bytes -= row.bytes;
                }
                db.exec('COMMIT');
            } catch (error) {
                db.exec('ROLLBACK');
                throw error;
            }
        },
        saveContext(id, context, now) {
            const record = read(id, now);
            if (!record) return false;
            const {expires, ...value} = record;
            update.run(seal([id, expires], {...value, context}), id);
            return true;
        },
        prune(now) { expire.run(now); },
        close() { db.close(); },
    };
}
