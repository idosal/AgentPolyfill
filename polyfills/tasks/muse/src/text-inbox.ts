import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { privateDatabase } from './private-db.ts';

const file = 'typed-answers.sqlite';

export class TextInbox {
    readonly base: string;
    readonly session: string;
    constructor(base: string, session: string) {
        this.base = base;
        this.session = session;
    }

    private open() {
        const db = privateDatabase(this.base, file);
        db.exec(`PRAGMA busy_timeout=3000; PRAGMA secure_delete=ON;
            CREATE TABLE IF NOT EXISTS questions (session TEXT, id TEXT, expires INTEGER, answer TEXT, PRIMARY KEY(session,id))`);
        db.prepare('DELETE FROM questions WHERE expires <= ?').run(Date.now());
        return db;
    }

    offer(id: string, expires: number) {
        const db = this.open();
        try {
            db.prepare('INSERT INTO questions(session,id,expires) VALUES(?,?,?)').run(this.session, id, expires);
        } finally { db.close(); }
    }

    keep(id: string, expires: number) {
        const db = this.open();
        try { db.prepare('UPDATE questions SET expires=? WHERE session=? AND id=?').run(expires, this.session, id); }
        finally { db.close(); }
    }

    // Only the host's UserPromptSubmit hook calls this method.
    record(prompt: string) {
        const match = /^answer ([a-f0-9]{12}) ([\s\S]*)$/u.exec(prompt);
        if (!match || match[2].length > 8192 || !existsSync(join(this.base, file))) return false;
        const db = this.open();
        try {
            return !!db.prepare('UPDATE questions SET answer=? WHERE session=? AND id=? AND expires>? AND answer IS NULL')
                .run(match[2], this.session, match[1], Date.now()).changes;
        } finally { db.close(); }
    }

    take(id: string) {
        const db = this.open();
        try {
            // Reading SQLite TEXT as bytes preserves embedded NULs on Node 22.
            const row = db.prepare('DELETE FROM questions WHERE session=? AND id=? AND expires>? AND answer IS NOT NULL RETURNING CAST(answer AS BLOB) AS bytes')
                .get(this.session, id, Date.now());
            return row?.bytes instanceof Uint8Array ? Buffer.from(row.bytes).toString('utf8') : undefined;
        } finally { db.close(); }
    }

    discard(id: string) {
        const db = this.open();
        try { db.prepare('DELETE FROM questions WHERE session=? AND id=?').run(this.session, id); }
        finally { db.close(); }
    }
}

export function recordPrompt(input: Record<string, unknown>, session: string, base: string) {
    if (input.hook_event_name !== 'UserPromptSubmit' || input.session_id !== session ||
        process.env.MUSE_THREAD_ID !== session || typeof input.prompt !== 'string' ||
        !new TextInbox(base, session).record(input.prompt)) return;
    return { hookSpecificOutput: { hookEventName: 'UserPromptSubmit',
        additionalContext: 'The person typed their answer. Call reply_to_task_text for that question using only its handle and question_id.' } };
}
