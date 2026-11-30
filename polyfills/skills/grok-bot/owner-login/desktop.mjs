import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { isConnectorSlug, marketplaceListing } from './marketplace.mjs';
import { resolveDesktopPlugin, publicPublisher } from './public-publisher.mjs';

// A saved URL is a routing hint, never a login. After a workday without
// observing its saved details again, the owner must re-open that connector.
const validTitle = title => typeof title === 'string' && title.trim().length > 0 && title.length <= 160 &&
    !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(title);

export function desktopSources(leaseMs = 8 * 60 * 60 * 1000, resolvePlugin = resolveDesktopPlugin) {
    const routes = new Map();
    const plugins = new Map();
    let direct = new Set();
    let titles = new Map();
    let lastSnapshot = new Set();

    function revoke(url) {
        const route = routes.get(url);
        if (!route) return;
        clearTimeout(route.timer);
        route.controller.abort();
        routes.delete(url);
    }
    function confirm(url, catalogOrigin) {
        const route = routes.get(url) ?? {
            label: 'desktop-' + createHash('sha256').update(url).digest('hex').slice(0, 24),
            resource: url, desktop: true, catalogOrigin, identity: randomUUID(), controller: new AbortController()
        };
        clearTimeout(route.timer);
        route.title = titles.get(url) ?? [...plugins.values()].find(plugin => plugin.url === url)?.title;
        route.expires = Date.now() + leaseMs;
        route.timer = setTimeout(() => revoke(url), leaseMs);
        route.timer.unref();
        routes.set(url, route);
    }
    function expire() {
        for (const [url, route] of routes) if (route.expires <= Date.now()) revoke(url);
    }
    function reconcile(verified) {
        const next = new Map([...direct].map(url => [url, undefined]));
        for (const plugin of plugins.values()) if (plugin.url && !direct.has(plugin.url)) next.set(plugin.url, plugin.source);
        expire();
        for (const url of routes.keys()) if (!next.has(url)) revoke(url);
        for (const [url, origin] of next) {
            const changed = routes.has(url) && routes.get(url).catalogOrigin !== origin;
            if (changed) revoke(url);
            if (changed || !lastSnapshot.has(url) || url === verified) confirm(url, origin);
        }
        lastSnapshot = new Set(next.keys());
    }
    return {
        async waitForPending() {
            await Promise.all([...plugins.values()].map(plugin => plugin.pending));
        },
        entries() {
            expire();
            return new Map([...routes.values()].map(route => [route.label, route]));
        },
        clear() {
            for (const plugin of plugins.values()) plugin.controller.abort();
            plugins.clear();
            direct.clear();
            for (const url of routes.keys()) revoke(url);
            lastSnapshot.clear();
        },
        update(event) {
            if (event?.event !== 'public-sources' || !Array.isArray(event.sources) || event.sources.length > 64 ||
                event.sources.some(url => !publicPublisher(url))) throw Error('Invalid desktop source snapshot.');
            const next = new Set(event.sources);
            if (event.verified !== undefined && !next.has(event.verified)) throw Error('Unlisted verified URL.');
            const fields = event.titles ?? {};
            if (!fields || Array.isArray(fields) || typeof fields !== 'object' || Object.entries(fields).some(([url,title]) =>
                !next.has(url) || !validTitle(title)))
                throw Error('Invalid desktop publisher titles.');
            titles = new Map(Object.entries(fields));
            const list = event.catalogs ?? [];
            if (!Array.isArray(list) || next.size + list.length > 64 ||
                list.some(p => !validTitle(p?.title) ||
                    p.connector !== undefined && !isConnectorSlug(p.connector) ||
                    typeof p.origin !== 'string' || !publicPublisher(p.origin + '/mcp') || new URL(p.origin).origin !== p.origin ||
                    p.expectedUrl !== undefined && (!publicPublisher(p.expectedUrl) || new URL(p.expectedUrl).origin !== p.origin)))
                throw Error('Invalid public plugin snapshot.');
            const current = new Map(list.map(p => [p.title, p]));
            if (current.size !== list.length || event.verifiedCatalog !== undefined && !current.has(event.verifiedCatalog))
                throw Error('Ambiguous public plugin snapshot.');
            direct = next;
            for (const [title, plugin] of plugins) {
                if (current.get(title)?.origin !== plugin.origin || current.get(title)?.connector !== plugin.connector || current.get(title)?.expectedUrl !== plugin.expectedUrl || event.verifiedCatalog === title) {
                    plugin.controller.abort();
                    plugins.delete(title);
                }
            }
            reconcile(event.verified);
            for (const [title, site] of current) {
                if (plugins.has(title)) continue;
                const plugin = { ...site, controller: new AbortController() };
                plugins.set(title, plugin);
                plugin.pending = resolvePlugin(site, plugin.controller.signal).then(result => {
                    const url = typeof result === 'string' ? result : result?.url;
                    const source = typeof result === 'string' ? site.origin : result?.source;
                    if (plugins.get(title) !== plugin || !publicPublisher(url) || new URL(url).origin !== site.origin ||
                        (site.expectedUrl !== undefined && url !== site.expectedUrl) ||
                        !(source === site.origin || (site.connector && source === marketplaceListing(site.connector)))) return;
                    plugin.source = source;
                    plugin.url = url;
                    reconcile(url);
                }).catch(() => {}); // An unavailable catalog leaves this plugin without a route.
            }
        }
    };
}

export function followDesktop(binary, routes, cacheFile) {
    let child;
    let retry;
    let stopped = false;
    function stop() {
        stopped = true;
        clearTimeout(retry);
        routes.clear();
        child?.kill();
    }
    function start() {
        child = spawn(binary, ['--follow-public', '--request-access', ...(cacheFile ? ['--remember-url-cache', cacheFile] : [])], { stdio: ['ignore', 'pipe', 'inherit'] });
        let pending = '';
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', chunk => {
            if (stopped) return;
            pending += chunk;
            try {
                if (pending.length > 128 * 1024) throw Error('Oversized desktop snapshot.');
                let end;
                while ((end = pending.indexOf('\n')) >= 0) {
                    routes.update(JSON.parse(pending.slice(0, end)));
                    pending = pending.slice(end + 1);
                }
            } catch { stop(); }
        });
        child.on('error', () => { routes.clear(); console.error('Grok desktop discovery could not start.'); });
        child.on('close', code => {
            routes.clear();
            if (stopped) return;
            if (code === 0 || code === 4) {
                retry = setTimeout(start, 5000);
                retry.unref();
            } else {
                console.error('Grok desktop discovery stopped. Check Accessibility and restart the reader.');
            }
        });
    }
    start();
    return stop;
}
