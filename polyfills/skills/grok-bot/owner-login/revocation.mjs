import { discoverAuthorizationServerMetadata } from '@modelcontextprotocol/client';
import { guardedFetch, revocationPolicy } from './session.mjs';

const manual = 'Remove AgentPolyfill Events in the publisher’s connected apps if you also want to end its authorization.';


function formComponent(value) {
    return new URLSearchParams({ v: value }).toString().slice(2);
}

export async function revokePublisherGrant(profile, record, transport = fetch) {
    if (!record) return 'No saved publisher tokens to revoke.';
    if (record.version !== 1 || record.issuer !== profile.issuer || record.resource !== profile.resource || record.scope !== profile.scope)
        return 'Provider revocation could not be verified. ' + manual;
    const origin = new URL(profile.issuer).origin;
    try {
        let policy = record.revocation;
        if (policy === undefined) {
            const meta = await discoverAuthorizationServerMetadata(profile.issuer, {
                fetchFn: guardedFetch(origin, 'GET', undefined, transport)
            });
            if (meta?.issuer !== profile.issuer) throw Error('Issuer mismatch');
            policy = revocationPolicy(meta);
        }
        if (!policy.endpoint) return 'The issuer supplied no revocation endpoint. ' + manual;
        const url = new URL(policy.endpoint);
        if (url.protocol !== 'https:' || url.origin !== origin || url.username || url.password || url.href.includes('#'))
            throw Error('Untrusted revocation endpoint');
        const client = record.client;
        const method = client.token_endpoint_auth_method ?? (client.client_secret ? 'client_secret_basic' : 'none');
        if (!policy.methods.includes(method) || !['none','client_secret_post','client_secret_basic'].includes(method) ||
            !client.client_id || (method !== 'none' && !client.client_secret))
            return 'The issuer requires another revocation authentication method. ' + manual;
        const outcomes = [];
        for (const [kind, token] of [['refresh', record.tokens.refresh], ['access', record.tokens.access]]) {
            if (!token) continue;
            let acknowledged = false;
            try {
                const headers = new Headers({'content-type':'application/x-www-form-urlencoded'});
                const body = new URLSearchParams({token, token_type_hint: kind + '_token'});
                if (method === 'client_secret_basic') {
                    const credentials = formComponent(client.client_id) + ':' + formComponent(client.client_secret);
                    headers.set('authorization','Basic ' + Buffer.from(credentials).toString('base64'));
                } else {
                    body.set('client_id', client.client_id);
                    if (method === 'client_secret_post') body.set('client_secret', client.client_secret);
                }
                const response = await transport(url, {method:'POST',headers,body,redirect:'error',credentials:'omit',
                    cache:'no-store',signal:AbortSignal.timeout(5000)});
                acknowledged = response.status === 200;
                await response.body?.cancel();
            } catch { /* Still attempt the other token and report each outcome. */ }
            outcomes.push({kind, acknowledged});
        }
        if (!outcomes.length) return 'No saved publisher tokens to revoke.';
        return outcomes.map(({kind,acknowledged}) => acknowledged
            ? 'Publisher acknowledged the ' + kind + ' token revocation request.'
            : 'Publisher ' + kind + ' token revocation is unconfirmed.').join(' ') +
            (outcomes.every(row => row.acknowledged) ? '' : ' ' + manual);
    } catch {
        return 'Provider revocation is unconfirmed. ' + manual;
    }
}
