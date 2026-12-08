import { publisherLogin as create } from '../publisher.mjs?original';
export { eligibleResource } from '../publisher.mjs?original';
const items = new Map();
export function publisherLogin(options) {
    return create({...options, open: async url => {
        if (url.origin !== process.env.FIXTURE_ISSUER) throw Error('Unexpected fixture issuer');
        const response = await fetch(url);
        if (!response.ok) throw Error('Fixture consent failed');
    }, storeFor: key => {
        if (process.env.FIXTURE_NO_KEYCHAIN) throw Error('Unavailable');
        return { read:async () => items.get(key), write:async item => items.set(key,item),
            forget:async () => items.delete(key), serializeRefresh:fn => fn(), checkWritable:async () => {} };
    }});
}
