// All declaring owners spend the same session allowance, including separate copies.
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { createClaimStore } from '../../core/src/bundle/index.ts';
import { WakeBudget, wakeLimits } from '../../core/src/wake.ts';
import { sendWake } from './waker.ts';
import type { JoinedSession } from './main.ts';

export function sessionBudget(home: string, session: JoinedSession, env: NodeJS.ProcessEnv) {
    const id = session.sessionId.toLowerCase();
    const claims = createClaimStore({ directory: join(home, 'events-claims'), session: id, hostPid: process.pid, holder: 'wake' });
    const folder = join(home, 'events-wake');
    mkdirSync(folder, { mode: 0o700, recursive: true });
    const budget = () => {
        const b = new WakeBudget(wakeLimits(env), join(folder, id + '.json'), { liftAfterMs: 3600000 });
        if (b.handed) b.woke([]);
        if (b.noticeHanded) b.pause();
        return b;
    };
    return {
        async spoke() {
            for (let attempt = 0; attempt < 50; attempt++) {
                if (await claims.take('wake')) {
                    try { budget().spoke(); } finally { await claims.release('wake'); }
                    return;
                }
                await delay(100);
            }
        },
        async send(owner: string, text: string): ReturnType<typeof sendWake> {
            if (!await claims.take('wake')) return { ok: false, why: 'Another Events wake is pending.' };
            try {
                const b = budget(), gate = b.gate([]);
                const held = { ok: false as const, why: 'The session has reached its Events wake allowance.' };
                if (gate.kind === 'paused' || gate.kind === 'wait') return held;
                if (gate.kind === 'notice') b.handNotice();
                else if (!b.handBatch([], 0)) return { ok: false, why: 'Could not record the wake allowance.' };
                const msg = gate.kind === 'notice' ? '[mcp-events] ' + owner + ' has events waiting. This session reached its hourly Events wake limit.' : text;
                const result = await sendWake(session, msg, Number(env.MCP_EVENTS_SEND_TIMEOUT_MS ?? 60000));
                if (gate.kind === 'notice') {
                    if (result.ok || result.maybe) b.pause();
                    else b.dropNotice();
                    return held;
                }
                if (result.ok || result.maybe) b.woke([]);
                else b.dropHanded();
                return result;
            } finally { await claims.release('wake'); }
        }
    };
}
