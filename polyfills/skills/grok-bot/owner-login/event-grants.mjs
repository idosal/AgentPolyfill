import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve, join } from 'node:path';
import { createRequire } from 'node:module';
import { authorizedSession, keychain, acquireProfile, profileOf } from './session.mjs';

export const grantHome = () => join(homedir(), 'Library', 'Application Support', 'AgentPolyfill', 'Events OAuth');
export const nativeBinding = () => join(grantHome(), 'keyring-2.1.2-' + process.arch + '.node');
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const destinationKey = (host, dir) => hash([host, resolve(dir)]);
export const validName = (name) =>
    typeof name === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(name) && !Object.hasOwn(Object.prototype, name);

function privatePath(path, directory) {
    const st = lstatSync(path);
    if ((directory ? !st.isDirectory() : !st.isFile()) || st.uid !== process.getuid() || st.mode & 0o077)
        throw Error('The Events login store must be private and owned by this user.');
}
export function prepareHome() {
    mkdirSync(grantHome(), { recursive: true, mode: 0o700 });
    privatePath(grantHome(), true);
}
export function registry() {
    const file = join(grantHome(), 'grants.json');
    try {
        privatePath(grantHome(), true);
        privatePath(file, false);
        const data = JSON.parse(readFileSync(file, 'utf8'));
        if (data.version !== 1 || !data.accounts || !data.destinations) throw Error('Unknown Events login store.');
        return data;
    } catch (error) {
        if (error.code === 'ENOENT') return { version: 1, accounts: {}, destinations: {} };
        throw error;
    }
}
export async function updateRegistry(fn) {
    prepareHome();
    const unlock = await acquireProfile({ key: 'events-registry-v1' });
    const tmp = join(grantHome(), '.' + randomUUID());
    try {
        const data = registry();
        await fn(data);
        writeFileSync(tmp, JSON.stringify(data) + '\n', { flag: 'wx', mode: 0o600 });
        renameSync(tmp, join(grantHome(), 'grants.json'));
    } finally {
        try {
            unlinkSync(tmp);
        } catch (e) {
            if (e.code !== 'ENOENT') throw e;
        }
        unlock();
    }
}
export function accountProfile(account) {
    if (!validName(account.name) || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(account.id))
        throw Error('Invalid Events account.');
    const profile = profileOf({
        sources: { [account.name]: account.url },
        ownerLogin: { issuer: account.issuer, scopes: account.scopes }
    });
    return { ...profile, events: true, clientId: account.clientId, key: hash(['events', account.id, profile.key]) };
}
export function approvedSources(host, directory, target, redactor) {
    const key = destinationKey(host, directory);
    const rows = registry().destinations[key] ?? {};
    const sources = new Map();
    for (const [name, binding] of Object.entries(rows)) {
        if (!validName(name)) throw Error('Invalid Events source name.');
        const { id, url } = binding;
        function check() {
            const current = registry();
            const allowed = current.destinations[key]?.[name];
            const account = current.accounts[name];
            if (
                !allowed?.enabled ||
                allowed.id !== id ||
                allowed.target !== target ||
                !account ||
                account.pending ||
                account.id !== id ||
                account.url !== url ||
                allowed.url !== url
            )
                throw Error('Events access for this publisher and destination is disabled.');
            return account;
        }
        let session;
        sources.set(name, {
            id,
            url,
            check,
            async fetch(input, init) {
                const account = check();
                if (!session) {
                    privatePath(nativeBinding(), false);
                    const Entry = createRequire(import.meta.url)(nativeBinding()).AsyncEntry;
                    const profile = accountProfile(account);
                    // Never reuse a replacement login, even if it has the same issuer, URL and scopes.
                    session = await authorizedSession(profile, keychain(profile, Entry), async (address, options) => {
                        check();
                        const bearer = new Headers(options?.headers).get('authorization');
                        if (bearer?.startsWith('Bearer ')) redactor?.add(bearer, bearer.slice(7));
                        return fetch(address, options);
                    });
                }
                return session.fetch(input, init);
            }
        });
    }
    return sources;
}
