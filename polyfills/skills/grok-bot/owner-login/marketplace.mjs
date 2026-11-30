import { parse } from 'parse5';

export const isConnectorSlug = value => typeof value === 'string' && value.length <= 80 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
export const marketplaceListing = slug => 'https://cursor.com/marketplace/mcp/' + slug;

function children(node) { return node.childNodes ?? []; }
function attribute(node, name) { return node.attrs?.find(a => a.name === name)?.value; }
function visibleText(node) {
    const parts = [], stack = [node];
    while (stack.length) {
        const next = stack.pop();
        if (next.nodeName === '#text') parts.push(next.value);
        else if (!['script', 'style', 'template'].includes(next.tagName)) {
            for (let i = children(next).length - 1; i >= 0; i--) stack.push(next.childNodes[i]);
        }
    }
    return parts.join('').trim();
}
const repository = /^https:\/\/github\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9][A-Za-z0-9._-]*$/;

// Inspect only the rendered public detail page and its SoftwareApplication metadata.
// Responsive layouts can repeat identical publisher links. Conflicting copies are ambiguous.
export function pinnedMarketplaceManifest(html, { title, origin, connector }) {
    if (!isConnectorSlug(connector) || typeof html !== 'string' || Buffer.byteLength(html) > 4 * 1024 * 1024) return;
    const nodes = [parse(html)];
    const apps = [], credits = [], links = [];
    for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        if (node.tagName === 'script' && attribute(node, 'type') === 'application/ld+json') {
            try {
                const data = JSON.parse(node.childNodes[0]?.value);
                if (data?.['@type'] === 'SoftwareApplication') apps.push(data);
            } catch { return; }
        }
        if (node.tagName === 'a') {
            const label = visibleText(node);
            if (label === connector) links.push(attribute(node, 'href'));
            if (label === 'View Source') credits.push(node);
        }
        if (!['script', 'style', 'template'].includes(node.tagName)) {
            for (const child of children(node)) nodes.push(child);
        }
        if (nodes.length > 50000) return;
    }
    if (apps.length !== 1 || apps[0].name !== connector || apps[0].applicationSubCategory !== 'Cursor MCP Server' ||
        apps[0].isPartOf?.name !== title || !credits.length || !links.length) return;
    const repos = new Set();
    for (const source of credits) {
        const siblings = children(source.parentNode);
        const authors = siblings.filter(n => n.tagName === 'span' && children(n).some(c => c.nodeName === '#text' && c.value.trim() === 'Created by'));
        if (authors.length !== 1 || !siblings.some(n => n.tagName === 'span' && visibleText(n) === 'Verified by Cursor')) return;
        const sites = children(authors[0]).filter(n => n.tagName === 'a');
        const repo = attribute(source, 'href');
        if (sites.length !== 1 || ![origin, origin + '/'].includes(attribute(sites[0], 'href')) || !repository.test(repo)) return;
        repos.add(repo);
    }
    if (repos.size !== 1) return;
    const prefix = [...repos][0] + '/blob/';
    const files = new Set(links.filter(link => typeof link === 'string' && link.startsWith(prefix)));
    if (files.size !== 1 || links.some(link => !files.has(link))) return;
    const path = [...files][0].slice(prefix.length);
    if (!/^[a-f0-9]{40}\/(?:[A-Za-z0-9_-]+\/)*\.?mcp\.json$/.test(path)) return;
    return 'https://raw.githubusercontent.com/' + [...repos][0].slice('https://github.com/'.length) + '/' + path;
}
