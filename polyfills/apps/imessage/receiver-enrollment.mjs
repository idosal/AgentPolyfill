import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';

import {directConfirmation} from './direct-replies.mjs';

const confirmationPrefix = 'Connect MCP Apps ';
export const isReceiverConfirmation = text => typeof text === 'string' && (/^Connect MCP Apps [A-Za-z0-9_-]{22}$/.test(text) || directConfirmation.test(text));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const windowMs = 120_000;
const emptyDigest = sha('');

// A public result URL identifies the conversation gateway. Only the trusted inbound
// adapter can authorize a device. Its private signing key never crosses Messages.
export function receiverEnrollment(db, board, chatId, now = Date.now) {
    db.exec('CREATE TABLE IF NOT EXISTS receiver_devices (board TEXT, kid TEXT, point TEXT NOT NULL, PRIMARY KEY(board,kid)) WITHOUT ROWID');
    db.prepare('DELETE FROM receiver_devices WHERE board != ?').run(board);
    db.exec('CREATE TABLE IF NOT EXISTS receiver_nonces (token TEXT PRIMARY KEY, expires INTEGER NOT NULL) WITHOUT ROWID');
    const expireNonces = db.prepare('DELETE FROM receiver_nonces WHERE expires <= ?');
    const nonceCount = db.prepare('SELECT COUNT(*) AS n FROM receiver_nonces');
    const recordNonce = db.prepare('INSERT OR IGNORE INTO receiver_nonces VALUES (?,?)');
    const pending = new Map();
    const get = db.prepare('SELECT point FROM receiver_devices WHERE board=? AND kid=?');
    const count = db.prepare('SELECT COUNT(*) AS n FROM receiver_devices WHERE board=?');
    const add = db.prepare('INSERT OR IGNORE INTO receiver_devices VALUES (?,?,?)');
    function prunePending() {
        for (const [key, value] of pending) if (value.until <= now()) pending.delete(key);
    }
    function publicKey(point) {
        if (typeof point !== 'string' || !/^[A-Za-z0-9_-]{87}$/.test(point)) return;
        const raw = Buffer.from(point,'base64url');
        if (raw.length !== 65 || raw[0] !== 4 || raw.toString('base64url') !== point) return;
        try {
            return createPublicKey({format:'jwk',key:{kty:'EC',crv:'P-256',
                x:raw.subarray(1,33).toString('base64url'), y:raw.subarray(33).toString('base64url')}});
        } catch { return; }
    }
    return {
        begin(id, point) {
            if (!publicKey(point)) return;
            const kid = sha(Buffer.from(point,'base64url'));
            prunePending();
            let forResult = 0;
            for (const [code, item] of pending) {
                if (item.id !== id) continue;
                if (item.point === point) return confirmationPrefix + code;
                forResult++;
            }
            if (forResult >= 4 || pending.size >= 128 || count.get(board).n >= 128) return;
            const code = randomBytes(16).toString('base64url');
            pending.set(code, {point, kid, id, until:now()+300_000});
            return confirmationPrefix + code;
        },
        confirm(text, actor, resultExists) {
            if (!isReceiverConfirmation(text) ||
                chatId !== 'iMessage;-;' + actor) return false;
            prunePending();
            const code = text.slice(confirmationPrefix.length);
            const item = pending.get(code);
            if (!item || !resultExists(item.id) || count.get(board).n >= 128) return false;
            pending.delete(code);
            add.run(board,item.kid,item.point);
            return true;
        },
        authorized(req, origin, digest = emptyDigest) {
            const match = /^MCPDevice ([a-f0-9]{64})\.(\d{10})\.([a-f0-9]{32})\.([A-Za-z0-9_-]{86})$/.exec(req.headers.authorization ?? '');
            if (!match || req.headers.origin || Math.abs(now()-Number(match[2])*1000) > windowMs) return false;
            const [, kid, seconds, nonce, signature] = match;
            const row = get.get(board,kid);
            if (!row) return false;
            const bytes = ['mcp-receiver-v1', board, req.method, origin+req.url, seconds, nonce, digest].join('\n');
            const key = publicKey(row.point);
            if (!key || !verify('sha256', Buffer.from(bytes), {key,dsaEncoding:'ieee-p1363'}, Buffer.from(signature,'base64url'))) return false;
            expireNonces.run(now());
            if (nonceCount.get().n >= 8192) return false;
            return recordNonce.run(kid + nonce, Number(seconds)*1000 + windowMs + 1000).changes === 1;
        },
    };
}
