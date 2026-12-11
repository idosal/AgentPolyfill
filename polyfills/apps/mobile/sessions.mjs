import { createHash, randomBytes } from 'node:crypto';

export const token = () => randomBytes(32).toString('base64url');
const hash = value => typeof value === 'string' && createHash('sha256').update(value).digest('hex');
const minute = 60_000;

export function mobileSessions({store, host, now = Date.now, claimMs = 10 * minute, browserMs = 30 * minute}) {
    const claims = new Map(), browsers = new Map(), frames = new Map(), byResult = new Map();

    function revoke(grant) {
        browsers.delete(grant.key);
        frames.delete(grant.frame);
        byResult.delete(grant.id);
        grant.tickets.clear();
    }

    function prune() {
        const time = now();
        for (const [key, claim] of claims) {
            if (claim.expires <= time) claims.delete(key);
        }
        for (const grant of browsers.values()) {
            if (grant.expires <= time) revoke(grant);
        }
    }

    return {
        issue(id, record) {
            prune();
            if (!record || record.expires <= now()) return;
            for (const [key, claim] of claims) {
                if (claim.id === id) claims.delete(key);
            }
            if (claims.size >= 128) return;
            const secret = token();
            claims.set(hash(secret), {id, expires: Math.min(now() + claimMs, record.expires)});
            return host + '/app#' + secret;
        },
        claim(secret) {
            prune();
            const key = hash(secret), claim = claims.get(key);
            if (!claim) return;
            // Consume synchronously before issuing anything, including on competing POSTs.
            claims.delete(key);
            const record = store.read(claim.id, now());
            if (!record) return;
            const previous = byResult.get(claim.id);
            if (previous) revoke(previous);
            if (browsers.size >= 128) return;
            const bearer = token();
            const grant = {id:claim.id, key:hash(bearer), frame:token(),
                expires:Math.min(now() + browserMs, record.expires), tickets:new Map()};
            browsers.set(grant.key, grant);
            frames.set(grant.frame, grant);
            byResult.set(grant.id, grant);
            return {bearer, grant, record};
        },
        browser(bearer) {
            prune();
            return browsers.get(hash(bearer));
        },
        frame(frame) {
            prune();
            return frames.get(frame);
        },
        current(grant) {
            prune();
            return browsers.get(grant.key) === grant;
        },
        revoke,
        prune,
    };
}

export function approvalTickets({now = Date.now, lifetimeMs = 90_000} = {}) {
    return {
        offer(grant, execute) {
            for (const [id, item] of grant.tickets) {
                if (item.expires <= now()) grant.tickets.delete(id);
            }
            if (grant.tickets.size >= 16) return;
            const ticket = token();
            grant.tickets.set(ticket, {execute, expires:now() + lifetimeMs});
            return ticket;
        },
        async decide(grant, ticket, allow) {
            const item = grant.tickets.get(ticket);
            grant.tickets.delete(ticket);
            if (allow !== true || !item || item.expires <= now()) return;
            return {result:await item.execute()};
        },
    };
}

export function toolDispatches({limit = 512} = {}) {
    const ids = new Set();
    return {
        reserve(id) {
            if (ids.has(id)) return false;
            if (ids.size >= limit) throw Error('The MCP session reached its tool-call limit.');
            ids.add(id);
            return true;
        },
    };
}
