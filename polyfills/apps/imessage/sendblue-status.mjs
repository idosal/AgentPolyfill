import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const stages = {REGISTERED:'submitted', PENDING:'submitted', QUEUED:'submitted', ACCEPTED:'submitted',
    SENT:'sent', DELIVERED:'delivered', READ:'delivered', DECLINED:'declined', ERROR:'failed', UNKNOWN:'unconfirmed'};
const terminal = state => ['delivered','declined','failed'].includes(state);
const validHandle = handle => typeof handle === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(handle);

export function providerReceipt(body) {
    if (!validHandle(body?.message_handle) || typeof body.status !== 'string') return;
    const key = body.status.toUpperCase();
    if (Object.hasOwn(stages,key)) return {handle:body.message_handle,status:stages[key]};
}

export function deliveryTracking({config, origin, chatId, secret, read, save, lookup, reference, legacyReference, env=process.env}) {
    const variable = config.statusCallbackSecretEnv;
    const signingSecret = variable && env[variable];
    if (variable !== undefined && (typeof variable !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(variable) ||
        !signingSecret || !origin?.startsWith('https://')))
        throw Error('Sendblue status callbacks require an HTTPS host origin and a configured signing secret.');
    const tag = id => createHmac('sha256',secret).update('sendblue-receipt/' + id).digest('base64url');
    const digest = value => createHash('sha256').update(value).digest();
    const pending = new Map();
    function merge(id,receipt) {
        const old = read(id);
        if (!old || !receipt || (old.handle && old.handle !== receipt.handle)) return false;
        if (old.status === receipt.status && old.handle === receipt.handle) return true;
        if (terminal(old.status) || (old.status === 'sent' && receipt.status === 'submitted') ||
            (old.status !== 'unconfirmed' && receipt.status === 'unconfirmed')) {
            if (!old.handle) save(id,{...old,handle:receipt.handle});
            return true;
        }
        save(id,receipt);
        return true;
    }
    return {
        start(id) { save(id,{status:'unconfirmed'}); },
        address: id => signingSecret ? origin + '/sendblue-status/' + id + '/' + tag(id) : undefined,
        authorize(id,token,header) {
            return !!signingSecret && typeof header === 'string' &&
                timingSafeEqual(digest(header),digest(signingSecret)) && timingSafeEqual(digest(token),digest(tag(id)));
        },
        callback(id,body) {
            return body?.is_outbound === true && body.from_number === config.fromNumber &&
                body.number === chatId.split(';').at(-1) &&
                (body.app_card?.url === undefined || body.app_card.url === reference(id) || body.app_card.url === legacyReference?.(id)) && merge(id,providerReceipt(body));
        },
        acknowledge(id,receipt) {
            if (receipt) return merge(id,receipt);
            if (read(id)?.status === 'unconfirmed') save(id,{status:'submitted'});
        },
        async status(id) {
            const old = read(id);
            if (!old) return 'unconfirmed';
            if (old.handle && !terminal(old.status)) {
                if (!pending.has(id)) {
                    const query = Promise.resolve().then(() => lookup(old.handle)).then(row => {
                        if (row?.handle === old.handle) merge(id,row);
                    }).catch(() => {}).finally(() => pending.delete(id));
                    pending.set(id,query);
                }
                await pending.get(id);
            }
            return read(id)?.status ?? 'unconfirmed';
        },
    };
}
