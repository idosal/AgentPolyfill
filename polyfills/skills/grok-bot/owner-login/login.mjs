import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { registerClient, startAuthorization, exchangeAuthorization } from '@modelcontextprotocol/client';
import { discover, guardedFetch, saveIssuedGrant } from './session.mjs';

function equalState(value, state) {
    const bytes = Buffer.from(value ?? '');
    return bytes.length === Buffer.byteLength(state) && timingSafeEqual(bytes, Buffer.from(state));
}

export async function callbackListener(state, issuer, timeout = 300000) {
    let resolve,
        reject,
        consumed = false;
    const result = new Promise((ok, fail) => {
        resolve = ok;
        reject = fail;
    });
    // Discovery/registration may fail before the caller waits for a callback.
    result.catch(() => {});
    const server = createServer((req, res) => {
        const receipt = (text) => {
            const nonce = randomBytes(18).toString('base64url');
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-store',
                'Referrer-Policy': 'no-referrer',
                'Content-Security-Policy': "default-src 'none'; base-uri 'none'; script-src 'nonce-" + nonce + "'"
            });
            // Keep the single-use code and transaction state out of the completed tab's address.
            res.end(
                '<title>AgentPolyfill publisher login</title><script nonce="' +
                    nonce +
                    '">history.replaceState(null,"","/complete")</script><p>' +
                    text +
                    '</p>'
            );
        };
        const finish = (status, text) => {
            res.writeHead(status, {
                'Content-Type': 'text/plain; charset=utf-8',
                'Cache-Control': 'no-store',
                'Referrer-Policy': 'no-referrer',
                'Content-Security-Policy': "default-src 'none'"
            });
            res.end(text);
        };
        if (
            req.method !== 'GET' ||
            req.headers.host !== host ||
            req.headers.origin ||
            typeof req.url !== 'string' ||
            !req.url.startsWith('/callback?')
        )
            return finish(400, 'Invalid callback.');
        const query = new URLSearchParams(req.url.slice('/callback?'.length));
        if (consumed || query.getAll('state').length !== 1 || !equalState(query.get('state'), state))
            return finish(400, 'Invalid callback.');
        const returnedIssuer = query.get('iss');
        if (query.getAll('iss').length > 1 || (returnedIssuer !== null && returnedIssuer !== issuer))
            return finish(400, 'Invalid issuer.');
        if (query.has('error')) {
            consumed = true;
            reject(Error('Publisher authorization was declined.'));
            return receipt('Authorization declined. You may close this tab.');
        }
        if (query.getAll('code').length !== 1 || !query.get('code') || query.get('code').length > 8192)
            return finish(400, 'Invalid callback.');
        consumed = true;
        resolve({ code: query.get('code'), iss: returnedIssuer ?? undefined });
        receipt('AgentPolyfill received your confirmation. You can close this tab and return to setup.');
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const host = '127.0.0.1:' + server.address().port;
    const timer = setTimeout(() => {
        consumed = true;
        reject(Error('Authorization timed out.'));
        server.close();
    }, timeout);
    return {
        url: 'http://' + host + '/callback',
        result,
        close() {
            clearTimeout(timer);
            server.closeAllConnections();
            server.close();
        }
    };
}

export function openBrowser(url) {
    return new Promise((ok, fail) => {
        const child = spawn('/usr/bin/open', [url.href], { stdio: 'ignore' });
        child.on('error', fail);
        child.on('exit', (code) => (code === 0 ? ok() : fail(Error('Could not open the sign-in browser.'))));
    });
}

export async function login(profile, store, { transport = fetch, open = openBrowser, clientName = 'AgentPolyfill Publisher Skills', beforeOpen, onUnstored } = {}) {
    if (await store.read()) throw Error('A saved grant exists. Use serve, or forget it before signing in again.');
    const metadata = await discover(profile, transport);
    const origin = new URL(profile.issuer).origin;
    const state = randomBytes(32).toString('base64url');
    const callback = await callbackListener(state, profile.issuer);
    try {
        const methods = metadata.token_endpoint_auth_methods_supported ?? ['client_secret_basic'];
        const method = (profile.clientId ? ['none'] : ['none', 'client_secret_basic', 'client_secret_post']).find((value) => methods.includes(value));
        if (!method) throw Error('No supported token endpoint authentication method.');
        const client = profile.clientId ? {client_id: profile.clientId, token_endpoint_auth_method: 'none'} : await registerClient(profile.issuer, {
            metadata,
            scope: profile.scope || undefined,
            clientMetadata: {
                client_name: clientName,
                application_type: 'native',
                redirect_uris: [callback.url],
                response_types: ['code'],
                grant_types: ['authorization_code', 'refresh_token'],
                token_endpoint_auth_method: method
            },
            fetchFn: guardedFetch(origin, 'POST', metadata.registration_endpoint, transport)
        });
        const options = {
            metadata,
            clientInformation: client,
            redirectUrl: new URL(callback.url),
            scope: profile.scope || undefined,
            state,
            resource: new URL(profile.resource)
        };
        const { authorizationUrl, codeVerifier } = await startAuthorization(profile.issuer, options);
        beforeOpen?.({ clientName, clientId: client.client_id, scope: options.scope, resource: profile.resource, issuer: profile.issuer });
        await open(authorizationUrl);
        const { code, iss } = await callback.result;
        const tokens = await exchangeAuthorization(profile.issuer, {
            metadata,
            clientInformation: client,
            authorizationCode: code,
            iss,
            codeVerifier,
            redirectUri: callback.url,
            resource: new URL(profile.resource),
            fetchFn: guardedFetch(origin, 'POST', metadata.token_endpoint, transport)
        });
        await saveIssuedGrant(profile, metadata, client, tokens, store, onUnstored);
    } finally {
        callback.close();
    }
}
