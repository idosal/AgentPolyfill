import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { announceFull, defineFamily, registerPiBundle, type OwnerScope, type PiBundleOptions } from '../src/bundle-kit/index.ts';
import { joinBundle } from '../src/bundled.ts';
import * as piConfig from '../src/pi-config.ts';
import fullEvents from '../src/index.ts';
import { EventsConnection } from '../../core/src/events-client.ts';
import { deferred, owner, runtime, setEnv, setup } from './bundle-fixture.ts';

const files = defineFamily({
    id: 'files', key: 'files', label: 'Files', full: 'mcp-files', off: 'MCP_FILES_OFF', offAliases: ['MCP_FILES_DISABLED'],
    marker: 'mcp-files-pi', askDefault: true,
    names: { copy: 'vendor/files', choices: 'mcp-files-choices', state: 'mcp-files/bundled' },
});

function filesCopy(root: string, name: string, version = '1.0.0', settings: object = { ask: false }) {
    const pkg = join(root, name);
    const manifestFile = join(pkg, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
    const relative = './' + files.names.copy + '/bundled.js';
    manifest.pi.extensions.push(relative);
    writeFileSync(manifestFile, JSON.stringify(manifest));
    const entry = join(pkg, relative);
    mkdirSync(dirname(entry), { recursive: true });
    writeFileSync(entry, '');
    writeFileSync(join(dirname(entry), 'version.json'), JSON.stringify({ name: files.marker, version }));
    writeFileSync(join(dirname(entry), 'bundle.json'), JSON.stringify(settings));
    return entry;
}

function filesRuntime() {
    const groups: (readonly OwnerScope[])[] = [];
    let stops = 0;
    const options: PiBundleOptions = {
        family: files, piConfig, toolNames: ['list_files'],
        serve(owners) {
            groups.push(owners);
            for (const scope of owners) mkdirSync(scope.stateFolder, { recursive: true });
            return {
                tools: [{ name: 'list_files', label: 'Files', description: 'List files', parameters: { type: 'object' } as never,
                    async execute() { return { content: [{ type: 'text', text: owners.map(o => o.name).join(', ') }], details: {} }; } }],
                stop() { stops++; },
            };
        },
    };
    return { options, groups, stops: () => stops };
}

test('Files discovers its declared copy and checks its own version marker', async t => {
    const root = setup(t);
    owner(root, 'alpha');
    const pkg = join(root, 'alpha'), entry = filesCopy(root, 'alpha');
    const marker = join(dirname(entry), 'version.json');
    for (const name of ['mcp-events-pi', files.marker]) {
        writeFileSync(marker, JSON.stringify({ name, version: '9.0.0' }));
        const r = runtime(root), file = filesRuntime();
        registerPiBundle(r.api('files'), pkg, file.options);
        await r.start();
        assert.equal(file.groups.length, name === files.marker ? 1 : 0);
        await r.stop();
    }
    const manifest = join(pkg, 'package.json');
    writeFileSync(manifest, JSON.stringify({ name: 'alpha', pi: { extensions: ['./server.js'] } }));
    const r = runtime(root), file = filesRuntime();
    registerPiBundle(r.api('files'), entry, file.options);
    await r.start();
    assert.deepEqual(file.groups, []);
    await r.stop();
});

for (const [alpha, beta, winner] of [['1.2.0', '1.10.0', 'beta'], ['2.0.0', '2.0.0', 'alpha']] as const) {
    test('Files elects ' + winner + ' for ' + alpha + ' and ' + beta + ' and keeps a separate copy alone', async t => {
        const root = setup(t), r = runtime(root);
        const copies = new Map<string, ReturnType<typeof filesRuntime>>();
        for (const [name, version] of [['beta', beta], ['gamma', '3.0.0'], ['alpha', alpha]]) {
            owner(root, name);
            const entry = filesCopy(root, name, version, { ask: false, combine: name !== 'gamma' });
            const file = filesRuntime();
            copies.set(name, file);
            r.seen.set(name, [{ name, extensionPath: join(root, name, 'server.js'), config: { command: name } }]);
            registerPiBundle(r.api(name), entry, file.options);
        }
        await r.start();
        const expected = winner === 'alpha' ? ['alpha', 'beta'] : ['beta', 'alpha'];
        for (const [name, file] of copies) {
            const group = name === 'gamma' ? ['gamma'] : expected;
            if (name === 'gamma' || name === winner) {
                assert.deepEqual(file.groups[0]?.map(o => o.name), group);
                for (const scope of file.groups[0]!) assert.deepEqual(Object.keys(scope.table.servers), [scope.name]);
                assert.deepEqual(r.registrations.get(name)?.map(t => t.name), ['files_' + name + '_list_files']);
            } else assert.deepEqual(file.groups, []);
        }
        await r.stop();
    });
}

test('Events and Files serve the same owner and each excludes both copy extensions and shadowed registrations', async t => {
    const root = setup(t), r = runtime(root);
    const events = owner(root, 'alpha'), entry = filesCopy(root, 'alpha');
    writeFileSync(join(root, 'mcp.json'), JSON.stringify({ mcpServers: { shadowed: { command: 'personal' } } }));
    const file = filesRuntime();
    registerPiBundle(r.api('files'), entry, file.options);
    joinBundle(r.api('events'), events, '1.0.0');
    const server = join(root, 'alpha', 'server.js');
    const rows = [['tickets', server], ['shadowed', server], ['eventsCopy', events], ['filesCopy', entry]].map(([name, extensionPath]) =>
        ({ name, extensionPath, config: { command: 'fixture' } }));
    for (const label of ['events', 'files']) r.seen.set(label, rows);
    t.mock.method(EventsConnection.prototype, 'connect', async () => { throw Error('fixture is offline'); });
    await r.start();
    try {
        const scope = file.groups[0]![0]!;
        assert.deepEqual(Object.keys(scope.table.servers), ['tickets']);
        assert.deepEqual(scope.table.skipped, Object.create(null));
        assert.equal(scope.root, realpathSync(join(root, 'alpha')));
        assert.equal(scope.copyFolder, realpathSync(dirname(entry)));
        assert.equal(scope.stateFolder, join(root, 'mcp-files', 'bundled', scope.id));
        assert.ok(existsSync(scope.stateFolder));
        assert.ok(existsSync(join(root, 'mcp-events', 'bundled', scope.id, 'mcp-events.log')));
        const catalog = r.registrations.get('events')!.find(tool => tool.name.endsWith('_list_event_types'))!;
        const text = (await catalog.execute('id', {}, undefined, undefined, r.ctx)).content[0].text;
        assert.match(text, /tickets/);
        assert.doesNotMatch(text, /shadowed|eventsCopy|filesCopy/);
        await r.fire('mcp_servers_change', { servers: rows.slice(1) });
        assert.deepEqual(Object.keys(file.groups.at(-1)![0]!.table.servers), []);
        assert.equal(file.stops(), 1);
        await fullEvents(r.api('full-events'));
        assert.equal(file.stops(), 1);
        assert.equal(r.registrations.get('files')![0]!.exposure, undefined);
    } finally { await r.stop(); }
    assert.equal(file.stops(), 2);
});

test('only the Files full extension suppresses Files, by announcement or by a tool from its package', async t => {
    const root = setup(t);
    owner(root, 'alpha');
    const entry = filesCopy(root, 'alpha');
    for (const name of [files.full, 'mcp-events']) owner(root, name);
    for (const mode of ['announcement', 'mcp-files', 'mcp-events']) {
        const file = filesRuntime(), r = runtime(root), api = r.api('files');
        if (mode === 'announcement') announceFull(r.api('full'), files);
        else t.mock.method(api, 'getAllTools', () => [{ name: 'list_files', sourceInfo: { path: join(root, mode, 'server.js') } }] as ReturnType<ExtensionAPI['getAllTools']>);
        registerPiBundle(api, entry, file.options);
        await r.start();
        assert.equal(file.groups.length, mode === 'mcp-events' ? 1 : 0);
        await r.stop();
    }
});

test('full Files hides and drains only Files when it arrives during service', async t => {
    const root = setup(t), r = runtime(root);
    const events = owner(root, 'alpha'), entry = filesCopy(root, 'alpha');
    joinBundle(r.api('events'), events, '1.0.0');
    const file = filesRuntime(), stopped = deferred<void>();
    const serve = file.options.serve;
    registerPiBundle(r.api('files'), entry, { ...file.options, serve(...args) { return { ...serve(...args), stop: () => stopped.promise }; } });
    await r.start();
    const tool = r.registrations.get('files')![0]!;
    const { session } = announceFull(r.api('full'), files);
    assert.ok(session);
    assert.equal(r.registrations.get('files')![0]!.exposure, 'hidden');
    assert.ok((await tool.execute('stale', {}, undefined, undefined, r.ctx)).isError);
    assert.ok(r.registrations.get('events')!.every(tool => tool.exposure !== 'hidden'));
    stopped.resolve();
    await session.stopped;
    await r.stop();
});

for (const variable of [files.off, ...files.offAliases!, 'MCP_EVENTS_OFF']) {
    test(variable + ' disables only its own copy', async t => {
        const root = setup(t), r = runtime(root), file = filesRuntime();
        const events = owner(root, 'alpha'), entry = filesCopy(root, 'alpha');
        setEnv(t, variable, '1');
        joinBundle(r.api('events'), events, '1.0.0');
        registerPiBundle(r.api('files'), entry, file.options);
        await r.start();
        assert.equal(r.registrations.get('events')!.length, variable === 'MCP_EVENTS_OFF' ? 0 : 6);
        assert.equal(file.groups.length, variable === 'MCP_EVENTS_OFF' ? 1 : 0);
        await r.stop();
    });
}

test('the families hold separate dialog claims, remember opposite answers and change them independently', async t => {
    const root = setup(t), r = runtime(root);
    const events = owner(root, 'alpha', { ask: true }), entry = filesCopy(root, 'alpha', '1.0.0', {});
    const filesAnswer = deferred<string>(), eventsAnswer = deferred<string>();
    const register = (host: ReturnType<typeof runtime>) => {
        joinBundle(host.api('events'), events, '1.0.0');
        registerPiBundle(host.api('files'), entry, filesRuntime().options);
    };
    r.ctx.ui.select = (title, options) => {
        r.questions.push({ title, options });
        return title.startsWith('Turn on Files') ? filesAnswer.promise : eventsAnswer.promise;
    };
    register(r);
    await r.start();
    assert.equal(r.questions.length, 1);
    const first = r.questions[0]!.title.startsWith('Turn on Files') ? 'files' : 'events';
    const second = first === 'events' ? 'files' : 'events';
    const folder = (key: string) => join(root, 'mcp-' + key + '-choices');
    const choice = (key: string) => join(folder(key), readdirSync(folder(key))[0]!, 'choice');
    assert.match(readdirSync(dirname(choice(first))).join(','), /^asking-\d+-/);
    assert.equal(existsSync(folder(second)), false);
    const reply = (key: string) => key === 'files' ? filesAnswer.resolve('Not now') : eventsAnswer.resolve('Turn on');
    reply(first);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(r.questions.length, 2);
    assert.deepEqual(r.questions.find(q => q.title.startsWith('Turn on Files')), {
        title: 'Turn on Files for alpha? To change this later, type "files preference alpha".', options: ['Not now', 'Turn on'],
    });
    const choices = ['events', 'files'].map(choice);
    reply(second);
    // Each input handler serializes changes behind its first dialog. Dismiss both changes.
    r.ctx.ui.select = async () => undefined;
    for (const key of ['events', 'files']) await r.fire('input', { source: 'rpc', text: key + ' preference alpha' });
    assert.deepEqual(choices.map(path => readFileSync(path, 'utf8')), ['on\n', 'off\n']);
    await r.stop();

    writeFileSync(join(dirname(entry), 'bundle.json'), '{"ask":false}');
    const next = runtime(root);
    register(next);
    await next.start();
    assert.equal(next.registrations.get('events')!.length, 6);
    assert.deepEqual(next.registrations.get('files'), []);
    assert.deepEqual(next.questions, []);
    assert.deepEqual(await next.fire('input', { source: 'rpc', text: 'files preference alpha' }), { action: 'handled' });
    assert.equal(next.registrations.get('files')![0]?.name, 'files_alpha_list_files');
    assert.deepEqual(choices.map(path => readFileSync(path, 'utf8')), ['on\n', 'on\n']);
    await next.stop();
});

test('a family can apply its server policy before running any shell-backed value', async t => {
    const root = setup(t), r = runtime(root), file = filesRuntime();
    owner(root, 'alpha');
    const entry = filesCopy(root, 'alpha');
    const config = { command: 'fixture', env: { TOKEN: '!token-command' } };
    r.seen.set('files', [{ name: 'owned', config, extensionPath: join(root, 'alpha', 'server.js') }]);
    registerPiBundle(r.api('files'), entry, file.options);
    await r.start();
    try {
        const scope = file.groups[0]![0]!;
        assert.deepEqual(scope.declared.get('owned'), config);
        assert.deepEqual(Object.keys(scope.table.servers), []);
        assert.match(scope.table.skipped.owned, /could not be resolved/);
    } finally { await r.stop(); }
});

test('Files retires a partially registered group and retries with its own prompt section', async t => {
    const root = setup(t), r = runtime(root), file = filesRuntime();
    owner(root, 'alpha');
    const entry = filesCopy(root, 'alpha');
    const api = r.api('files'), register = api.registerTool;
    const serve = file.options.serve;
    let rejectSecond = true;
    t.mock.method(api, 'registerTool', (tool: Parameters<ExtensionAPI['registerTool']>[0]) => {
        if (rejectSecond && tool.name.endsWith('_second')) throw Error('unavailable');
        register(tool);
    });
    registerPiBundle(api, entry, { ...file.options, serve(...args) {
        const group = serve(...args);
        return { ...group, tools: [...group.tools, { ...group.tools[0]!, name: 'second' }] };
    } });
    await r.start();
    try {
        assert.equal(file.stops(), 1);
        assert.deepEqual(r.registrations.get('files')!.map(tool => tool.exposure), ['hidden']);
        const sections = {};
        await r.fire('before_agent_start', { systemPromptOptions: { sections } });
        assert.deepEqual(sections, { mcp_files_bundled_unavailable: 'Not available: alpha (bundled Files could not start)' });
        rejectSecond = false;
        await r.fire('mcp_servers_change', { servers: [] });
        assert.deepEqual(r.registrations.get('files')!.map(tool => tool.exposure), [undefined, undefined]);
    } finally { await r.stop(); }
});

test('one preference picker scopes changes to a publisher and filters only named servers', async t => {
    const root = setup(t), r = runtime(root), file = filesRuntime();
    const events = owner(root, 'alpha');
    const entry = filesCopy(root, 'alpha', '1.0.0', {skipServers:['other']});
    const rows = ['jobs', 'other'].map(name => ({name, extensionPath:join(root,'alpha/server.js'), config:{command:'unused',enabled:false}}));
    r.seen.set('files', rows);
    registerPiBundle(r.api('files'), entry, file.options);
    joinBundle(r.api('events'), events, '1.0.0');
    await r.start();
    try {
        assert.deepEqual([...file.groups[0]![0]!.declared.keys()], ['jobs']);
        r.ctx.ui.select = async (title, labels) => {
            if (title === 'MCP extensions') {
                assert.deepEqual(labels, ['alpha · Events · On', 'alpha · Files · On']);
                return labels[1];
            }
            assert.match(title, /Files for alpha/);
            return 'Not now';
        };
        const result = await r.fire('input', {text:'polyfill preferences',source:'interactive'});
        assert.equal(result.action, 'handled');
        assert.equal(file.stops(), 1);
    } finally { await r.stop(); }
});
