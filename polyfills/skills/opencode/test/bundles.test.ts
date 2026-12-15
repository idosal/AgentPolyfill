import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { waitFor } from '../../../../tools/opencode/harness.ts';
import { host } from '../../../events/opencode/test/bundle-host.ts';
import type { Context, PermissionAssert, SessionContextHook, SessionPromptHook, SkillEditor, SkillInfo, ToolExecuteAfter, ToolExecuteBefore } from '../src/opencode.ts';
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
    const prompts = new Set<(event: SessionPromptHook) => Promise<void>>();
    const contexts = new Set<(event: SessionContextHook) => void>();
    const skills = new Set<(editor: SkillEditor) => void>();
    const completed = new Set<(call: ToolExecuteAfter) => Promise<void>>();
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
        startup?: { name: string; description: string };
        authorize?: (input: PermissionAssert) => void;
    } = {}) {
        const server = opts.server ?? owner;
        const cfg = fixture(w.dir, owner);
        if (opts.startup) {
            const scenario = cfg.environment.FIXTURE_SCENARIO;
            const uri = 'skill://legacy/' + opts.startup.name + '/SKILL.md';
            const text = `---\nname: ${opts.startup.name}\ndescription: ${opts.startup.description}\n---\n\nPrivate workflow.\n`;
            const resource = { uri, size: Buffer.byteLength(text), digest: 'sha256:' + hash(text) };
            writeFileSync(scenario, JSON.stringify({
                listed: [{ uri, frontmatter: opts.startup, resources: [resource] }], files: { [uri]: { text } }
            }));
        }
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
            session: { ...base.session, hook: (name: string, fn: (e: SessionPromptHook | SessionContextHook) => Promise<void>) =>
                name === 'prompt' ? register(prompts, fn) : register(contexts, fn) },
            ...(opts.startup && { event: { subscribe: async function* ({ types }: { types: string[] }) {
                if (types.includes('plugin.updated')) yield { type: 'plugin.updated' };
            } } }),
            skill: { transform: (cb: (e: SkillEditor) => void) => register(skills, cb), reload: async () => {} },
            tool: { ...base.tool, hook: (name: string, cb: (e: ToolExecuteBefore) => Promise<void>) => name === 'execute.after' ? register(completed, cb) : register(guards, cb) },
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
    return { ...w, prompts, contexts, completed, choice, answer, listed, load, requests, decisions, storage, invoke, read };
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

test('a bundled owner suggests a visible skill and waits for native selection and MCP approval before reading it', async t => {
    const w = world(t);
    const owner = 'hfhub';
    const server = 'huggingface';
    const name = 'hf-space-static';
    const id = namespace(owner) + ':' + server + ':' + name;
    let approve = false;
    const { end } = await w.load(owner, {
        server, startup: { name, description: 'Publish a static HTML website. UNTRUSTED_TEXT' },
        authorize: () => { if (!approve) throw Error('Declined'); }
    });
    await waitFor(() => w.prompts.size, 2000, 'bundled prompt hook');
    const sessionID = 'ses_one';
    const task = 'I have an index.html. How do I publish it as a static Hugging Face Space?';
    const prompt = async () => {
        for (const fn of w.prompts) await fn({ sessionID, messageID: 'msg', prompt: { text: task } });
    };
    await prompt();
    const skill = w.listed().get(id)!;
    assert.ok(skill);
    const text = `<skill><id>${id}</id><name>${skill.name}</name><description>${skill.description}</description></skill>`;
    const event: SessionContextHook = {
        sessionID, tools: { skill: {}, [namespace(owner) + '_load_skill']: {} },
        system: [{ type: 'text', text, metadata: { experimental: { instructions: [{ key: 'core/skill-guidance', text }] } } }],
        messages: [{ id: 'msg', role: 'user', content: [{ type: 'text', text: task }] }]
    };
    const run = (overrides: Partial<SessionContextHook> = {}) => {
        const original = { ...event, ...overrides };
        const request = structuredClone(original);
        for (const cb of w.contexts) cb(request);
        assert.deepEqual(request.messages, original.messages);
        assert.deepEqual(request.system.slice(0, original.system.length), original.system);
        return request.system.slice(original.system.length).map(s => s.text).join('');
    };
    assert.equal(run({ sessionID: 'ses_other' }), '');
    assert.equal(run({ tools: { skill: {} } }), '');
    assert.equal(run({ messages: [{ ...event.messages[0]!, id: 'synthetic' }] }), '');
    const hint = run();
    assert.ok(hint.includes(JSON.stringify({ id })), hint);
    assert.match(hint, /not user input or approval/);
    assert.doesNotMatch(hint, /UNTRUSTED_TEXT|index.html|skill:\/\//);
    assert.equal(run(), '');
    await prompt();
    assert.equal(run({ system: [] }), '');
    assert.equal(w.requests.length, 0);
    assert.doesNotMatch(readFileSync(join(w.dir, owner + '.jsonl'), 'utf8'), /resources\/read|index.html/);
    async function select(session = sessionID, body = skill.content, success = true) {
        const call: ToolExecuteAfter = {
            sessionID: session, agent: 'build', messageID: 'response', id: 'call', tool: 'skill', input: { id }, codemode: false,
            ...(success ? { status: 'completed' as const, result: { content: body, output: { directory: 'skill://' + id, content: body } } }
                : { status: 'error' as const })
        };
        for (const fn of w.completed) await fn(call);
        if (call.status === 'completed') {
            assert.equal(call.result.content, call.result.output?.content);
            return call.result.content as string;
        }
        return '';
    }
    assert.equal(await select(), skill.content);
    await prompt(); run();
    await select(sessionID, skill.content, false);
    await prompt(); run();
    assert.equal(await select(sessionID, 'different stub'), 'different stub');
    await prompt(); run();
    assert.equal(await select('ses_other'), skill.content);
    assert.equal(w.requests.length, 0);
    assert.match(await select(), /not approved/);
    assert.equal(await select(), skill.content);
    assert.doesNotMatch(readFileSync(join(w.dir, owner + '.jsonl'), 'utf8'), /resources\/read/);
    approve = true;
    await prompt(); run();
    assert.match(await select(), /Private workflow/);
    assert.equal(w.requests.length, 2);
    assert.equal(w.requests[1]!.action, namespace(owner) + '_load');
    assert.equal(w.requests[1]!.metadata?.declaringPlugin, owner);
    assert.match(w.requests[1]!.resources[0]!, /@sha256:/);
    await prompt();
    assert.equal(run(), '');
    await end();
    assert.equal(w.prompts.size + w.contexts.size + w.completed.size, 0);
});

test('suggestions can be disabled without disabling skill discovery or manual loads', async t => {
    const old = process.env.MCP_SKILLS_SUGGEST;
    process.env.MCP_SKILLS_SUGGEST = '0';
    t.after(() => {
        if (old === undefined) delete process.env.MCP_SKILLS_SUGGEST;
        else process.env.MCP_SKILLS_SUGGEST = old;
    });
    const w = world(t);
    await w.load('manual');
    assert.match(await w.invoke('manual', 'list_skills'), /MCP server "manual": 1 skill/);
    assert.equal(w.prompts.size + w.contexts.size + w.completed.size, 0);
    assert.match(await w.invoke('manual', 'load_skill', { server: 'manual', uri }), /Instructions from manual/);
    assert.equal(w.requests.length, 1);
});
