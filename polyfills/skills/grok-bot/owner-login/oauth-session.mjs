import { setTimeout as delay } from 'node:timers/promises';

export function allowedURL(input, origin, loopback = false) {
    const url = new URL(input);
    const local = loopback && url.protocol === 'http:' && ['127.0.0.1', '[::1]'].includes(url.hostname);
    if ((!local && url.protocol !== 'https:') || url.origin !== origin || url.username || url.password || url.href.includes('#'))
        throw Error('OAuth endpoint is outside the configured origin.');
    return url;
}

/**
 * Some publishers refuse a request now and then although the next one works (HTTP 429). A refused
 * request was not acted on, so ask again, for a few seconds at most.
 */
export function patient(transport = fetch, pause = 500) {
    if (transport.patient) return transport;
    const ask = async (input, init) => {
        for (let tries = 0; ; tries++) {
            const result = await transport(input instanceof Request ? input.clone() : input, init);
            const asked = Number(result.headers.get('retry-after')) * 1000 || 0;
            if (result.status !== 429 || tries === 3 || asked > 10000) return result;
            await result.body?.cancel();
            await delay(Math.max(asked, pause * 2 ** tries), undefined, { signal: init?.signal ?? undefined });
        }
    };
    return Object.assign(ask, { patient: true });
}

export function guardedFetch(origin, method, exact, transport = fetch, loopback = false) {
    transport = patient(transport);
    return async (input, init = {}) => {
        const url = allowedURL(input instanceof Request ? input.url : input, origin, loopback);
        if ((init.method ?? 'GET').toUpperCase() !== method || (exact && url.href !== exact))
            throw Error('Unexpected OAuth destination or method.');
        const result = await transport(url, {
            ...init,
            redirect: 'error',
            credentials: 'omit',
            cache: 'no-store',
            signal: AbortSignal.timeout(15000)
        });
        if (!result.ok && result.status !== 404) {
            // Distinguish a refused refresh from an outage without propagating provider text.
            let refused = result.status === 401;
            if (result.status === 400) {
                const reader = result.body?.getReader();
                const parts = [];
                let size = 0;
                try {
                    while (reader && size <= 8192) {
                        const { done, value } = await reader.read();
                        if (done) break;
                        size += value.length;
                        if (size <= 8192) parts.push(value);
                    }
                    if (size <= 8192) refused = ['invalid_grant','invalid_client'].includes(JSON.parse(Buffer.concat(parts)).error);
                } catch { /* Non-OAuth error. */ } finally { await reader?.cancel(); }
            } else await result.body?.cancel();
            throw Object.assign(Error('Publisher OAuth endpoint returned HTTP ' + result.status + '.'), { refused });
        }
        const reader = result.body?.getReader();
        const parts = [];
        let size = 0;
        if (reader)
            try {
                while (true) {
                    const { value, done } = await reader.read();
                    if (done) break;
                    size += value.length;
                    if (size > 131072) throw Error('OAuth response exceeded its size limit.');
                    parts.push(value);
                }
            } finally {
                await reader.cancel();
            }
        return new Response(Buffer.concat(parts), {
            status: result.status,
            headers: { 'content-type': 'application/json' }
        });
    };
}

export async function issuerMetadata(profile, advertised, transport, discoverAuthorizationServerMetadata) {
    const issuerOrigin = new URL(profile.issuer).origin;
    if (advertised.resource !== profile.resource || !advertised.authorization_servers?.includes(profile.issuer))
        throw Error('Publisher did not confirm the configured resource and issuer.');
    if (advertised.scopes_supported && profile.scope.split(' ').filter(Boolean).some((s) => !advertised.scopes_supported.includes(s)))
        throw Error('Publisher did not advertise the selected scopes.');
    const meta = await discoverAuthorizationServerMetadata(profile.issuer, {
        fetchFn: guardedFetch(issuerOrigin, 'GET', undefined, transport, profile.loopback)
    });
    if (!meta || meta.issuer !== profile.issuer || !meta.code_challenge_methods_supported?.includes('S256'))
        throw Error('Issuer must confirm its identity and advertise S256.');
    for (const url of [...(profile.clientId ? [] : [meta.registration_endpoint]), meta.authorization_endpoint, meta.token_endpoint])
        allowedURL(url, issuerOrigin, profile.loopback);
    return meta;
}

export function acceptedTokens(profile, tokens) {
    if (
        typeof tokens.access_token !== 'string' ||
        !tokens.access_token ||
        tokens.token_type?.toLowerCase() !== 'bearer'
    )
        throw Error('This connector requires a bearer token.');
    // No scope asked for, because the publisher names none: what it grants is its default.
    if (profile.scope && tokens.scope && tokens.scope.split(' ').some((s) => !profile.scope.split(' ').includes(s)))
        throw Error('Publisher granted scopes beyond the selected set.');
    const expires = tokens.expires_in;
    if (expires !== undefined && (!Number.isFinite(expires) || expires <= 0)) throw Error('Invalid token lifetime.');
    // Keep only the fields required to read or renew. OIDC identity data is unnecessary.
    return {
        access: tokens.access_token,
        refresh: tokens.refresh_token,
        expiresAt: expires === undefined ? null : Date.now() + expires * 1000
    };
}

export function revocationPolicy(meta) {
    return {
        endpoint: meta.revocation_endpoint ?? null,
        methods: meta.revocation_endpoint_auth_methods_supported ?? ['client_secret_basic']
    };
}

function grantBinding(profile, meta, client) {
    return {
        version: 1,
        resource: profile.resource,
        issuer: profile.issuer,
        scope: profile.scope,
        ...(profile.binding && { binding: profile.binding }),
        tokenEndpoint: meta.token_endpoint,
        authMethods: meta.token_endpoint_auth_methods_supported,
        ...(profile.events || profile.binding ? { revocation: revocationPolicy(meta) } : {}),
        client: {
            client_id: client.client_id,
            client_secret: client.client_secret,
            token_endpoint_auth_method: client.token_endpoint_auth_method
        }
    };
}

export function newRecord(profile, meta, client, tokens) {
    return { ...grantBinding(profile, meta, client), tokens: acceptedTokens(profile, tokens) };
}

// The issuer already released these tokens. A rejected response and a cancelled
// Keychain write both need the same issuer-bound revocation attempt.
export async function saveIssuedGrant(profile, metadata, client, tokens, store, onUnstored) {
    try {
        await store.write(newRecord(profile, metadata, client, tokens));
    } catch (error) {
        if (onUnstored) {
            await onUnstored({
                ...grantBinding(profile, metadata, client),
                tokens: {
                    access: typeof tokens.access_token === 'string' ? tokens.access_token : undefined,
                    refresh: typeof tokens.refresh_token === 'string' ? tokens.refresh_token : undefined
                }
            });
        }
        throw error;
    }
}

export async function authorizedSession(profile, store, transport, refreshAuthorization) {
    let record = await store.read();
    if (
        !record ||
        record.version !== 1 ||
        record.resource !== profile.resource ||
        record.issuer !== profile.issuer ||
        record.scope !== profile.scope || record.binding !== profile.binding
    )
        throw Error('Sign in to this publisher first.');
    const origin = new URL(profile.issuer).origin;
    const endpoint = allowedURL(record.tokenEndpoint, origin, profile.loopback).href;
    async function currentGrant() {
        const saved = await store.read();
        if (!saved || saved.version !== record.version || saved.resource !== profile.resource ||
            saved.binding !== profile.binding || saved.scope !== profile.scope || saved.issuer !== profile.issuer ||
            saved.tokenEndpoint !== record.tokenEndpoint || saved.client.client_id !== record.client.client_id)
            throw Error('The publisher requires a new sign-in.');
        return saved;
    }
    let refreshing;
    async function renew(stale) {
        if (record.tokens !== stale) return;
        if (!stale.refresh) throw Object.assign(Error('The publisher requires a new sign-in.'), { refused: true, stale });
        const guarded = store.serializeRefresh?.bind(store) ?? ((fn) => fn());
        if (!refreshing)
            refreshing = guarded(async () => {
                const saved = await currentGrant();
                if (saved.tokens.access !== stale.access || saved.tokens.refresh !== stale.refresh) {
                    record = saved;
                    return;
                }
                const tokens = await refreshAuthorization(profile.issuer, {
                    metadata: {
                        issuer: profile.issuer,
                        token_endpoint: endpoint,
                        token_endpoint_auth_methods_supported: record.authMethods
                    },
                    clientInformation: record.client,
                    refreshToken: stale.refresh,
                    resource: new URL(profile.resource),
                    scope: profile.scope || undefined,
                    fetchFn: guardedFetch(origin, 'POST', endpoint, transport, profile.loopback)
                }).catch(error => { if (error.refused) error.stale = stale; throw error; });
                const renewed = acceptedTokens(profile, tokens);
                renewed.refresh ??= stale.refresh;
                const updated = { ...record, tokens: renewed };
                await store.write(updated);
                record = updated;
            }).finally(() => {
                refreshing = undefined;
            });
        return refreshing;
    }
    return {
        resource: profile.resource,
        async fetch(input, init = {}) {
            const uri = input instanceof Request ? input.url : String(input);
            if (uri !== profile.resource) throw Error('Refusing to send publisher credentials to another resource.');
            const saved = await currentGrant();
            if (saved.tokens.access !== record.tokens.access || saved.tokens.refresh !== record.tokens.refresh)
                record = saved;
            if (record.tokens.expiresAt !== null && record.tokens.expiresAt <= Date.now() + 10000)
                await renew(record.tokens);
            const current = record.tokens;
            function send(token) {
                const headers = new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined));
                headers.set('Authorization', 'Bearer ' + token);
                return transport(input instanceof Request ? input.clone() : input, { ...init, headers, credentials: 'omit', redirect: 'error' });
            }
            const result = await send(current.access);
            if (result.status !== 401) return result;
            if (!current.refresh && !profile.binding) return result;
            await result.body?.cancel();
            await renew(current);
            const renewed = record.tokens;
            const retry = await send(renewed.access);
            if (retry.status === 401 && profile.binding) {
                await retry.body?.cancel();
                throw Object.assign(Error('The publisher refused its grant.'), { refused: true, stale: renewed });
            }
            return retry;
        }
    };
}
