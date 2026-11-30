import { lookup } from 'node:dns';
import { request } from 'node:https';
import { Readable } from 'node:stream';
import ipaddr from 'ipaddr.js';
import { isConnectorSlug, marketplaceListing, pinnedMarketplaceManifest } from './marketplace.mjs';

// A saved connector may point inside a company's network. Desktop discovery only
// follows public MCP addresses and never imports headers, commands or credentials.
export function publicPublisher(value) {
    if (typeof value !== 'string' || value.length > 512 || !URL.canParse(value)) return false;
    const u = new URL(value);
    return u.href === value && u.protocol === 'https:' && !u.username && !u.password && !u.port &&
        /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(u.hostname) &&
        !/\.(?:localhost|local|internal|test|invalid|onion|home\.arpa)$/.test(u.hostname) &&
        /^\/(?:(?:api\/)?(?:v[1-9][0-9]{0,2}\/)?mcp|mcp\/v[1-9][0-9]{0,2})\/?$/.test(u.pathname) && !value.includes('#') &&
        (!value.includes('?') || u.search === '?login');
}
export function publicLookup(resolver = lookup) {
    return (hostname, options, callback) => {
        resolver(hostname, { all: true, family: options.family || 0 }, (error, addresses) => {
            if (error) return callback(error);
            if (!addresses.length || addresses.some(({ address }) => {
                if (!ipaddr.isValid(address)) return true;
                const ip = ipaddr.parse(address);
                return ip.range() !== 'unicast' || (ip.kind() === 'ipv6' && (ip.parts[0] & 0xe000) !== 0x2000);
            })) {
                return callback(Error('Desktop discovery requires a public Internet address.'));
            }
            if (options.all) return callback(null, addresses);
            callback(null, addresses[0].address, addresses[0].family);
        });
    };
}

// Fetch metadata directly from the public host. Never forward headers, accept
// redirects or follow document-supplied URLs to a different authority.
async function readPublicDocument(url, signal, html = false) {
    return new Promise((resolve, reject) => {
        const req = request(url, { method: 'GET', headers: { accept: html ? 'text/html' : 'application/json' },
            agent: false, lookup: publicLookup(), signal }, res => {
            if (res.statusCode !== 200) {
                res.destroy();
                return reject(Object.assign(Error('Public discovery document unavailable.'), { status: res.statusCode }));
            }
            let length = 0;
            const parts = [];
            res.on('error', reject);
            res.on('data', chunk => {
                length += chunk.length;
                if (length > (html ? 4 * 1024 * 1024 : 128 * 1024)) res.destroy(Error('Public discovery document is too large.'));
                else parts.push(chunk);
            });
            res.on('end', () => {
                try {
                    const body = Buffer.concat(parts).toString('utf8');
                    resolve(html ? body : JSON.parse(body));
                }
                catch { reject(Error('Invalid public discovery document.')); }
            });
        });
        req.on('error', reject);
        req.end();
    });
}

async function readCard({ title, origin }, signal, read) {
    if (!publicPublisher(origin + '/mcp') || new URL(origin).origin !== origin) return;
    const lifetime = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
    let catalog;
    try { catalog = await read(origin + '/.well-known/ai-catalog.json', lifetime); }
    catch (e) {
        if ([404, 405, 410].includes(e.status)) return null;
        throw e;
    }
    if (catalog?.specVersion !== '1.0' || !Array.isArray(catalog.entries) || catalog.entries.length > 256) return;
    const cards = catalog.entries.filter(e => (e?.type ?? e?.mediaType) === 'application/mcp-server-card+json');
    if (!cards.length) return null;
    if (cards.length !== 1 || typeof cards[0].url !== 'string') return;
    const doc = new URL(cards[0].url, origin);
    if (doc.origin !== origin || doc.username || doc.password || doc.search || doc.hash || doc.href.length > 512) return;
    const card = await read(doc.href, lifetime);
    if (card?.title !== title || typeof card.name !== 'string' || !card.name || !card.version ||
        !Array.isArray(card.remotes) || card.remotes.length !== 1) return;
    const remote = card.remotes[0];
    if (remote?.type !== 'streamable-http' || !publicPublisher(remote.url) ||
        new URL(remote.url).origin !== origin || remote.url.includes('?') ||
        (remote.headers !== undefined && !(Array.isArray(remote.headers) && remote.headers.length === 0)) ||
        (remote.variables !== undefined && !(remote.variables && typeof remote.variables === 'object' &&
            !Array.isArray(remote.variables) && Object.keys(remote.variables).length === 0))) return;
    lifetime.throwIfAborted();
    return remote.url;
}
export async function discoverPublicPlugin(site, signal, read = readPublicDocument) {
    return (await readCard(site, signal, read)) ?? undefined;
}
export async function resolveDesktopPlugin(site, signal, read = readPublicDocument) {
    const lifetime = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
    // A website may advertise a different anonymous server (including a URL on the same
    // host). Only the installed connector's own manifest can stand in for its saved URL.
    const result = await resolveMarketplacePlugin(site, lifetime, read);
    if (site.expectedUrl && result?.url !== site.expectedUrl) return;
    return result;
}
export async function resolveMarketplacePlugin(site, signal, read = readPublicDocument) {
    if (!isConnectorSlug(site.connector) || !publicPublisher(site.origin + '/mcp') ||
        new URL(site.origin).origin !== site.origin || typeof site.title !== 'string' || !site.title || site.title.length > 160) return;
    const lifetime = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
    const listing = marketplaceListing(site.connector);
    const manifest = pinnedMarketplaceManifest(await read(listing, lifetime, true), site);
    if (!manifest) return;
    const config = await read(manifest, lifetime);
    const servers = config?.mcpServers;
    if (!servers || Array.isArray(servers) || Object.keys(servers).length !== 1 || !Object.hasOwn(servers, site.connector)) return;
    const remote = servers[site.connector];
    if (!remote || !['http', 'streamable-http'].includes(remote.type) ||
        Object.keys(remote).some(key => !['type', 'url'].includes(key)) ||
        !publicPublisher(remote.url) || new URL(remote.url).origin !== site.origin) return;
    lifetime.throwIfAborted();
    return { url: remote.url, source: listing };
}
export async function publicPublisherFetch(input, init = {}) {
    const req = new Request(input, init);
    if (!publicPublisher(req.url) || !['GET', 'POST', 'DELETE'].includes(req.method)) throw Error('Unsupported public publisher.');
    const headers = {};
    for (const [name, value] of req.headers) {
        if (['accept','content-type','last-event-id'].includes(name) || name.startsWith('mcp-')) headers[name] = value;
    }
    const body = req.body ? Buffer.from(await req.arrayBuffer()) : undefined;
    if (body) headers['content-length'] = String(body.length);
    return new Promise((ok, fail) => {
        const outbound = request(req.url, { method: req.method, headers, agent: false, signal: req.signal, lookup: publicLookup() }, response => {
            const status = response.statusCode;
            if (!status || status < 200 || (status >= 300 && status < 400)) {
                response.destroy();
                return fail(Error('Invalid public publisher response or redirect.'));
            }
            const fields = new Headers();
            for (let i = 0; i < response.rawHeaders.length; i += 2) fields.append(response.rawHeaders[i], response.rawHeaders[i + 1]);
            const empty = [204, 205, 304].includes(status);
            if (empty) response.resume();
            const result = new Response(empty ? null : Readable.toWeb(response), { status, headers: fields });
            Object.defineProperty(result, 'url', { value: req.url });
            ok(result);
        });
        outbound.on('error', fail);
        outbound.end(body);
    });
}
