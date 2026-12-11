import { registerClient, startAuthorization, exchangeAuthorization } from '@modelcontextprotocol/client';
import { discover } from './session.mjs';
import { browserLogin } from './browser-login.mjs';
export { callbackListener, openBrowser } from './browser-login.mjs';

export async function login(profile, store, options = {}) {
    if (await store.read()) throw Error('A saved grant exists. Use serve, or forget it before signing in again.');
    const metadata = await discover(profile, options.transport);
    return browserLogin(profile, store, metadata, {registerClient, startAuthorization, exchangeAuthorization},
        {clientName:'AgentPolyfill Publisher Skills', ...options});
}
