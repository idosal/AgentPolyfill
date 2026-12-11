import { createHash, randomBytes } from 'node:crypto';

const addresses = new Set(['127.0.0.1', '[::1]', 'localhost']);
const alias = /^[a-z][a-z0-9-]{0,31}$/;
const adapters = new Set(['grok', 'muse', 'dot']);
const own = (value, key) => Object.hasOwn(value, key);

function url(value, {local = false, origin = false} = {}) {
    const parsed = new URL(value);
    if ((parsed.protocol !== 'https:' && !(local && parsed.protocol === 'http:' && addresses.has(parsed.hostname))) ||
        parsed.username || parsed.password || parsed.hash || (origin && (parsed.pathname !== '/' || parsed.search))) {
        throw Error('Expected HTTPS, or a loopback HTTP URL for local development.');
    }
    return parsed;
}

export function mobileConfig(settings, env = process.env) {
    const token = env.AGENTPOLYFILL_TOKEN;
    if (!/^[!-~]{32,512}$/.test(token ?? '')) throw Error('Set AGENTPOLYFILL_TOKEN to a private random token.');
    const host = url(settings.host, {local:true, origin:true});
    const proxy = url(settings.proxy, {local:true, origin:true});
    const view = url(settings.view?.replace('{id}', 'view-id'), {local:true, origin:true});
    if (new Set([host.host, proxy.host, view.host]).size !== 3) throw Error('Host, proxy and view need separate origins.');
    const template = /^https:\/\/\{id\}\.[a-z0-9.-]+(?::[0-9]+)?\/?$/.test(settings.view);
    if (!template && ![host, proxy, view].every(origin => addresses.has(origin.hostname))) {
        throw Error('Use https://{id}.views.example.com for a dedicated origin per capture.');
    }
    const viewOrigin = id => template ? view.origin.replace('view-id.', id + '.') : view.origin;
    const expectedViewHost = name => template
        ? name.endsWith(view.host.slice('view-id'.length)) &&
          /^[a-f0-9]{32}$/.test(name.slice(0, -view.host.slice('view-id'.length).length))
        : name === view.host;
    if (expectedViewHost(host.host) || expectedViewHost(proxy.host)) throw Error('Reserve the view origin namespace for app HTML.');

    const adapter = settings.adapter ?? 'grok';
    if (!adapters.has(adapter)) throw Error('Unknown mobile adapter.');
    const followups = settings.followups ?? 'review';
    if (!['review', 'off'].includes(followups)) throw Error('followups must be review or off.');
    const servers = Object.entries(settings.servers ?? {}).map(([name, server]) => {
        if (!alias.test(name) || Boolean(server.url) === Boolean(server.command) ||
            !Array.isArray(server.tools) || !server.tools.length || server.tools.some(tool => typeof tool !== 'string') ||
            (server.autoReadOnlyTools !== undefined && (!Array.isArray(server.autoReadOnlyTools) ||
                server.autoReadOnlyTools.some(tool => !server.tools.includes(tool))))) throw Error('Invalid server or tool allowlist.');
        const {url: upstream, headers = {}, bearerEnv, command, args, cwd, env: childEnv, tools, autoReadOnlyTools, allowedHashes, blockedHashes} = server;
        if (upstream) url(upstream, {local:true});
        if (bearerEnv && (!upstream || !env[bearerEnv] || Object.keys(headers).some(key => key.toLowerCase() === 'authorization'))) {
            throw Error('The upstream bearer environment variable is missing or conflicts with headers.');
        }
        return [name, {url:upstream, headers:{...headers, ...(bearerEnv && {Authorization:'Bearer ' + env[bearerEnv]})},
            command, args, cwd, env:childEnv, tools, autoReadOnlyTools, allowedHashes, blockedHashes,
            stableAppsOnly:true, clientName:'agentpolyfill-mobile', maxHtmlBytes:8 * 1024 * 1024}];
    });
    if (!servers.length || servers.length > 16) throw Error('Configure 1–16 upstream MCP servers.');

    const retention = settings.retention;
    let key = randomBytes(32);
    if (retention) {
        if (!Number.isInteger(retention.hours) || retention.hours < 1 || retention.hours > 168 ||
            typeof retention.file !== 'string' || !retention.file || !/^[a-f0-9]{64}$/i.test(env[retention.keyEnv] ?? '')) {
            throw Error('Retention needs a database path, 1–168 hours, and a 32-byte hex key in keyEnv.');
        }
        key = Buffer.from(env[retention.keyEnv], 'hex');
    }
    const returnUrl = settings.returnUrl ? url(settings.returnUrl).href : undefined;
    const wake = settings.wake;
    if (wake && (!wake.url || (own(wake, 'tokenEnv') && !env[wake.tokenEnv]))) throw Error('Invalid wake settings.');
    const hook = wake ? {url:url(wake.url).href, token:env[wake.tokenEnv]} : undefined;
    const scope = createHash('sha256').update(JSON.stringify([
        host.origin, proxy.origin, settings.view, adapter, token, servers, followups, retention?.hours,
    ])).digest('hex');
    return {token, host, proxy, viewOrigin, expectedViewHost, servers:new Map(servers), adapter, followups,
        file:retention?.file, key, scope, retentionMs:retention ? retention.hours * 3_600_000 : 30 * 60_000,
        preview:settings.preview === true, returnUrl, whatsapp:settings.whatsapp === true && adapter === 'muse', hook};
}
