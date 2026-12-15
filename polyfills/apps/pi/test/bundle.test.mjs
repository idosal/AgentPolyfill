import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runtime, setup, owner, setEnv } from '../../../events/pi/test/bundle-fixture.ts';
import { EventsConnection } from '../../../events/core/src/events-client.ts';
import { joinBundle } from '../../../events/pi/src/bundled.ts';
import { announceFull } from '../../../events/pi/src/bundle-kit/family.ts';
import apps from '../index.ts';
import { registerAppsCopy } from '../src/bundled.ts';
import { appsFamily } from '../src/family.ts';
import { createRouter, routingKey } from '../routing.mjs';
import { protectBundleCatalog } from '../visibility.mjs';
import { getPackageDir, VERSION } from '@earendil-works/pi-coding-agent';
import { nativeBridge, bridgeKey } from '../native.mjs';

const config = {command:'fixture'};
const tools = [{name:'view',_meta:{ui:{resourceUri:'ui://demo/view'}}}, {name:'app',_meta:{ui:{visibility:['app']}}}];
const key = 'io.modelcontextprotocol/ui';

function fixture(t, answer, ui = true) {
    const root = setup(t), pi = runtime(root, ui, answer), router = createRouter();
    if (ui) pi.ctx.mode = 'tui';
    const row = (name, source) => ({name, config, extensionPath:source});
    const rows = [];
    function add(name, version = '1.0.0', settings = {}, load = () => router) {
        const events = owner(root, name);
        const pkg = join(root,name), entry = join(pkg, 'vendor/apps/bundled.js');
        const manifest = JSON.parse(readFileSync(join(pkg, 'package.json')));
        manifest.pi.extensions.push('./vendor/apps/bundled.js');
        writeFileSync(join(pkg,'package.json'), JSON.stringify(manifest));
        mkdirSync(dirname(entry), {recursive:true});
        writeFileSync(entry,'');
        writeFileSync(join(dirname(entry), 'version.json'), JSON.stringify({name:'mcp-apps-pi',version}));
        writeFileSync(join(dirname(entry), 'bundle.json'), JSON.stringify(settings));
        rows.push(row(name,join(pkg,'server.js')));
        const api = pi.api(name);
        api.getMcpServers = () => rows;
        registerAppsCopy(api, entry, load);
        return {events, entry, api};
    }
    function connection(name, scope = 'extension', source = join(root,name,'server.js')) {
        const raw = {content:[],_meta:{private:true},structuredContent:{label:'original'}};
        const client = {connectionState:'connected', async callTool() { return raw; }};
        const owner = {entry:{name,scope,source,config}, client, reconnect:async () => {}};
        return {owner, client, raw, capability:() => router.capabilities(owner).extensions?.[key],
            catalog:() => router.catalog(owner,client,tools), call:() => router.call(owner,client,'view',{}, {})};
    }
    const visible = label => (pi.registrations.get(label) ?? []).filter(t => t.exposure !== 'hidden').map(t => t.name);
    return {root, pi, router, rows, add, row, connection, visible};
}

test('only the declaring connection gets Apps, filtered refreshes and an inspectable view', async t => {
    const f = fixture(t);
    f.add('alpha');
    const a = f.connection('alpha');
    const others = [f.connection('b','global'), f.connection('alpha','project'), f.connection('alpha','global'),
        f.connection('alpha','extension', join(f.root,'other/server.js')), f.connection('alpha')];
    others.at(-1).owner.entry.config = {command:'changed'};
    let inspected = 0;
    f.pi.ctx.ui.confirm = async title => { assert.equal(title,'Inspect MCP App?'); inspected++; return false; };
    await f.pi.start();
    try {
        assert.deepEqual(f.pi.questions, []);
        assert.deepEqual(a.capability(), {mimeTypes:['text/html;profile=mcp-app']});
        assert.deepEqual(a.catalog(), [tools[0]]);
        assert.deepEqual(await a.call(), {content:[]});
        for (const b of others) {
            assert.equal(b.capability(), undefined);
            assert.equal(b.catalog(), tools);
            assert.equal(await b.call(), b.raw);
        }
        const opened = f.pi.registrations.get('alpha')[0];
        assert.equal(opened.name, 'apps_alpha_open_mcp_app');
        await opened.execute('id',{},undefined,undefined,f.pi.ctx);
        assert.equal(inspected, 1);
        const refreshed = [{name:'now-public'}];
        assert.deepEqual(f.router.catalog(a.owner,a.client,refreshed), refreshed);
        await opened.execute('id',{},undefined,undefined,f.pi.ctx);
        assert.equal(inspected, 1);
    } finally { await f.pi.stop(); }
});

for (const [version, winner] of [['1.10.0','beta'], ['1.2.0','alpha']]) {
    test('version and package name elect ' + winner + ' while combine false serves alone', async t => {
        const f = fixture(t);
        f.add('beta', version); f.add('gamma','2.0.0',{combine:false}); f.add('alpha','1.2.0');
        await f.pi.start();
        try {
            for (const name of ['alpha','beta','gamma']) {
                const serves = name === 'gamma' || name === winner;
                assert.deepEqual(f.visible(name), serves ? ['apps_' + name + '_open_mcp_app'] : []);
                assert.ok(f.connection(name).capability());
            }
            let inspected = 0;
            f.pi.ctx.ui.confirm = async () => { inspected++; return false; };
            const gamma = f.connection('gamma');
            gamma.catalog(); await gamma.call();
            await f.pi.registrations.get(winner)[0].execute('id',{},undefined,undefined,f.pi.ctx);
            assert.equal(inspected, 0);
            await f.pi.registrations.get('gamma')[0].execute('id',{},undefined,undefined,f.pi.ctx);
            assert.equal(inspected, 1);
        } finally { await f.pi.stop(); }
    });
}

for (const answer of ['Not now','Turn on']) {
    test('the native setup question saves ' + answer + ' and scopes the answer to one package', async t => {
        const f = fixture(t, answer);
        f.add('alpha','1.0.0',{ask:true}); f.add('beta');
        await f.pi.start();
        try {
            assert.equal(f.pi.questions.length, 1);
            assert.deepEqual(f.pi.questions[0].options, ['Not now','Turn on']);
            assert.equal(!!f.connection('alpha').capability(), answer === 'Turn on');
            assert.ok(f.connection('beta').capability());
            f.pi.ctx.ui.select = async () => 'Not now';
            await f.pi.fire('input', {source:'user',text:'apps preference beta'});
            assert.equal(f.connection('beta').capability(), undefined);
        } finally { await f.pi.stop(); }
        const next = runtime(f.root);
        next.ctx.mode = 'tui';
        const api = next.api('beta');
        api.getMcpServers = () => f.rows;
        registerAppsCopy(api,join(f.root,'beta/vendor/apps/bundled.js'),() => f.router);
        await next.start();
        assert.deepEqual(next.registrations.get('beta'), []);
        await next.stop();
    });
}

test('global off and an unattended question never activate a server', async t => {
    const f = fixture(t, undefined, false);
    f.add('alpha', '1.0.0', {ask:true});
    setEnv(t, 'MCP_APPS_OFF','1');
    f.add('beta', '1.0.0', {}, () => assert.fail('disabled copy loaded the runtime'));
    await f.pi.start();
    try {
        assert.deepEqual(f.pi.questions, []);
        for (const name of ['alpha','beta']) {
            assert.equal(f.connection(name).capability(), undefined);
            assert.equal(f.connection(name).catalog(), tools);
        }
    } finally { await f.pi.stop(); }
});

test('Apps and Events ignore registrations from either copied entry', async t => {
    const f = fixture(t), {entry, events} = f.add('alpha');
    f.rows.push(f.row('from_apps', entry), f.row('from_events',events));
    const source = join(f.root,'alpha/server.js');
    f.rows.push(f.row('shadowed', source));
    writeFileSync(join(f.root,'mcp.json'), JSON.stringify({mcpServers:{shadowed:config}}));
    const eventsApi = f.pi.api('events');
    eventsApi.getMcpServers = () => f.rows;
    t.mock.method(EventsConnection.prototype, 'connect', async () => { throw Error('Offline fixture.'); });
    joinBundle(eventsApi,events,'1.0.0');
    await f.pi.start();
    try {
        assert.ok(f.connection('alpha').capability());
        for (const item of f.rows.slice(1)) assert.equal(f.connection(item.name,'extension',item.extensionPath).capability(), undefined);
        const list = f.pi.registrations.get('events').find(tool => tool.name.endsWith('list_event_types'));
        const text = (await list.execute('id',{},undefined,undefined,f.pi.ctx)).content[0].text;
        assert.match(text,/alpha/);
        assert.doesNotMatch(text,/from_apps|from_events|shadowed/);
    } finally { await f.pi.stop(); }
});

function hostEntry(t) {
    // Pi supplies the verified entry path in a real session.
    const previous = process.argv[1];
    process.argv[1] = fileURLToPath(new URL('../node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js',import.meta.url));
    t.after(() => { process.argv[1] = previous; });
}

for (const fullFirst of [true,false]) {
    test('the full factory loaded ' + (fullFirst ? 'before' : 'after') + ' the copy serves every connection', async t => {
        const f = fixture(t);
        hostEntry(t);
        const fullApi = f.pi.api('full');
        fullApi.getMcpServers = () => f.rows;
        if (fullFirst) apps(fullApi);
        f.add('alpha','1.0.0',{},() => globalThis[Symbol.for(routingKey)]);
        if (!fullFirst) apps(fullApi);
        await f.pi.start();
        try {
            assert.deepEqual(f.visible('alpha'), []);
            assert.deepEqual(f.visible('full'), ['open_mcp_app']);
            const router = globalThis[Symbol.for(routingKey)];
            for (const b of [f.connection('alpha'), f.connection('b','global')]) {
                assert.ok(router.capabilities(b.owner).extensions[key]);
                assert.deepEqual(router.catalog(b.owner,b.client,tools), [tools[0]]);
                assert.deepEqual(await router.call(b.owner,b.client,'view',{},{}), {content:[]});
            }
            const legacy = globalThis[Symbol.for(bridgeKey)];
            assert.deepEqual(legacy.catalog({},tools), [tools[0]]);
            assert.ok(legacy.capabilities().extensions[key]);
        } finally { await f.pi.stop(); }
    });
}

test('withdrawal invalidates the bound receipt before another owner can use it', async t => {
    const f = fixture(t); f.add('alpha');
    await f.pi.start();
    try {
        const a = f.connection('alpha'); a.catalog();
        const reply = await a.call();
        const receipt = nativeBridge.lookup(reply.content);
        assert.ok(receipt.current());
        const arrival = announceFull(f.pi.api('full'), appsFamily);
        await arrival.session.stopped;
        assert.equal(receipt.current(), false);
        await assert.rejects(receipt.resource('tools/list', {}), /connection or app changed/);
        assert.deepEqual(f.visible('alpha'), []);
    } finally { await f.pi.stop(); }
});

test('two copies warn once and keep the native runtime on an unsupported build', async t => {
    const f = fixture(t), messages = [];
    f.pi.ctx.ui.notify = message => messages.push(message);
    for (const name of ['alpha','beta']) f.add(name,'1.0.0',{},() => { throw Error('Unsupported test build.'); });
    await f.pi.start();
    assert.deepEqual(messages, ['MCP Apps disabled. Unsupported test build.']);
    assert.deepEqual(f.visible('alpha'), []);
    assert.equal(f.connection('beta').catalog(), tools);
    await f.pi.stop();
});

test('changing an answer renegotiates only the affected connection', async t => {
    const f = fixture(t);
    f.add('alpha'); f.add('beta');
    await f.pi.start();
    const calls = [];
    const servers = [f.connection('alpha'), f.connection('beta'), f.connection('b','global')];
    for (const server of servers) {
        server.capability();
        server.owner.reconnect = async () => calls.push([server.owner.entry.name, !!server.capability()]);
    }
    try {
        for (const [answer, enabled] of [['Not now',false], ['Turn on',true]]) {
            f.pi.ctx.ui.select = async () => answer;
            await f.pi.fire('input',{source:'user',text:'apps preference beta'});
            await new Promise(resolve => setImmediate(resolve));
            assert.deepEqual(calls.splice(0), [['beta',enabled]]);
        }
    } finally {
        for (const server of servers) server.owner.closed = true;
        await f.pi.stop();
    }
});

test('a full takeover cancels an open inspection question', async t => {
    const f = fixture(t); f.add('alpha');
    await f.pi.start();
    try {
        const a = f.connection('alpha');
        a.catalog(); await a.call();
        let prompt;
        f.pi.ctx.ui.confirm = (_title, _body, {signal}) => {
            prompt = signal;
            return new Promise(resolve => signal.addEventListener('abort', () => resolve(false), {once:true}));
        };
        const pending = f.pi.registrations.get('alpha')[0].execute('id',{},undefined,undefined,f.pi.ctx);
        assert.equal(prompt.aborted, false);
        const arrival = announceFull(f.pi.api('full'), appsFamily);
        await Promise.all([arrival.session.stopped, pending]);
        assert.equal(prompt.aborted, true);
    } finally { await f.pi.stop(); }
});

test('activating the full extension during service also renegotiates the personal server', async t => {
    hostEntry(t);
    const f = fixture(t), router = protectBundleCatalog(getPackageDir(), VERSION);
    f.add('alpha','1.0.0',{},() => router);
    await f.pi.start();
    const a = f.connection('alpha').owner, b = f.connection('b','global').owner;
    let personalCapability;
    b.reconnect = async () => { personalCapability = router.capabilities(b).extensions[key]; };
    try {
        assert.ok(router.capabilities(a).extensions[key]);
        assert.deepEqual(router.capabilities(b), {});
        apps(f.pi.api('full'));
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(f.visible('alpha'), []);
        assert.deepEqual(f.visible('full'), ['open_mcp_app']);
        assert.deepEqual(personalCapability, {mimeTypes:['text/html;profile=mcp-app']});
        assert.deepEqual(router.catalog(b,b.client,tools), [tools[0]]);
    } finally { a.closed = b.closed = true; await f.pi.stop(); }
});

test('the result picker preserves both parallel calls and never silently substitutes another result', async t => {
    const f = fixture(t);
    f.add('alpha');
    const a = f.connection('alpha');
    let calls = 0, inspected = 0, first;
    a.client.callTool = async () => ({content:[], structuredContent:{value:++calls}});
    f.pi.ctx.ui.confirm = async () => { inspected++; return false; };
    await f.pi.start();
    try {
        a.catalog();
        await Promise.all([a.call(), a.call()]);
        f.pi.ctx.ui.select = async (_title, labels) => {
            assert.equal(labels.length, 2);
            first = labels[1].split(' ')[0];
            assert.notEqual(first, labels[0].split(' ')[0]);
            return labels[1];
        };
        const open = result => f.pi.registrations.get('alpha')[0].execute('id', {result}, undefined, undefined, f.pi.ctx);
        await open();
        assert.match(first, /^[0-9a-f]{8}$/);
        await open('unknown');
        assert.equal(inspected, 1);
        await open(first);
        assert.equal(inspected, 2);
        await f.pi.fire('input', {text:'apps_alpha_open_mcp_app ' + first,source:'interactive'});
        assert.equal(inspected, 3);
        assert.equal(calls, 2);
        a.owner.closed = true;
        await open(first);
        assert.equal(inspected, 3);
    } finally { await f.pi.stop(); }
});

test('a completed task can open its original app only for a matching owner and resource', async t => {
    const f = fixture(t);
    const {api} = f.add('alpha');
    const a = f.connection('alpha');
    a.client.callTool = () => assert.fail('the task must never run a second time');
    await f.pi.start();
    try {
        a.catalog();
        const {createHash} = await import('node:crypto');
        const id = createHash('sha256').update('alpha\0' + realpathSync(join(f.root,'alpha'))).digest('hex');
        const offer = {session:f.pi.ctx.sessionManager.getSessionId(), server:'alpha', tool:'view', owner:id,
            matches:config => config.command === 'fixture', uri:'ui://demo/view', args:{}, result:{content:[]}};
        for (const invalid of [{owner:'unrelated'}, {session:'other'}, {uri:'ui://changed'}, {matches:()=>false}]) {
            const wrong = {...offer,...invalid};
            api.events.emit('agentpolyfill.pi.task-view.v1', wrong);
            assert.equal(wrong.view?.(wrong), undefined);
        }
        api.events.emit('agentpolyfill.pi.task-view.v1', offer);
        const command = offer.view?.(offer);
        assert.match(command, /^apps_alpha_open_mcp_app [a-f0-9]{8}$/);
        let seen = false;
        f.pi.ctx.ui.confirm = async () => { seen = true; return false; };
        await f.pi.fire('input', {text:command,source:'interactive'});
        assert.ok(seen);
    } finally { await f.pi.stop(); }
});
