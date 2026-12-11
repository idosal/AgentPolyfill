// Personal OAuth for an independently connected MCP client. Only a real 401 from
// the configured URL can introduce protected-resource metadata to this flow.
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { allowedURL, authorizedSession, guardedFetch, issuerMetadata } from './oauth-session.mjs';
import { browserLogin } from './browser-login.mjs';
import { macStore } from './mac-store.mjs';
import { privateResponse } from './private-response.mjs';
import { revokeGrant } from './revoke.mjs';

const unavailable = 'macOS Keychain is unavailable or refused access. Sign-in requires a writable Keychain.';
const offer = 'You can sign in separately for this server with publisher_login and action sign_in.';
const fail = text => ({ text, isError: true });
export function eligibleResource(raw) {
    try {
        const url = allowedURL(raw, new URL(raw).origin, true);
        // A credential in a query value would be disclosed in the consent form
        // and in OAuth's resource parameter. Grok's value-free ?login is public.
        return !url.href.includes('?') || url.search === '?login';
    } catch { return false; }
}
export function publisherLogin({home, plugin, resource, label, sdk, storeFor = macStore, open, transport = fetch, protect = () => {}}) {
    if (!eligibleResource(resource)) throw Error('Use a credential-free HTTPS or loopback resource URL.');
    resource = new URL(resource).href;
    const { discoverOAuthProtectedResourceMetadata, extractWWWAuthenticateParams, discoverAuthorizationServerMetadata, refreshAuthorization } = sdk;
    const revoke = (profile, record) => revokeGrant(profile, record, transport, discoverAuthorizationServerMetadata);
    const binding = createHash('sha256').update(JSON.stringify(['codex', resolve(home), plugin, resource])).digest('hex');
    const loopback = new URL(resource).protocol === 'http:';
    const base = { binding, key:binding, resource, loopback };
    let challenge, notice, active = false;
    function store() {
        let inner;
        try { inner = storeFor(binding); } catch { throw Object.assign(Error(unavailable), {keychain:true}); }
        const wrap = fn => async (...args) => {
            try { return await fn.apply(inner, args); }
            catch { throw Object.assign(Error(unavailable), { keychain:true }); }
        };
        const read = wrap(inner.read);
        const protectRecord = record => {
            for (const value of [record?.tokens?.access, record?.tokens?.refresh, record?.client?.client_secret])
                if (typeof value === 'string' && value) protect(value);
            return record;
        };
        return { ...inner, read:async () => protectRecord(await read()),
            write:record => wrap(inner.write)(protectRecord(record)), forget:wrap(inner.forget),
            checkWritable:wrap(inner.checkWritable) };
    }
    function profileOf(record) {
        if (record?.binding !== binding || record.resource !== resource || typeof record.scope !== 'string')
            throw Error('Invalid saved publisher grant.');
        allowedURL(record.issuer, new URL(record.issuer).origin, loopback);
        return {...base, issuer:record.issuer, scope:record.scope};
    }
    function remember(response) {
        if (response.status !== 401) return false;
        const parsed = extractWWWAuthenticateParams(response);
        if (!parsed.resourceMetadataUrl || !/^Bearer\s/i.test(response.headers.get('WWW-Authenticate') ?? '')) return false;
        try { allowedURL(parsed.resourceMetadataUrl, new URL(resource).origin, loopback); }
        catch { return false; }
        challenge = parsed;
        if (!notice?.includes('refused the saved grant')) notice = offer;
        return true;
    }
    async function authenticated(input, init, vault, record) {
        let current = record;
        const savedStore = {...vault,
            async read() { current = await vault.read(); return current; },
            async write(value) { await vault.write(value); current = value; }
        };
        const session = await authorizedSession(profileOf(record), savedStore, async (url, options) => {
            const response = await transport(url, options);
            if ((url instanceof Request ? url.url : String(url)) !== resource) return response;
            return privateResponse(response,[current.tokens.access, current.tokens.refresh, current.client.client_secret]);
        }, refreshAuthorization);
        try {
            const result = await session.fetch(input, init);
            active = true;
            notice = undefined;
            return result;
        } catch (err) {
            if (!err.refused || !err.stale) throw err;
            await vault.serializeRefresh(async () => {
                const latest = await vault.read();
                if (latest?.tokens.access === err.stale.access && latest.tokens.refresh === err.stale.refresh) await vault.forget();
            });
            active = false;
            notice = 'The server refused the saved grant. ' + offer;
            return new Response(null,{status:401});
        }
    }
    async function request(input, init = {}) {
        if ((input instanceof Request ? input.url : String(input)) !== resource) throw Error('Unexpected publisher destination.');
        const plain = () => transport(input instanceof Request ? input.clone() : input, {...init, redirect:'error', credentials:'omit'});
        let initial;
        if (!challenge) {
            initial = await plain();
            if (!remember(initial)) return initial;
            await initial.body?.cancel();
        }
        try {
            const vault = store();
            const record = await vault.read();
            if (record) return await authenticated(input, init, vault, record);
            active = false;
        } catch (err) {
            active = false;
            notice = err.keychain || err.message === unavailable ? unavailable : 'The saved sign-in could not be used. Try again or use publisher_login to sign out.';
            return new Response(null,{status:401});
        }
        if (initial) return new Response(null,{status:401});
        const response = await plain();
        if (!remember(response)) return response;
        await response.body?.cancel();
        return new Response(null,{status:401});
    }
    async function manage(action, approve) {
        if (!['sign_in','sign_out'].includes(action)) return fail('Choose sign_in or sign_out.');
        if (!approve) return fail('Start sign-in or sign-out from an interactive Codex turn with approval enabled.');
        if (action === 'sign_in' && !challenge) return fail('This server has not requested a separate sign-in.');
        let vault, saved;
        try { vault = store(); saved = await vault.read(); }
        catch { notice = unavailable; return fail(unavailable); }
        try {
            if (action === 'sign_out') {
                if (!saved) return {text:'No saved sign-in for this server.', unchanged:true};
                const profile = profileOf(saved);
                if (!await approve('Sign out of ' + label + ' at ' + resource + ' and revoke its grant at ' + new URL(profile.issuer).origin + '?'))
                    return fail('Sign-out was declined.');
                return await vault.serializeRefresh(async () => {
                    const current = await vault.read();
                    if (!current) return {text:'No saved sign-in for this server.', unchanged:true};
                    if (current.issuer !== saved.issuer || current.client.client_id !== saved.client.client_id) return fail('The saved sign-in changed. Ask again.');
                    await vault.forget();
                    active = false;
                    notice = offer;
                    return {text:'Signed out. ' + await revoke(profile, current)};
                });
            }
            if (saved) return {text:'A sign-in is already saved for this server.'};
            const advertised = await discoverOAuthProtectedResourceMetadata(resource, {resourceMetadataUrl:challenge.resourceMetadataUrl},
                guardedFetch(new URL(resource).origin,'GET',challenge.resourceMetadataUrl.href,transport,loopback));
            if (advertised.resource !== resource) return fail('The resource metadata names a different server URL.');
            const issuer = advertised.authorization_servers?.[0];
            const origin = new URL(issuer).origin;
            const issuerUrl = allowedURL(issuer, origin, loopback);
            if (issuerUrl.search) return fail('The authorization server supplied an invalid issuer.');
            const scope = challenge.scope ?? '';
            if (scope.length > 4096 || !/^[\x21\x23-\x5b\x5d-\x7e]+(?: [\x21\x23-\x5b\x5d-\x7e]+)*$/.test(scope) && scope) return fail('The requested scope is invalid.');
            const profile = {...base, issuer, scope};
            if (!await approve('Open your browser to sign in to ' + label + ' at ' + resource + '? The authorization server is ' + origin + '. Your grant will be saved in macOS Keychain.'))
                return fail('Sign-in was declined.');
            return await vault.serializeRefresh(async () => {
                if (await vault.read()) return {text:'A sign-in is already saved for this server.'};
                await vault.checkWritable();
                const metadata = await issuerMetadata(profile, advertised, transport, discoverAuthorizationServerMetadata);
                await browserLogin(profile, vault, metadata, sdk, {open, transport, clientName:'AgentPolyfill for Codex',
                    onUnstored: record => revoke(profile, record)});
                notice = undefined;
                return {text:'Signed in to ' + label + '.'};
            });
        } catch (err) {
            return fail(err.keychain ? unavailable : 'The publisher sign-in could not be completed. Check the connection and try again.');
        }
    }
    return {fetch:request, manage, get notice() { return notice; }, get active() { return active; }};
}
