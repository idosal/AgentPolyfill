import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { authorizedSession, keychain, lockProfile, profileOf } from './session.mjs';
import { desktopSources, followDesktop } from './desktop.mjs';
import { publicPublisherFetch } from './public-publisher.mjs';

// The installation identity is independent of its current roster and of every OAuth issuer.
export function installation(file) {
    const key = createHash('sha256')
        .update('grok-installation:' + resolve(file))
        .digest('hex');
    return { key };
}
export function routesOf(config) {
    const entries = Object.entries(config.sources ?? {});
    if (entries.length > 64) throw Error('Choose at most 64 publishers.');
    if (config.ownerLogin && (entries.length !== 1 || config.ownerLogins))
        throw Error('Use per-publisher OAuth settings for a shared connector.');
    const auth = config.ownerLogins ?? (config.ownerLogin ? { [entries[0][0]]: config.ownerLogin } : {});
    if (Object.keys(auth).some((label) => !Object.hasOwn(config.sources, label)))
        throw Error('OAuth profile without its publisher.');
    return new Map(
        entries.map(([label, raw]) => {
            if (!/^[A-Za-z0-9_-]{1,64}$/.test(label)) throw Error('Invalid publisher label.');
            const url = new URL(raw);
            if (
                url.href !== raw ||
                url.protocol !== 'https:' ||
                url.username ||
                url.password ||
                raw.includes('#') ||
                (url.search && url.search !== '?login')
            )
                throw Error('Use a credential-free HTTPS publisher URL.');
            const profile = Object.hasOwn(auth, label)
                ? profileOf({ sources: { [label]: raw }, ownerLogin: auth[label] })
                : undefined;
            return [label, { resource: raw, profile }];
        })
    );
}
function configuration(file) {
    try {
        return JSON.parse(readFileSync(file, 'utf8'));
    } catch {
        throw Error('Cannot read publisher profile.');
    }
}
export function addRoute(file, config, label, resource, ownerLogin) {
    const routes = routesOf({
        ...config,
        sources: { ...config.sources, [label]: resource },
        ownerLogin: undefined,
        ownerLogins:
            config.ownerLogins ?? (config.ownerLogin ? { [Object.keys(config.sources)[0]]: config.ownerLogin } : {})
    });
    if (
        Object.hasOwn(config.sources, label) ||
        [...routes].some(([name, r]) => name !== label && r.resource === resource)
    )
        throw Error('A publisher with this name or address already exists.');
    const ownerLogins = {
        ...config.ownerLogins,
        ...(config.ownerLogin && { [Object.keys(config.sources)[0]]: config.ownerLogin }),
        ...(ownerLogin && { [label]: ownerLogin })
    };
    const next = { ...config, sources: { ...config.sources, [label]: resource }, ownerLogins };
    delete next.ownerLogin;
    routesOf(next);
    const tmp = file + '.' + randomUUID();
    try {
        writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
        renameSync(tmp, file);
    } finally {
        try {
            unlinkSync(tmp);
        } catch (e) {
            if (e.code !== 'ENOENT') throw e;
        }
    }
}
export function ownerRoutes(config, readGrant, transport = fetch, desktop = desktopSources()) {
    // Cache renewal per grant across concurrent reads; labels alone have no credential authority.
    const sessions = new Map();
    function routes() {
        const saved = routesOf(config());
        const configured = new Set([...saved.values()].map(route => route.resource));
        for (const [label, route] of desktop.entries()) {
            if (!saved.has(label) && !configured.has(route.resource)) saved.set(label, route);
        }
        return saved;
    }
    // Only observed anonymous public-network routes can delegate a file read to Grok.
    const publicForChat = route => route?.desktop === true && !route.profile && !new URL(route.resource).search;
    const identityOf = route => route.profile?.key ?? route.identity ?? route.resource;
    return {
        async discoveredLabels() {
            await desktop.waitForPending();
            return [...routes().keys()];
        },
        title(label) {
            return routes().get(label)?.title;
        },
        publicForChat(label) {
            return publicForChat(routes().get(label));
        },
        catalogOrigin(label) {
            return routes().get(label)?.catalogOrigin;
        },
        signal(label) {
            return routes().get(label)?.controller?.signal;
        },
        labels() {
            return [...routes().keys()];
        },
        identity(label) {
            const route = routes().get(label);
            if (!route) throw Error('Publisher removed or unavailable.');
            return identityOf(route);
        },
        resource(label) {
            const route = routes().get(label);
            if (!route) throw Error('Publisher removed or unavailable.');
            return route.resource;
        },
        async fetch(label, expected, identity, input, init = {}, publicOnly = false) {
            const route = routes().get(label);
            const target = input instanceof Request ? input.url : String(input);
            if (
                !route || (publicOnly && !publicForChat(route)) ||
                expected !== route.resource ||
                target !== expected ||
                identity !== identityOf(route)
            )
                throw Error('Publisher removed or changed.');
            if (route.desktop) {
                const signals = [route.controller.signal, init.signal, input instanceof Request && input.signal].filter(Boolean);
                return publicPublisherFetch(input, { ...init, signal: AbortSignal.any(signals) });
            }
            if (!route.profile) {
                const headers = new Headers(init.headers);
                headers.delete('authorization');
                return transport(input, { ...init, headers, redirect: 'error', credentials: 'omit' });
            }
            const { profile } = route;
            let session = sessions.get(profile.key);
            if (!session) {
                session = authorizedSession(profile, readGrant(profile), transport);
                sessions.set(profile.key, session);
                session.catch(() => {
                    if (sessions.get(profile.key) === session) sessions.delete(profile.key);
                });
            }
            return (await session).fetch(input, init);
        }
    };
}
export async function bridgeKey(file, cfg, stores = keychain) {
    const item = stores(installation(file));
    const old = await item.read();
    if (old && (old.version !== 1 || !/^[A-Za-z0-9_-]{43}$/.test(old.connectorKey)))
        throw Error('Invalid saved connector credential.');
    // Early test grants also carried a connector key. Each installation now owns a separate key.
    const legacyStore = cfg.ownerLogin ? stores(profileOf(cfg)) : undefined;
    const legacy = await legacyStore?.read();
    const key = old?.connectorKey ?? randomBytes(32).toString('base64url');
    if (!old) await item.write({ version: 1, connectorKey: key });
    if (legacy?.connectorKey) await clearLegacyKey(legacyStore);
    return key;
}
async function clearLegacyKey(store) {
    await store.serializeRefresh(async () => {
        const current = await store.read();
        if (current?.connectorKey) {
            const { connectorKey, ...publisherGrant } = current;
            await store.write(publisherGrant);
        }
    });
}
export async function forgetBridgeKey(file, config) {
    if (config.ownerLogin) await clearLegacyKey(keychain(profileOf(config)));
    await keychain(installation(file)).forget();
}
export async function openOwnerRegistry(file, observer) {
    const close = lockProfile(installation(file));
    try {
        const cfg = () => configuration(file);
        const desktop = desktopSources();
        const routes = ownerRoutes(cfg, keychain, fetch, desktop);
        const connectorKey = await bridgeKey(file, cfg());
        const cache = process.env.AGENTPOLYFILL_GROK_REMEMBER_URL === '1' ? resolve(file) + '.publisher-urls.json' : undefined;
        const stop = observer && followDesktop(observer, desktop, cache);
        return { ...routes, connectorKey, close() { stop?.(); close(); } };
    } catch (e) {
        close();
        throw e;
    }
}
