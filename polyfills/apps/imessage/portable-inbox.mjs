import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { sealedRecords } from './sealed-records.mjs';
import { canonical } from './agent-client.mjs';

export function portableInbox(db, config) {
    // The broker holds an exclusive lock on this owner-only directory.
    const path = join(dirname(config.socket), 'portable-inbox.key');
    if (!existsSync(path)) {
        const temp = path + '.new';
        writeFileSync(temp, randomBytes(32), {mode:0o600, flush:true});
        renameSync(temp, path);
    }
    const route = createHash('sha256').update(JSON.stringify(canonical(config))).digest('hex');
    const {seal, open} = sealedRecords(readFileSync(path), route);
    db.exec(`PRAGMA secure_delete=ON;
        CREATE TABLE IF NOT EXISTS portable_messages (id TEXT PRIMARY KEY) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS portable_owner (id INTEGER PRIMARY KEY CHECK(id=1), route TEXT, owner BLOB, seq INTEGER);
        CREATE TABLE IF NOT EXISTS portable_pending (seq INTEGER PRIMARY KEY, expires INTEGER, body BLOB);`);
    function reset() {
        db.exec('BEGIN IMMEDIATE; DELETE FROM portable_owner; DELETE FROM portable_pending; COMMIT;');
    }
    const readOwner = db.prepare('SELECT * FROM portable_owner');
    const previous = readOwner.get();
    if (previous && previous.route !== route) reset();
    const expire = () => db.prepare('DELETE FROM portable_pending WHERE expires<=?').run(Date.now());
    return {
        restore() {
            const saved = readOwner.get();
            if (!saved || saved.route !== route) return;
            expire();
            return { owner:open('owner', saved.owner), seq:saved.seq,
                pending:db.prepare('SELECT seq,body FROM portable_pending ORDER BY seq').all().map(row => open(row.seq, row.body)) };
        },
        pair(owner) {
            db.prepare('INSERT INTO portable_owner VALUES(1,?,?,0)').run(route, seal('owner', owner));
        },
        admit(hash, item, lifetime) {
            const encrypted = seal(item.seq, item);
            db.exec('BEGIN IMMEDIATE');
            try {
                const fresh = !!db.prepare('INSERT OR IGNORE INTO portable_messages VALUES(?)').run(hash).changes;
                if (fresh) {
                    db.prepare('UPDATE portable_owner SET seq=? WHERE id=1').run(item.seq);
                    db.prepare('INSERT INTO portable_pending VALUES(?,?,?)').run(item.seq, item.time + lifetime, encrypted);
                    db.prepare('DELETE FROM portable_pending WHERE seq<=?').run(item.seq - 64);
                }
                db.exec('COMMIT');
                return fresh;
            } catch (error) { db.exec('ROLLBACK'); throw error; }
        },
        retire(seq) { db.prepare('DELETE FROM portable_pending WHERE seq=?').run(seq); },
        expire, reset,
    };
}
