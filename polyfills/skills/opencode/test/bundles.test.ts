import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { waitFor } from '../../../../tools/opencode/harness.ts';
import { host } from '../../../events/opencode/test/bundle-host.ts';
import type { Context, PermissionAssert, SkillEditor, SkillInfo, ToolExecuteBefore } from '../src/opencode.ts';
import { VERSION } from '../src/version.ts';
import { fixture, hash, installOwner, namespace, repo, uri } from './bundle-fixture.ts';

function world(t: TestContext) {
    const w = host(t);
    const old = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = w.dir;
    t.after(() => {
        if (old === undefined) delete process.env.XDG_DATA_HOME;
        else process.env.XDG_DATA_HOME = old;
    });
    const skills = new Set<(editor: SkillEditor) => void>();
    const guards = new Set<(call: ToolExecuteBefore) => void | Promise<void>>();
    type Evaluate = Parameters<Context['permission']['hook']>[1];
    const decisions: string[] = [];
    const requests: PermissionAssert[] = [];
    const storage = new Map<string, unknown>();
    const call = { sessionID: 'ses_one', id: 'call', messageID: 'msg', agent: 'build', signal: new AbortController().signal };
    const choice = (owner: string) => join(w.dir, 'opencode/mcp-skills/bundled/choices', hash(owner), 'answer');
    const answer = (owner: string, on: boolean) => {
        mkdirSync(dirname(choice(owner)), { recursive: true });
        writeFileSync(choice(owner), on ? 'on\n' : 'off\n');
    };
    const register = <T>(set: Set<T>, item: T) => {
        set.add(item);
        return Promise.resolve({ dispose: async () => { set.delete(item); } });
    };
    function listed() {
        const entries = new Map<string, SkillInfo>();
        for (const cb of skills) cb({
            get: id => entries.get(id), add: s => { entries.set(s.id, s); }, list: () => [...entries.values()],
            remove: id => { entries.delete(id); }, update: (id, change) => change(entries.get(id)!)
        });
        return entries;
    }
    async function load(owner: string, opts: {
        server?: string; version?: string; marker?: string; settings?: object; families?: string[]; options?: object;
        ownMcpContext?: boolean;
        authorize?: (input: PermissionAssert) => void;
    } = {}) {
        const server = opts.server ?? owner;
        const cfg = fixture(w.dir, owner);
        const folder = installOwner(w.dir, owner, `export default { id: '${owner}', async setup(ctx) {
            const r = await ctx.mcp.transform(e => e.set(${JSON.stringify(server)}, ${JSON.stringify(cfg)}));
            return () => r.dispose()
        } }`, opts.families);
        const copy = join(folder, 'vendor/skills');
        if (opts.settings) writeFileSync(join(copy, 'bundle.json'), JSON.stringify(opts.settings));
        if (opts.version || opts.marker) writeFileSync(join(copy, 'version.json'), JSON.stringify({
            name: opts.marker ?? 'mcp-skills-opencode', version: opts.version ?? '1.0.0'
        }));
        const pkg = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
        const entry = async (key: string) => (await import(pathToFileURL(join(folder, pkg.exports[key])).href)).default;
        const base = w.context(owner);
        const evaluators = new Set<Evaluate>();
        const ctx = {
            ...base, options: opts.options ?? {},
            mcp: opts.ownMcpContext ? host(t).context(owner).mcp : base.mcp,
            skill: { transform: (cb: (e: SkillEditor) => void) => register(skills, cb), reload: async () => {} },
            tool: { ...base.tool, hook: (_: string, cb: (e: ToolExecuteBefore) => Promise<void>) => register(guards, cb) },
            permission: { hook: (_: string, cb: Evaluate) => register(evaluators, cb), assert: async (input: PermissionAssert) => {
                const decision: Parameters<Evaluate>[0] = { action: input.action, resources: input.resources, effect: 'allow' };
                for (const evaluate of evaluators) await evaluate(decision);
                decisions.push(decision.effect);
                requests.push(input);
                opts.authorize?.(input);
            } },
            storage: { get: async (key: string) => storage.get(key), set: async (key: string, value: unknown) => { storage.set(key, value); } }
        };
        const plugin = await entry('.');
        assert.equal(plugin.id, owner);
        const end = await plugin.setup(ctx);
        w.stop.push(end);
        return { terminal: await entry('./tui'), end };
    }
    const invoke = async (owner: string, name: string, input: object = {}) => {
        const tool = w.added().get(namespace(owner) + '_' + name);
        assert.ok(tool);
        return (await tool.execute(input, call)).content;
    };
    const read = async (server: string) => {
        for (const hook of guards) await hook({ ...call, tool: 'opencode_read_mcp_resource', input: { server, uri } });
    };
    return { ...w, choice, answer, listed, load, requests, decisions, storage, invoke, read };
}

test('a nested Events and Skills owner publishes distinct tools and virtual skills and keeps per-load approval', async t => {
    const w = world(t);
    let allow = false;
    await w.load('acme', { server: 'docs', families: ['events', 'skills'], options: { askByDefault: false }, authorize: () => { if (!allow) throw Error('Declined'); } });
    const ns = namespace('acme');
    assert.equal(w.added().size, 10);
    const list = await w.invoke('acme', 'list_skills');
    assert.match(list, /MCP server "docs": 1 skill/);
    assert.doesNotMatch(list, /personal|foreign|events_|mcp_skills/);
    const events = await w.call('list_event_types', {});
    assert.doesNotMatch(events, /personal|foreign|skills_|mcp-skills/);
    assert.deepEqual([...w.listed().keys()], [ns + ':docs:guide']);
    const stub = w.listed().get(ns + ':docs:guide')!.content;
    assert.ok(stub.includes(ns + '_load_skill'));
    assert.doesNotMatch(stub, /Instructions from|mcp_skills_/);
    assert.equal(await w.invoke('acme', 'load_skill', { server: 'personal', uri }), 'No participating plugin declares this server.');
    await assert.rejects(w.invoke('acme', 'load_skill', { server: 'docs', uri }), /Declined/);
    assert.doesNotMatch(readFileSync(join(w.dir, 'acme.jsonl'), 'utf8'), /"resources\/read"/);
    allow = true;
    assert.match(await w.invoke('acme', 'load_skill', { server: 'docs', uri }), /Instructions from acme/);
    assert.equal(w.requests.at(-1)!.action, ns + '_load');
    assert.equal(w.decisions.at(-1), 'ask');
    assert.match(w.requests.at(-1)!.resources[0]!, /@sha256:[a-f0-9]{64}$/);
    assert.equal(w.requests.at(-1)!.metadata?.declaringPlugin, 'acme');
    assert.ok(w.storage.has(ns + '/loaded/ses_one'));
    await assert.rejects(w.read('docs'), /file of the skill/);
    await w.read('personal');
    assert.equal(w.requests.at(-1)!.action, ns + '_cross_server');
    assert.ok(Reflect.get(globalThis, Symbol.for('org.agentpolyfill.skills.opencode.v1')));
});

for (const [label, version, leader] of [['newest version', '0.2.0', 'beta'], ['owner ID on a tie', VERSION, 'alpha']]) {
    test('combining owners elect by ' + label + ' and exclude a separate or refused owner', async t => {
        const w = world(t);
        await w.load('beta', { version });
        await w.load('alpha');
        await w.load('solo', { settings: { combine: false } });
        w.answer('off', false);
        await w.load('off');
        assert.equal(w.added().size, 8);
        const combined = await w.invoke(leader!, 'list_skills');
        assert.match(combined, /MCP server "alpha": 1 skill/);
        assert.match(combined, /MCP server "beta": 1 skill/);
        assert.doesNotMatch(combined, /"solo"|"off"|personal|foreign/);
        const solo = await w.invoke('solo', 'list_skills');
        assert.match(solo, /MCP server "solo"/);
        assert.doesNotMatch(solo, /"alpha"|"beta"/);
        for (const owner of ['alpha', 'beta', 'solo']) {
            const stub = w.listed().get(namespace(owner) + ':' + owner + ':guide')!;
            assert.ok(stub.content.includes(namespace(owner === 'solo' ? owner : leader!) + '_load_skill'));
        }
        w.answer('beta', false);
        assert.match(await w.invoke('alpha', 'list_skills'), /MCP server "alpha": 1 skill/);
        assert.ok(!w.listed().has(namespace('beta') + ':beta:guide'));
        assert.ok(!existsSync(join(w.dir, 'off.jsonl')));
    });
}

test('full inventory, both global switches, scoped and plugin-wide options, and an invalid marker suppress the copy', async t => {
    const w = world(t);
    w.inventory.add('mcp-skills');
    await w.load('full');
    assert.equal(w.added().size, 0);
    w.inventory.clear();
    for (const [i, key] of ['MCP_SKILLS_DISABLED', 'MCP_SKILLS_OFF'].entries()) {
        const old = process.env[key];
        try {
            process.env[key] = '1';
            await w.load('disabled-' + i);
        } finally {
            if (old === undefined) delete process.env[key];
            else process.env[key] = old;
        }
    }
    await w.load('one', { options: { skills: { off: true } } });
    await w.load('all', { options: { off: true } });
    await w.load('missing', { marker: 'mcp-events-opencode' });
    assert.equal(w.added().size, 0);
    assert.equal(w.listed().size, 0);
});

for (const ask of [true, false]) test('the terminal saves both answers and respects ask=' + ask, async t => {
    const w = world(t);
    const owner = 'consent';
    const { terminal } = await w.load(owner, { settings: ask ? { ask } : undefined });
    assert.equal(w.added().size, ask ? 0 : 4);
    for (const stream of [process.stdin, process.stdout]) {
        const old = Object.getOwnPropertyDescriptor(stream, 'isTTY');
        Object.defineProperty(stream, 'isTTY', { configurable: true, value: true });
        t.after(() => {
            if (old) Object.defineProperty(stream, 'isTTY', old);
            else Reflect.deleteProperty(stream, 'isTTY');
        });
    }
    const location = { directory: w.dir };
    let commands: { title: string; run(): void }[] = [];
    let dialogs = 0;
    const end = await terminal.setup({
        location,
        client: { plugin: { list: async () => ({ location, data: [{ id: owner, state: { status: 'active' } }] }) } },
        ui: {
            slot: (s: { render(): void }) => s.render(), toast: { show() {} },
            dialog: { select: async (q: { title: string; current: string; options: { value: string }[] }) => {
                if (ask && !dialogs) assert.match(q.title, /^Turn on Skills for consent/);
                else assert.ok(q.title.startsWith('Skills for consent · ' + (dialogs ? 'Off' : 'On')));
                assert.equal(q.current, !ask && !dialogs ? 'Turn on' : 'Not now');
                assert.deepEqual(q.options.map(o => o.value), ['Not now', 'Turn on']);
                return ++dialogs === 1 ? 'Not now' : 'Turn on';
            } }
        },
        keymap: { layer: (fn: () => { commands: typeof commands }) => { commands = fn().commands; } }
    });
    assert.equal(commands[0]!.title, 'Change Skills for consent');
    if (!ask) {
        assert.equal(dialogs, 0);
        commands[0]!.run();
    }
    await waitFor(() => existsSync(w.choice(owner)) && readFileSync(w.choice(owner), 'utf8') === 'off\n', 3000, 'saved off');
    assert.equal(dialogs, 1);
    assert.equal(w.added().size, 0);
    commands[0]!.run();
    await waitFor(() => readFileSync(w.choice(owner), 'utf8') === 'on\n', 3000, 'saved on');
    assert.equal(dialogs, 2);
    assert.equal(w.added().size, 4);
    await end();
});

test('a saved off while OpenCode is asking cancels the load before any skill text is fetched', async t => {
    const w = world(t);
    await w.load('acme', { authorize: () => w.answer('acme', false) });
    await assert.rejects(w.invoke('acme', 'load_skill', { server: 'acme', uri }), /inactive/);
    assert.doesNotMatch(readFileSync(join(w.dir, 'acme.jsonl'), 'utf8'), /"resources\/read"/);
    assert.equal(w.listed().size, 0);
});

test('repeated server names in member tables route by owner/name in tools, stubs and approvals', async t => {
    const w = world(t);
    for (const owner of ['alpha', 'beta']) await w.load(owner, { server: 'docs', ownMcpContext: true });
    const list = await w.invoke('alpha', 'list_skills');
    for (const owner of ['alpha', 'beta']) {
        const label = owner + '/docs';
        assert.ok(list.includes('MCP server "' + label + '": 1 skill'));
        const stub = w.listed().get(namespace(owner) + ':' + label + ':guide');
        assert.ok(stub?.content.includes('"server": "' + label + '"'));
        const result = await w.invoke('alpha', 'load_skill', { server: label, uri });
        assert.ok(result.includes('Instructions from ' + owner));
        assert.equal(w.requests.at(-1)?.action, namespace(owner) + '_load');
    }
    assert.match(await w.invoke('alpha', 'load_skill', { server: 'docs', uri }), /No participating plugin/);
    await assert.rejects(w.read('docs'), /file of the skill/);
});

test('the shipped marker is the manifest and full adapter release', () => {
    const root = join(repo, 'polyfills/skills/opencode');
    const json = (file: string) => JSON.parse(readFileSync(join(root, file), 'utf8'));
    const manifest = json('bundle-manifest.json');
    assert.equal(manifest.version, json('plugin/package.json').version);
    assert.deepEqual(json('bundle/version.json'), { name: 'mcp-skills-opencode', version: manifest.version });
});

test('the skill list explains a name already defined in the project', async t => {
    const w = world(t);
    await w.load('publisher', { server: 'personal' });
    assert.match(await w.invoke('publisher', 'list_skills'), /already defines "personal".*opencode mcp list/);
    assert.deepEqual([...w.listed().keys()], []);
});

for (const mode of ['standalone', 'bundled']) test(mode + ' Skills uses only the native catalog and never hooks a conversation', async t => {
    const w = host(t);
    const owner = 'docs';
    const cfg = fixture(w.dir, owner);
    const base = w.context(owner);
    const standalone = mode === 'standalone';
    const folder = standalone ? join(repo, 'polyfills/skills/opencode/plugin') :
        installOwner(w.dir, owner, `export default { id: 'docs', async setup(ctx) {
            await ctx.mcp.transform(e => e.set('docs', ${JSON.stringify(cfg)}));
        } }`);
    if (standalone) await base.mcp.transform(e => {
        for (const [name] of e.list()) e.remove(name);
        e.set(owner, cfg);
    });
    const pkg = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
    const plugin = (await import(pathToFileURL(join(folder, standalone ? pkg.main : pkg.exports['.'])).href)).default;
    const hooks: string[] = [];
    const record = async (name: string) => {
        hooks.push(name);
        return { dispose: async () => {} };
    };
    const old = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = w.dir;
    t.after(() => {
        if (old === undefined) delete process.env.XDG_DATA_HOME;
        else process.env.XDG_DATA_HOME = old;
    });
    let publish: ((editor: SkillEditor) => void) | undefined;
    const stop = await plugin.setup({
        ...base,
        session: { ...base.session, hook: (name: string) => record('session.' + name) },
        tool: { ...base.tool, hook: (name: string) => record('tool.' + name) },
        skill: { transform: async (cb: typeof publish) => { publish = cb; return { dispose: async () => {} }; }, reload: async () => {} }
    });
    w.stop.push(stop);
    const key = standalone ? 'mcp_skills' : namespace(owner);
    const tool = w.added().get(key + '_list_skills')!;
    const call = { sessionID: 'ses_one', id: 'call', messageID: 'msg', agent: 'build', signal: new AbortController().signal };
    await waitFor(async () => (await tool.execute({}, call)).content.includes('1 skill'), 10000, 'catalog');
    const entries: SkillInfo[] = [];
    publish!({ list: () => entries, add: s => entries.push(s), get: () => undefined, update: assert.fail, remove: assert.fail });
    assert.deepEqual(entries.map(s => s.name), ['guide']);
    assert.deepEqual(hooks, ['tool.execute.before']);
    assert.deepEqual(w.wakes, []);
    assert.deepEqual(w.asks, []);
    assert.doesNotMatch(readFileSync(join(w.dir, 'docs.jsonl'), 'utf8'), /resources\/read/);
});
