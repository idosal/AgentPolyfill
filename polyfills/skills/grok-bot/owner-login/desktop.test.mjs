import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { desktopSources, followDesktop } from './desktop.mjs';
import { discoverPublicPlugin, publicLookup, publicPublisher } from './public-publisher.mjs';
import { ownerRoutes } from './registry.mjs';

test('a public plugin resolves only an unambiguous first-party Server Card for its title', async () => {
    const site = { title: 'Museum', origin: 'https://museum.example' };
    const link = { type: 'application/mcp-server-card+json', url: '/cards/guides.json' };
    const remote = { type: 'streamable-http', url: site.origin + '/mcp' };
    const card = { title: 'Museum', name: 'example.museum/guides', version: '1', remotes: [remote] };
    async function resolve(entries, document = card) {
        return discoverPublicPlugin(site, new AbortController().signal, async url => {
            if (url === site.origin + '/.well-known/ai-catalog.json') return { specVersion: '1.0', entries };
            assert.equal(url, site.origin + link.url);
            return document;
        });
    }
    assert.equal(await resolve([link]), remote.url);
    for (const url of ['https://elsewhere.example/card', '/card?token=abc', '/card#x']) {
        assert.equal(await resolve([{ ...link, url }]), undefined);
    }
    assert.equal(await resolve([link, link]), undefined);
    assert.equal(await resolve([link], { ...card, title: 'Weather' }), undefined);
    for (const remotes of [[remote, remote], [{...remote, url:'https://different.example/mcp'}],
        [{...remote, headers:[{name:'Authorization'}]}], [{...remote, url:remote.url+'?login'}]]) {
        assert.equal(await resolve([link], { ...card, remotes }), undefined);
    }
});

test('a desktop route keeps the exact URL selected during installation', async () => {
    const site = {title:'Library', origin:'https://library.example', expectedUrl:'https://library.example/mcp?login'};
    for (const [result, size] of [[site.origin + '/mcp', 0], [site.expectedUrl, 1]]) {
        const desktop = desktopSources(10000, async () => result);
        desktop.update({event:'public-sources', sources:[], catalogs:[site]});
        await desktop.waitForPending();
        assert.equal(desktop.entries().size, size);
        desktop.clear();
    }
});

test('late public card replies cannot revive a removed plugin or carry over an approval', async () => {
    const site = { title: 'Museum', origin: 'https://museum.example' };
    const url = site.origin + '/mcp';
    const requests = [];
    const desktop = desktopSources(10000, (_site, signal) => {
        const request = Promise.withResolvers();
        requests.push({ ...request, signal });
        return request.promise;
    });
    const update = (catalogs, verifiedCatalog) => desktop.update({event:'public-sources', sources:[], catalogs, verifiedCatalog});
    update([site], site.title);
    update([]);
    update([site], site.title);
    requests[0].resolve(url);
    await Promise.resolve();
    assert.ok(requests[0].signal.aborted);
    assert.equal(desktop.entries().size, 0);
    requests[1].resolve(url);
    await Promise.resolve();
    const [old] = desktop.entries().values();
    assert.equal(old.catalogOrigin, site.origin);
    update([site], site.title);
    assert.ok(old.controller.signal.aborted);
    requests[2].resolve(url);
    await Promise.resolve();
    const [renewed] = desktop.entries().values();
    assert.notEqual(renewed.identity, old.identity);
    desktop.clear();
    assert.ok(renewed.controller.signal.aborted);
    assert.equal(desktop.entries().size, 0);
});

test('the running companion delivers newline-delimited snapshots across pipe chunks', { timeout: 4000 }, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'grok-observer-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const publisher = 'https://museum.example/mcp';
    const events = [
        { event: 'public-sources', sources: [] },
        { event: 'public-sources', sources: [publisher], verified: publisher },
        { event: 'public-sources', sources: [] }
    ];
    const lines = events.map(event => JSON.stringify(event) + '\n').join('');
    const boundary = lines.indexOf(publisher) + 7;
    const binary = join(dir, 'observer');
    await writeFile(binary, [
        '#!' + process.execPath,
        'process.stdout.write(' + JSON.stringify(lines.slice(0, boundary)) + ');',
        'setTimeout(() => process.stdout.write(' + JSON.stringify(lines.slice(boundary)) + '), 15);'
    ].join('\n'), { mode: 0o700 });
    const desktop = desktopSources();
    const sizes = [];
    const done = Promise.withResolvers();
    const stop = followDesktop(binary, {
        update(event) {
            desktop.update(event);
            sizes.push(desktop.entries().size);
            if (sizes.length === events.length) done.resolve();
        },
        clear() {
            desktop.clear();
            done.reject(Error('Observer closed before delivering its complete snapshots.'));
        }
    });
    t.after(stop);
    await done.promise;
    assert.deepEqual(sizes, [0, 1, 0]);
});

test('the observer can read form URLs only in the explicitly enabled profile', { timeout: 4000 }, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'grok-form-launch-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const binary = join(dir, 'observer');
    await writeFile(binary, '#!' + process.execPath + '\nconsole.log(JSON.stringify(process.argv.slice(2)));', { mode: 0o700 });
    for (const cache of [undefined, join(dir, 'one profile.publisher-urls.json')]) {
        const ready = Promise.withResolvers();
        const stop = followDesktop(binary, {
            update: ready.resolve,
            clear() { ready.reject(Error('Observer closed before emitting its arguments.')); }
        }, cache);
        try {
            const expected = ['--follow-public', '--request-access'];
            if (cache) expected.push('--remember-url-cache', cache);
            assert.deepEqual(await ready.promise, expected);
        } finally { stop(); }
    }
});

test('automatic routes retain only conventional HTTPS addresses and the exact login flag', () => {
    for (const url of ['https://huggingface.co/mcp?login','https://some.publisher.org/api/mcp/', 'https://docs.example.org/api/v2/mcp', 'https://docs.example.org/mcp/v3?login']) assert.ok(publicPublisher(url));
    for (const url of ['https://127.0.0.1/mcp','https://[::1]/mcp','https://example.com:8443/mcp',
        'https://example.com/private/opaque/mcp','https://example.com/mcp?token=secret','https://example.com/mcp#x',
        'https://user:pass@example.com/mcp','http://example.com/mcp','https://printer.local/mcp']) assert.equal(publicPublisher(url), false);
});
test('DNS checks every address at connection time and returns the verified addresses', async () => {
    async function resolve(addresses, all = true) {
        const lookup = publicLookup((_host, opts, cb) => {
            assert.equal(opts.all, true);
            cb(null, addresses.map(address => ({ address, family: address.includes(':') ? 6 : 4 })));
        });
        return new Promise((ok, no) => lookup('publisher.example', { all }, (e, ip) => e ? no(e) : ok(ip)));
    }
    for (const ip of ['127.0.0.1','10.0.0.8','100.64.0.1','169.254.169.254','::1','fc00::1','fec0::1','::ffff:127.0.0.1','64:ff9b::a00:1']) {
        await assert.rejects(resolve(['8.8.8.8',ip]), /public Internet/);
    }
    assert.equal(await resolve(['8.8.8.8'], false), '8.8.8.8');
    assert.equal((await resolve(['2606:4700:4700::1111']))[0].family, 6);
});
test('desktop removal cancels the old route and never attaches an owner grant to a new address', async () => {
    const desktop = desktopSources();
    const url = 'https://museum.example/mcp';
    const seen = sources => desktop.update({ event: 'public-sources', sources });
    const registry = ownerRoutes(() => ({ sources: {} }), () => assert.fail('Unexpected credential access'), fetch, desktop);
    seen([url]);
    const [label] = registry.labels();
    const signal = desktop.entries().get(label).controller.signal;
    assert.equal(registry.resource(label), url);
    const identity = registry.identity(label);
    seen([url]);
    assert.equal(signal.aborted, false);
    seen([]);
    assert.equal(signal.aborted, true);
    assert.deepEqual(registry.labels(), []);
    await assert.rejects(registry.fetch(label,url,identity,url), /removed or changed/);
    seen([url]);
    assert.equal(registry.labels()[0], label);
    assert.notEqual(registry.identity(label), identity);
    await assert.rejects(registry.fetch(label, url, identity, url), /removed or changed/);
    seen(['https://museum.example/mcp?login']);
    assert.notEqual(registry.labels()[0], label);
    assert.equal(registry.resource(registry.labels()[0]), url + '?login');
    desktop.clear();
    assert.deepEqual(registry.labels(), []);
});

test('only a fresh saved detail can restore an expired publisher', async () => {
    const desktop = desktopSources(25);
    const url = 'https://museum.example/mcp';
    const snapshot = { event: 'public-sources', sources: [url] };
    desktop.update(snapshot);
    const [first] = desktop.entries().values();
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.ok(first.controller.signal.aborted);
    desktop.update(snapshot);
    assert.equal(desktop.entries().size, 0);
    desktop.update({ ...snapshot, verified: url });
    const [restored] = desktop.entries().values();
    assert.notEqual(first.identity, restored.identity);
    assert.throws(() => desktop.update({ ...snapshot, verified: 'https://unlisted.example/mcp' }));
    desktop.clear();
});

test('a cardless publisher resolves through its verified listing and commit-pinned MCP manifest', async () => {
    const { resolveDesktopPlugin } = await import('./public-publisher.mjs');
    const site = { title: 'Museum', origin: 'https://museum.example', connector: 'museum-guides' };
    const listing = 'https://cursor.com/marketplace/mcp/museum-guides';
    const sha = 'a'.repeat(40);
    const repo = 'https://github.com/example/museum';
    const config = { mcpServers: { 'museum-guides': { type: 'http', url: site.origin + '/mcp?login' } } };
    const app = { '@type':'SoftwareApplication', name:site.connector, applicationSubCategory:'Cursor MCP Server', isPartOf:{name:site.title} };
    const page = '<script type="application/ld+json">' + JSON.stringify(app) + '</script>' +
        '<div><span>Created by <a href="https://museum.example/">Publisher</a></span><span>Verified by Cursor</span>' +
        '<a href="' + repo + '">View Source</a></div><a href="' + repo + '/blob/' + sha + '/.mcp.json">museum-guides</a>';
    async function resolve(html = page, document = config, catalog, observed = site) {
        return resolveDesktopPlugin(observed, new AbortController().signal, async url => {
            if (url === site.origin + '/.well-known/ai-catalog.json') {
                if (catalog) return catalog;
                throw Object.assign(Error('No catalog'), {status:404});
            }
            if (url === listing) return html;
            assert.equal(url, 'https://raw.githubusercontent.com/example/museum/' + sha + '/.mcp.json');
            return document;
        });
    }
    assert.deepEqual(await resolve(), { url: site.origin + '/mcp?login', source: listing });
    for (const html of [page.replace('Verified by Cursor','Unverified'),page.replace('https://museum.example/','https://other.example/'),
        page.replace(sha,'main'),page.replace('/blob/', '/tree/'),page.replace('"name":"Museum"','"name":"Other"'),
        page.replace(repo + '/blob', repo + '-fork/blob'), page + '<a href="https://other.example/">museum-guides</a>']) {
        assert.equal(await resolve(html), undefined);
    }
    for (const entry of [{type:'http', url:'https://other.example/mcp'}, {...config.mcpServers['museum-guides'], headers:{Authorization:'fixture'}},
        {type:'stdio',command:'unused'}, {type:'http',url:site.origin+'/mcp?key=fixture'}]) {
        assert.equal(await resolve(page,{mcpServers:{'museum-guides':entry}}),undefined);
    }
    assert.equal(await resolve(page, {mcpServers:{second:{},...config.mcpServers}}),undefined);
    // A site's other public server cannot replace the installed connector.
    const unrelatedCard = {specVersion:'1.0',entries:[{type:'application/mcp-server-card+json',url:site.origin+'/mcp'}]};
    assert.deepEqual(await resolve(page, config, unrelatedCard), {url:site.origin+'/mcp?login',source:listing});
    assert.equal(await resolve(page, config, undefined, {...site,expectedUrl:site.origin+'/api/mcp'}), undefined);
    const publicConfig = {mcpServers:{'museum-guides':{type:'http',url:site.origin+'/mcp'}}};
    assert.equal(await resolve(page, publicConfig, unrelatedCard, {...site,expectedUrl:site.origin+'/mcp?login'}), undefined);
    assert.equal(await resolve(page, config, undefined, {...site,connector:undefined}), undefined);
});

test('changing the installed connector prevents a late marketplace response from creating a route', async () => {
    const site = {title:'Museum',origin:'https://museum.example'};
    const pending = [];
    const desktop = desktopSources(60000, (entry, signal) => {
        const task = Promise.withResolvers();
        pending.push({entry, signal, ...task});
        return task.promise;
    });
    const observe = connector => desktop.update({event:'public-sources',sources:[],catalogs:[{...site,connector}]});
    observe('first-guide');
    observe('second-guide');
    assert.equal(pending[0].signal.aborted,true);
    const target = site.origin + '/mcp';
    const listing = 'https://cursor.com/marketplace/mcp/';
    pending[0].resolve({url:target,source:listing+'first-guide'});
    await Promise.resolve();
    assert.equal(desktop.entries().size,0);
    const registry = ownerRoutes(() => ({sources:{}}), () => assert.fail(), fetch, desktop);
    const firstQuestion = registry.discoveredLabels();
    assert.deepEqual(registry.labels(),[]);
    pending[1].resolve({url:target,source:listing+'second-guide'});
    const labels = await firstQuestion;
    assert.equal(labels.length,1);
    assert.equal(registry.resource(labels[0]),target);
    const [route] = desktop.entries().values();
    assert.equal(route.catalogOrigin,listing+'second-guide');
    desktop.clear();
    assert.ok(route.controller.signal.aborted);
});

test('two publishers retain independent names, lifetimes and approvals across removal', async () => {
    const a = 'https://studio.example/api/v2/mcp';
    const b = 'https://bindery.example/mcp/v3?login';
    const desk = desktopSources(10000);
    const routes = ownerRoutes(() => ({sources:{}}), () => { throw Error('Unexpected grant access'); }, fetch, desk);
    const update = (sources, titles, verified) => desk.update({event:'public-sources', sources, titles, verified});
    try {
        update([a], {[a]:'Studio'}, a);
        update([a,b], {[a]:'Studio',[b]:'Book Bindery'}, b);
        const labels = await routes.discoveredLabels();
        const first = labels.find(l => routes.resource(l) === a);
        const second = labels.find(l => routes.resource(l) === b);
        assert.equal(routes.publicForChat(first), true);
        assert.equal(routes.publicForChat('missing'), false);
        assert.equal(routes.title(first), 'Studio');
        assert.equal(routes.title(second), 'Book Bindery');
        const one = routes.signal(first), two = routes.signal(second);
        const firstId = routes.identity(first), secondId = routes.identity(second);
        assert.throws(() => update([a,b], {[b]:'Bindery\u202eChanging'}), /titles/);
        assert.throws(() => update([b], {[a]:'Unlisted'}), /titles/);
        update([b], {[b]:'Book Bindery'});
        assert.ok(one.aborted);
        assert.equal(two.aborted, false);
        assert.equal(routes.identity(second), secondId);
        assert.deepEqual(await routes.discoveredLabels(), [second]);
        update([a,b], {[a]:'Studio',[b]:'Book Bindery'}, a);
        assert.notEqual(routes.identity(first), firstId);
    } finally { desk.clear(); }
});
