import { createHash } from 'node:crypto';
import { chmodSync, lstatSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { createParser } from 'eventsource-parser';
import { createRequire } from 'node:module';
const localRequire = createRequire(import.meta.url);
import {
    discoverAuthorizationServerMetadata,
    discoverOAuthProtectedResourceMetadata,
    extractWWWAuthenticateParams,
    refreshAuthorization
} from '@modelcontextprotocol/client';

const service = 'org.agentpolyfill.grok.publisher-oauth.v1';
const scopePattern = /^[\x21\x23-\x5b\x5d-\x7e]+$/;
export function profileOf(config) {
    const sources = Object.entries(config.sources ?? {});
    if (sources.length !== 1) throw Error('Choose exactly one publisher for this connector.');
    const [[label, raw]] = sources;
    const configAuth = config.ownerLogin;
    if (!configAuth || !/^[A-Za-z0-9_-]{1,64}$/.test(label)) throw Error('Supply ownerLogin and a publisher label.');
    const resource = new URL(raw);
    const issuer = new URL(configAuth.issuer ?? resource.origin);
    for (const url of [resource, issuer]) {
        if (url.protocol !== 'https:' || url.username || url.password || url.href.includes('#'))
            throw Error('Use credential-free HTTPS URLs.');
    }
    if (issuer.search || (resource.search && resource.search !== '?login'))
        throw Error('Unsupported publisher or issuer URL.');
    const scopes = configAuth.scopes;
    if (
        !Array.isArray(scopes) ||
        !scopes.length ||
        scopes.length > 32 ||
        scopes.some((s) => typeof s !== 'string' || s.length > 128 || !scopePattern.test(s))
    )
        throw Error('Choose explicit publisher scopes.');
    const scope = [...new Set(scopes)].sort().join(' ');
    const identity = [resource.href, String(configAuth.issuer ?? resource.origin), scope];
    return {
        label,
        resource: identity[0],
        issuer: identity[1],
        scope,
        key: createHash('sha256').update(JSON.stringify(identity)).digest('hex')
    };
}

// SQLite holds only a process lock. OS crash recovery releases it. Grant material lives in Keychain.
export function lockProfile(profile) {
    const dir = join(homedir(), 'Library', 'Application Support', 'AgentPolyfill', 'Publisher Login');
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const st = lstatSync(dir);
    if (!st.isDirectory() || st.uid !== process.getuid() || st.mode & 0o077)
        throw Error('Owner login needs a private local application directory.');
    const file = join(dir, profile.key + '.lock');
    const db = new DatabaseSync(file);
    try {
        chmodSync(file, 0o600);
        db.exec('BEGIN IMMEDIATE');
    } catch (error) {
        db.close();
        if (error.errcode !== 5) throw error;
        throw Object.assign(Error('This publisher already has an active login or reader.'), {code:'PROFILE_BUSY'});
    }
    return () => db.close();
}

export async function acquireProfile(profile) {
    const until = Date.now() + 20000;
    for (;;) {
        try { return lockProfile(profile); } catch (error) {
            if (error.code !== 'PROFILE_BUSY' || Date.now() >= until) throw error;
            await delay(60);
        }
    }
}

export function keychain(profile, Entry) {
    if (process.platform !== 'darwin') throw Error('Owner login requires macOS Keychain.');
    const item = new (Entry ?? localRequire('@napi-rs/keyring').AsyncEntry)(service, profile.key);
    return {
        async read() {
            const value = await item.getPassword();
            return value === null ? undefined : JSON.parse(value);
        },
        async write(record) {
            await item.setPassword(JSON.stringify(record));
        },
        async forget() {
            await item.deleteCredential();
        },
        async serializeRefresh(fn) {
            const close = await acquireProfile(profile);
            try {
                return await fn();
            } finally {
                close();
            }
        }
    };
}

function allowedURL(input, origin) {
    const url = new URL(input);
    if (url.protocol !== 'https:' || url.origin !== origin || url.username || url.password || url.href.includes('#'))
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

export function guardedFetch(origin, method, exact, transport = fetch) {
    transport = patient(transport);
    return async (input, init = {}) => {
        const url = allowedURL(input instanceof Request ? input.url : input, origin);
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
            await result.body?.cancel();
            throw Error('Publisher OAuth endpoint returned HTTP ' + result.status + '.');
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

async function discoveryResult(response) {
    const reader = response.body?.getReader();
    if (!reader) return;
    const decoder = new TextDecoder();
    let bytes = 0, raw = '', result;
    const parse = text => {
        try {
            const frame = JSON.parse(text);
            if (frame.jsonrpc === '2.0' && frame.id === 1) result = frame.result;
        } catch { /* Comments, progress and unrelated frames are not a discovery result. */ }
    };
    const stream = response.headers.get('content-type')?.split(';')[0].trim() === 'text/event-stream';
    const parser = stream && createParser({onEvent: event => parse(event.data)});
    try {
        while (!result) {
            const {done,value} = await reader.read();
            if (done) {
                if (!stream) parse(raw + decoder.decode());
                break;
            }
            bytes += value.length;
            if (bytes > 131072) throw Error('Discovery response exceeded its size limit.');
            const chunk = decoder.decode(value,{stream:true});
            if (parser) parser.feed(chunk); else raw += chunk;
        }
        return result;
    } finally { await reader.cancel(); }
}

export async function protectedMetadata(resource, transport = fetch, forEvents = false) {
    transport = patient(transport);
    const version = '2026-07-28';
    const metadata = {
        'io.modelcontextprotocol/protocolVersion':version,
        'io.modelcontextprotocol/clientInfo':{name:'agentpolyfill-events',version:'1'},
        'io.modelcontextprotocol/clientCapabilities':{extensions:{'io.modelcontextprotocol/events':{}}}
    };
    const methods = forEvents ? ['server/discover', 'events/list'] : ['initialize'];
    let challenge;
    for (const method of methods) {
        const modern = method !== 'initialize';
        const probe = await transport(resource,{
            method:'POST',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(15000),
            headers:{'content-type':'application/json',accept:'application/json, text/event-stream',
                ...(modern && {'MCP-Protocol-Version':version,'Mcp-Method':method})},
            body:JSON.stringify({jsonrpc:'2.0',id:1,method,params:modern ? {_meta:metadata} :
                {protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'agentpolyfill-login',version:'0.1.0'}}})
        });
        if (probe.status === 401) {
            challenge = extractWWWAuthenticateParams(probe);
            await probe.body?.cancel();
            break;
        }
        // Busy for now: too many requests, or a gateway or service that is down. Any other error is the server's answer.
        if ([429, 502, 503, 504].includes(probe.status)) {
            await probe.body?.cancel();
            throw Error(new URL(resource).host + ' is busy (HTTP ' + probe.status + '). Try again in a minute.');
        }
        if (method === 'server/discover' && probe.ok) {
            // Only send Events methods to publishers that declare the extension.
            const capabilities = (await discoveryResult(probe))?.capabilities?.extensions;
            if (capabilities && Object.hasOwn(capabilities,'io.modelcontextprotocol/events')) continue;
        } else {
            await probe.body?.cancel();
            // A public catalog may protect only its subscriptions. Discover standard resource metadata
            // without opening a watch. Setup still requires an explicit scope in this case.
            if (method === 'events/list' && probe.ok) challenge = {};
        }
        break;
    }
    if (!challenge) throw Error('This login profile requires an OAuth-protected MCP endpoint.');
    const advertised = await discoverOAuthProtectedResourceMetadata(resource,{resourceMetadataUrl:challenge.resourceMetadataUrl},
        guardedFetch(new URL(resource).origin,'GET',undefined,transport));
    if (advertised.resource !== resource) throw Error('Publisher metadata names a different resource.');
    return {advertised,challenge};
}
export async function discover(profile, transport = fetch) {
    const issuerOrigin = new URL(profile.issuer).origin;
    const {advertised} = await protectedMetadata(profile.resource,transport,profile.events === true);
    if (advertised.resource !== profile.resource || !advertised.authorization_servers?.includes(profile.issuer))
        throw Error('Publisher did not confirm the configured resource and issuer.');
    if (advertised.scopes_supported && profile.scope.split(' ').filter(Boolean).some((s) => !advertised.scopes_supported.includes(s)))
        throw Error('Publisher did not advertise the selected scopes.');
    const meta = await discoverAuthorizationServerMetadata(profile.issuer, {
        fetchFn: guardedFetch(issuerOrigin, 'GET', undefined, transport)
    });
    if (!meta || meta.issuer !== profile.issuer || !meta.code_challenge_methods_supported?.includes('S256'))
        throw Error('Issuer must confirm its identity and advertise S256.');
    for (const url of [...(profile.clientId ? [] : [meta.registration_endpoint]), meta.authorization_endpoint, meta.token_endpoint])
        allowedURL(url, issuerOrigin);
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
        tokenEndpoint: meta.token_endpoint,
        authMethods: meta.token_endpoint_auth_methods_supported,
        ...(profile.events ? { revocation: revocationPolicy(meta) } : {}),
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

export async function authorizedSession(profile, store, transport = fetch) {
    let record = await store.read();
    if (
        !record ||
        record.version !== 1 ||
        record.resource !== profile.resource ||
        record.issuer !== profile.issuer ||
        record.scope !== profile.scope
    )
        throw Error('Sign in to this publisher first.');
    const origin = new URL(profile.issuer).origin;
    const endpoint = allowedURL(record.tokenEndpoint, origin).href;
    let refreshing;
    async function renew(stale) {
        if (record.tokens !== stale) return;
        if (!stale.refresh) throw Error('The publisher requires a new sign-in.');
        const guarded = store.serializeRefresh?.bind(store) ?? ((fn) => fn());
        if (!refreshing)
            refreshing = guarded(async () => {
                const saved = await store.read();
                if (!saved) throw Error('The publisher requires a new sign-in.');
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
                    fetchFn: guardedFetch(origin, 'POST', endpoint, transport)
                });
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
            const saved = await store.read();
            if (!saved) throw Error('The publisher requires a new sign-in.');
            if (saved.tokens.access !== record.tokens.access || saved.tokens.refresh !== record.tokens.refresh)
                record = saved;
            if (record.tokens.expiresAt !== null && record.tokens.expiresAt <= Date.now() + 10000)
                await renew(record.tokens);
            const current = record.tokens;
            function send(token) {
                const headers = new Headers(init.headers);
                headers.set('Authorization', 'Bearer ' + token);
                return transport(input, { ...init, headers, credentials: 'omit', redirect: 'error' });
            }
            const result = await send(current.access);
            if (result.status !== 401 || !current.refresh) return result;
            await result.body?.cancel();
            await renew(current);
            return send(record.tokens.access);
        }
    };
}
