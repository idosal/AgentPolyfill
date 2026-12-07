// Each row belongs to a host session. Separate claims can update different tasks in the same store.
import { randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { TaskState } from '../../core/src/protocol.ts';

export type Job = {
    publisher: string;
    fingerprint: string;
    state: TaskState;
    next: number;
    expires: number;
    /** Keys consumed before sending an answer. A cancellation sets this to null. */
    attempted?: string[] | null;
};
export class Handles {
    readonly db: DatabaseSync;
    readonly session: string;
    constructor(base: string, session: string) {
        this.session = session;
        mkdirSync(base, { recursive: true, mode: 0o700 });
        const dir = lstatSync(base);
        if (!dir.isDirectory() || (process.getuid && (dir.uid !== process.getuid() || (dir.mode & 0o077))))
            throw Error('Tasks needs a private data folder.');
        const file = join(base, 'tasks.sqlite');
        const fd = openSync(file, constants.O_CREAT | constants.O_RDWR | (constants.O_NOFOLLOW ?? 0), 0o600);
        try {
            const stat = fstatSync(fd);
            if (!stat.isFile() || stat.nlink !== 1 || (process.getuid && (stat.uid !== process.getuid() || (stat.mode & 0o077))))
                throw Error('Tasks needs a private handle store.');
        } finally { closeSync(fd); }
        this.db = new DatabaseSync(file);
        this.db.exec('PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS handles (id TEXT PRIMARY KEY, session TEXT NOT NULL, expires INTEGER NOT NULL, job TEXT)');
        this.prune();
    }
    prune() { this.db.prepare('DELETE FROM handles WHERE expires <= ?').run(Date.now()); }
    reserve() {
        this.prune();
        const id = randomUUID();
        const inserted = this.db.prepare(`INSERT INTO handles (id, session, expires)
            SELECT ?, ?, ? WHERE (SELECT count(*) FROM handles WHERE session = ?) < 64`)
            .run(id, this.session, Date.now() + 3600000, this.session);
        return inserted.changes ? id : undefined;
    }
    exists(id: string) {
        return !!this.db.prepare('SELECT 1 FROM handles WHERE session = ? AND id = ? AND expires > ?').get(this.session, id, Date.now());
    }
    get(id: string): Job | undefined {
        const row = this.db.prepare('SELECT job FROM handles WHERE session = ? AND id = ? AND expires > ?').get(this.session, id, Date.now());
        return typeof row?.job === 'string' ? JSON.parse(row.job) : undefined;
    }
    save(id: string, job: Job) {
        this.db.prepare('UPDATE handles SET expires = ?, job = ? WHERE session = ? AND id = ?')
            .run(job.expires, JSON.stringify(job), this.session, id);
    }
    drop(id: string) { this.db.prepare('DELETE FROM handles WHERE session = ? AND id = ?').run(this.session, id); }
    close() { this.db.close(); }
}
