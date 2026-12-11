import { createHash } from 'node:crypto';
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { writeAtomic } from '../../core/src/store.ts';
import { coordinationDir, withSessionLock } from './session-lock.ts';

export const shellPolicyNotice = 'Start Muse without --disable-shell and ask again. Shell policy blocked this watch, so it cannot wake this session.';

// The native failure hook runs in a different process. Match its WebSocket URL to the
// current preparation without storing the URL that would allow a listener to attach.
export function monitorAttachment(base: string, session: string, ws: string) {
    const key = createHash('sha256').update(ws).digest('hex');
    const file = join(coordinationDir(base, session), 'monitor-attachment.json');
    function current(): { key: string; expiresAt: number; denied?: boolean } | undefined {
        try {
            const record = JSON.parse(readFileSync(file, 'utf8'));
            if (record?.key === key) return record;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
    }
    function settle(deny: boolean) {
        if (!existsSync(file)) return false;
        return withSessionLock(base, session, () => {
            const record = current();
            if (!record || record.denied || Date.now() >= record.expiresAt) return false;
            if (deny) writeAtomic(file, JSON.stringify({ ...record, denied: true }));
            else unlinkSync(file);
            return true;
        }) === true;
    }
    return {
        prepare(expiresAt: number) {
            if (!withSessionLock(base, session, () => {
                writeAtomic(file, JSON.stringify({ key, expiresAt }));
                return true;
            })) throw Error('This session is handling another watch request.');
        },
        deny: () => settle(true),
        attach: () => settle(false),
        denied: () => current()?.denied === true,
        close() {
            if (existsSync(file)) withSessionLock(base, session, () => { if (current()) unlinkSync(file); });
        }
    };
}
