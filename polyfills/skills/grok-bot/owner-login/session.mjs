import { createHash } from 'node:crypto';
import { acquireProfile } from './profile-lock.mjs';
export { acquireProfile, lockProfile } from './profile-lock.mjs';
import { patient, guardedFetch, issuerMetadata, authorizedSession as session } from './oauth-session.mjs';
export { allowedURL, patient, guardedFetch, acceptedTokens, revocationPolicy, newRecord, saveIssuedGrant } from './oauth-session.mjs';
export const authorizedSession = (profile, store, transport = fetch) => session(profile, store, transport, refreshAuthorization);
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
    const {advertised} = await protectedMetadata(profile.resource,transport,profile.events === true);
    return issuerMetadata(profile, advertised, transport, discoverAuthorizationServerMetadata);
}
