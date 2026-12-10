import { createHash } from 'node:crypto';
import { privateFile } from './private-file.ts';
import { isAbsolute } from 'node:path';
import { destination as routineUrl } from './deliver.ts';

export function destination(env, post = fetch) {
    let urlValue = env.GROK_ROUTINE_URL,
        key = env.GROK_ROUTINE_KEY;
    if (env.GROK_ROUTINE_FILE) {
        if (!isAbsolute(env.GROK_ROUTINE_FILE)) throw Error('Use an absolute routine credential file path.');
        const contents = privateFile(env.GROK_ROUTINE_FILE, { secret: true });
        try {
            ({ url: urlValue, key } = JSON.parse(contents));
        } catch {
            throw Error('Invalid JSON in the private routine credential file.');
        }
    }
    if (!urlValue) throw Error('Set the URL and key for the configured routine.');
    const url = routineUrl(urlValue);
    if (typeof key !== 'string' || !/^[A-Za-z0-9._~+/=-]{12,512}$/.test(key)) throw Error('Set a valid routine key.');
    return {
        identity: createHash('sha256').update(url.href).digest('hex'),
        async send(body) {
            const response = await post(url, {
                method: 'POST',
                redirect: 'error',
                signal: AbortSignal.timeout(15000),
                headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
                body
            }).catch(() => {
                throw Error('Routine request failed.');
            });
            await response.body?.cancel();
            if (response.status === 408 || response.status === 429) throw new Refused(response.status, response.headers.get('retry-after'));
            if (response.status !== 200) throw Error('Routine returned HTTP ' + response.status);
        }
    };
}

// Grok refused the wake (HTTP 408 or 429), so it started no run and the same batch can be sent again.
// Any other answer, or none, may have started a run.
export class Refused extends Error {
    constructor(status, retryAfter) {
        super('Routine returned HTTP ' + status);
        this.retryAfter = retryAfter;
    }
}

// When to send a refused batch again: when Grok's Retry-After says, otherwise after 1, 2, 4, 8, then
// 15 minutes; never sooner than a second or later than an hour.
export function resendDelay(retryAfter, refusals, now = Date.now()) {
    const asked = /^\d+$/.test(retryAfter ?? '') ? Number(retryAfter) * 1000 : Date.parse(retryAfter ?? '') - now;
    const ms = Number.isFinite(asked) ? asked : Math.min(60000 * 2 ** Math.min(Math.max(refusals - 1, 0), 4), 900000);
    return Math.min(Math.max(ms, 1000), 3600000);
}

const identifier = (value) => {
    if (Number.isSafeInteger(value)) return String(value);
    return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:@/+~-]{0,127}$/.test(value) ? value : undefined;
};
export function notification(batch, records, settings, summary) {
    const body = { source: 'mcp-events', batch };
    if (!summary) return body;
    body.events = records.map((r) => {
        const policy = settings.get(r.watch);
        const entry = { source: r.server, watch: r.note || r.watch, handle: r.id, eventId: identifier(r.eventId) };
        if (policy) {
            const data = r.data ?? {};
            entry.ticketId = identifier(data[policy.idField ?? 'id']);
            if (policy.includeTitle && typeof data.title === 'string')
                entry.title = Array.from(data.title.replace(/[\p{C}\p{Z}]+/gu, ' ').trim())
                    .slice(0, 160)
                    .join('');
        }
        return entry;
    });
    return body;
}
