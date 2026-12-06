import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { writeAtomic } from '../../core/src/store.ts';
import { coordinationDir, withSessionLock } from './session-lock.ts';

type Notice = { id: string; source: string; grant: string; event: string; expiresAt: number; reminded: boolean; displayed?: boolean; payload?: unknown };
const receipt = (dir: string) => join(dir, 'unread-monitor-notice.json');

export function markUnread(base: string, session: string, notice: Omit<Notice,'reminded'>) {
    return withSessionLock(base, session, dir => {
        writeAtomic(receipt(dir), JSON.stringify({ ...notice, reminded: false }));
        return true;
    });
}

export function clearUnread(base: string, session: string, id: string) {
    withSessionLock(base, session, dir => {
        const file = receipt(dir);
        if (existsSync(file) && JSON.parse(readFileSync(file, 'utf8')).id === id) unlinkSync(file);
    });
}

export function remindUnread(base: string, session: string, permitted: (source: string, grant: string) => boolean) {
    if (!existsSync(receipt(coordinationDir(base, session)))) return;
    return withSessionLock(base, session, dir => {
        const file = receipt(dir);
        if (!existsSync(file)) return;
        const notice: Notice = JSON.parse(readFileSync(file, 'utf8'));
        if (notice.displayed || !(notice.expiresAt > Date.now()) || !permitted(notice.source, notice.grant)) return;
        if (notice.reminded) {
            writeAtomic(file, JSON.stringify({ ...notice, displayed: true }));
            return { systemMessage: `MCP Events: ${notice.event} arrived from ${notice.source}.` };
        }
        writeAtomic(file, JSON.stringify({ ...notice, reminded: true }));
        return { decision: 'block', reason: 'The event the user asked to hear about has arrived. Its notice is unread. Call the Events monitor’s read_notice now and tell the user what arrived, including the event ID.' };
    });
}

/** The declaring plugin keeps the monitor result until this session reads it. */
export function bundledNotice(base: string, session: string, consume = false) {
    if (!existsSync(receipt(coordinationDir(base, session)))) return;
    return withSessionLock(base, session, dir => {
        const file = receipt(dir);
        if (!existsSync(file)) return;
        const notice: Notice = JSON.parse(readFileSync(file, 'utf8'));
        if (notice.payload === undefined) return;
        if (consume) unlinkSync(file);
        return { source: notice.source, event: notice.payload };
    });
}
