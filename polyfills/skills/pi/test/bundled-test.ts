import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { owner, runtime, setEnv, setup } from '../../../events/pi/test/bundle-fixture.ts';
import { joinBundle } from '../src/bundled.ts';
import full from '../src/index.ts';
import { bundledStubFolder } from '../src/stubs.ts';
import { toolsForPi } from '../src/surface.ts';
import { Fixture, scenarioOf, skill } from './harness.ts';

const adapter = fileURLToPath(new URL('..', import.meta.url));

function copy(root: string, name = 'alpha', version = '0.1.0', settings?: object) {
    const events = owner(root, name);
    const dir = join(root, name), folder = join(dir, 'vendor/skills');
    const path = join(dir, 'package.json');
    const pkg = JSON.parse(readFileSync(path, 'utf8'));
    pkg.pi.extensions.push('./vendor/skills/bundled.js');
    writeFileSync(path, JSON.stringify(pkg));
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'bundled.js'), '');
    writeFileSync(join(folder, 'version.json'), JSON.stringify({ name: 'mcp-skills-pi', version }));
    if (settings) writeFileSync(join(folder, 'bundle.json'), JSON.stringify(settings));
    return { entry: join(folder, 'bundled.js'), events, server: join(dir, 'server.js') };
}

function fixture(t: TestContext) {
    const guide = skill('field-guide', { 'notes.md': 'Field notes.' });
    const f = new Fixture(scenarioOf([guide]));
    t.after(() => rmSync(f.dir, { recursive: true, force: true }));
    return { f, guide };
}

type Runtime = ReturnType<typeof runtime>;
function tool(r: Runtime, name: string) {
    const found = [...r.registrations.values()].flat().find(t => t.name === name && t.exposure !== 'hidden');
    assert.ok(found, name);
    return (args: object = {}) => found.execute('id', args, undefined, undefined, r.ctx);
}
function stubFolders(root: string) {
    const base = join(root, 'mcp-skills/bundled');
    if (!existsSync(base)) return [];
    return readdirSync(base, { recursive: true, encoding: 'utf8' })
        .filter(name => /(?:^|\/)skills-served-[^/]+$/.test(name)).map(name => join(base, name));
}

test('the installed Skills copy matches the build, marker and full adapter version', t => {
    const out = setup(t);
    execFileSync(process.execPath, [join(adapter, 'build.mjs'), out], { stdio: 'ignore' });
    assert.deepEqual(readFileSync(join(out, 'bundled.js')), readFileSync(join(adapter, 'bundle/bundled.js')));
    const manifest = JSON.parse(readFileSync(join(adapter, 'bundle-manifest.json'), 'utf8'));
    assert.deepEqual(JSON.parse(readFileSync(join(adapter, 'bundle/version.json'), 'utf8')), { name: 'mcp-skills-pi', version: manifest.version });
    assert.equal(manifest.version, JSON.parse(readFileSync(join(adapter, 'extension/package.json'), 'utf8')).version);
    assert.deepEqual(manifest.files.map((f: { to: string }) => f.to).sort(), ['LICENSE', 'README.md', 'THIRD_PARTY_LICENSES.txt', 'bundled.js', 'version.json']);
});

test('Skills and Events each list the owner’s server and exclude personal, project, unrelated and copy registrations', async t => {
    const root = setup(t), r = runtime(root), alpha = copy(root);
    owner(root, 'other');
    const config = { command: 'unused', enabled: false };
    const rows = [['tickets', alpha.server], ['personal', alpha.server], ['project', alpha.server], ['extra', join(root, 'other/server.js')],
        ['eventsCopy', alpha.events], ['skillsCopy', alpha.entry]].map(([name, extensionPath]) => ({ name, extensionPath, config }));
    mkdirSync(join(root, '.pi'));
    for (const [file, name] of [['mcp.json', 'personal'], ['.pi/mcp.json', 'project']]) {
        writeFileSync(join(root, file), JSON.stringify({ mcpServers: { [name]: config } }));
    }
    for (const family of ['skills', 'events']) r.seen.set(family, rows);
    joinBundle(r.api('skills'), alpha.entry);
    copyFileSync(join(adapter, '../../events/pi/extension/dist/bundled.js'), alpha.events);
    const { default: events } = await import(pathToFileURL(alpha.events).href);
    events(r.api('events'));
    await r.start();
    try {
        assert.deepEqual(r.questions, []);
        assert.deepEqual(r.registrations.get('skills')!.map(t => t.name), toolsForPi().map(t => 'skills_alpha_' + t.name));
        for (const name of ['skills_alpha_list_skills', 'events_alpha_list_event_types']) {
            const result = await tool(r, name)();
            assert.match(result.content[0].text, /tickets/);
            assert.doesNotMatch(result.content[0].text, /personal|project|extra|eventsCopy|skillsCopy/);
        }
    } finally { await r.stop(); }
});

for (const [betaVersion, winner] of [['1.10.0', 'beta'], ['1.2.0', 'alpha']]) {
    test(`the elected ${winner} copy combines owners by version and name and leaves a separate copy alone`, async t => {
        const root = setup(t), r = runtime(root);
        const rows = [];
        for (const [name, version] of [['beta', betaVersion], ['gamma', '2.0.0'], ['alpha', '1.2.0']]) {
            const pkg = copy(root, name, version, name === 'gamma' ? { combine: false } : undefined);
            const row = { name: name + 'docs', extensionPath: pkg.server, config: { command: 'unused', enabled: false } };
            r.seen.set(name, [row]);
            rows.push({ ...row, name: 'docs' });
            joinBundle(r.api(name), pkg.entry);
        }
        await r.start();
        try {
            assert.equal(r.registrations.get(winner === 'alpha' ? 'beta' : 'alpha')!.length, 0);
            const combined = (await tool(r, 'skills_' + winner + '_list_skills')()).content[0].text;
            assert.match(combined, /alphadocs/);
            assert.match(combined, /betadocs/);
            assert.doesNotMatch(combined, /gammadocs/);
            const miss = await tool(r, 'skills_' + winner + '_list_skills')({ server: 'mcp__gammadocs' });
            assert.equal(miss.isError, true);
            assert.ok(miss.content[0].text.includes('skills_' + winner + '_list_skills({})'));
            assert.doesNotMatch(miss.content[0].text, /gammadocs|None of your/);
            const separate = (await tool(r, 'skills_gamma_list_skills')()).content[0].text;
            assert.match(separate, /gammadocs/);
            assert.doesNotMatch(separate, /alphadocs|betadocs/);
            await r.fire('mcp_servers_change', { servers: rows });
            const repeated = (await tool(r, 'skills_' + winner + '_list_skills')()).content[0].text;
            for (const owner of ['alpha', 'beta']) assert.ok(repeated.includes('"' + owner + '/docs"'));
            assert.equal(stubFolders(root).length, 2);
        } finally { await r.stop(); }
        assert.deepEqual(stubFolders(root), []);
    });
}

for (const [hasUI, answer] of [[false, 'Turn on'], [true, 'Not now'], [true, 'Turn on']] as const) {
    test(`ask=true with UI ${hasUI} and ${answer} gates discovery and persists the answer`, async t => {
        const root = setup(t), pkg = copy(root, 'alpha', undefined, { ask: true });
        for (const first of [true, false]) {
            const r = runtime(root, hasUI, answer);
            joinBundle(r.api('alpha'), pkg.entry);
            await r.start();
            try {
                assert.equal(r.questions.length, Number(first && hasUI));
                if (r.questions.length) assert.deepEqual(r.questions[0]!.options, ['Not now', 'Turn on']);
                assert.equal(r.registrations.get('alpha')!.length, hasUI && answer === 'Turn on' ? 4 : 0);
            } finally { await r.stop(); }
        }
    });
}

test('a per-package refusal also excludes the owner from an automatic combined group on restart', async t => {
    const root = setup(t), alpha = copy(root), beta = copy(root, 'beta');
    for (const first of [true, false]) {
        const r = runtime(root, first, 'Not now');
        for (const [name, pkg] of [['alpha', alpha], ['beta', beta]] as const) {
            r.seen.set(name, [{ name, extensionPath: pkg.server, config: { command: 'unused', enabled: false } }]);
            joinBundle(r.api(name), pkg.entry);
        }
        await r.start();
        try {
            assert.deepEqual(r.questions, []);
            if (first) {
                assert.match((await tool(r, 'skills_alpha_list_skills')()).content[0].text, /"beta"/);
                assert.deepEqual(await r.fire('input', { source: 'rpc', text: 'skills preference beta' }), { action: 'handled' });
            }
            assert.doesNotMatch((await tool(r, 'skills_alpha_list_skills')()).content[0].text, /"beta"/);
            assert.match((await tool(r, 'skills_alpha_list_skills')()).content[0].text, /"alpha"/);
        } finally { await r.stop(); }
    }
});

for (const mode of ['MCP_SKILLS_DISABLED', 'MCP_SKILLS_OFF', 'full first', 'full last']) {
    test(mode + ' suppresses bundled tools, stub folders and consent', async t => {
        const root = setup(t), r = runtime(root), pkg = copy(root, 'alpha', undefined, { ask: true });
        setEnv(t, 'MCP_SKILLS_STATE', join(root, 'full'));
        if (mode.startsWith('MCP_')) setEnv(t, mode, '1');
        if (mode === 'full first') await full(r.api('full'));
        joinBundle(r.api('skills'), pkg.entry);
        if (mode === 'full last') await full(r.api('full'));
        await r.start();
        try {
            assert.deepEqual(r.registrations.get('skills'), []);
            assert.deepEqual(r.questions, []);
            assert.equal(existsSync(join(root, 'mcp-skills/bundled')), false);
            if (mode.startsWith('full')) assert.deepEqual(r.registrations.get('full')!.map(t => t.name), toolsForPi().map(t => t.name));
        } finally { await r.stop(); }
    });
}

test('the native load dialog gates content and approval, and full takeover removes only this session’s stubs', async t => {
    const root = setup(t), pkg = copy(root), { f, guide } = fixture(t);
    setEnv(t, 'MCP_SKILLS_STATE', join(root, 'full'));
    const first = runtime(root), peer = runtime(root);
    const branch: { type: string; customType: string; data: unknown }[] = [];
    for (const r of [first, peer]) {
        const api = r.api('skills');
        api.appendEntry = (customType, data) => { branch.push({ type: 'custom', customType, data }); };
        Object.assign(r.ctx.sessionManager, { getBranch: () => branch });
        r.seen.set('skills', [{ name: 'docs', config: f.config, extensionPath: pkg.server }]);
        joinBundle(api, pkg.entry);
        await r.start();
    }
    try {
        const listing = await tool(first, 'skills_alpha_list_skills')();
        assert.match(listing.content[0].text, /skills-alpha-docs-field-guide/);
        assert.match(listing.content[0].text, /skills_alpha_load_skill/);
        const sections: Record<string, string> = {};
        await first.fire('before_agent_start', { systemPromptOptions: { sections } });
        assert.match(sections.skills_alpha_!, /"name":"skills_alpha_list_skills","arguments":\{\}/);
        assert.match(sections.skills_alpha_!, /Skill servers include docs/);
        assert.doesNotMatch(sections.skills_alpha_!, /field-guide|Field notes/);
        const miss = await tool(first, 'skills_alpha_list_skills')({ server: 'mcp__docs' });
        assert.equal(miss.isError, true);
        assert.match(miss.content[0].text, /Did you mean "docs".*skills_alpha_list_skills\(\{\}\)/);
        assert.deepEqual(f.requests('resources/read'), []);
        await tool(peer, 'skills_alpha_list_skills')();
        const paths = stubFolders(root);
        assert.equal(paths.length, 2);
        const load = tool(first, 'skills_alpha_load_skill'), args = { server: 'docs', uri: guide.uri };
        let asks = 0, allow = false;
        first.ctx.ui.select = async (title, choices) => {
            asks++;
            assert.match(title, /Load the skill "field-guide" from the MCP server "docs"/);
            assert.deepEqual(choices, ["Don't load it", 'Show me its SKILL.md first', 'Load it']);
            return allow ? 'Load it' : "Don't load it";
        };
        assert.equal((await load(args)).isError, true);
        assert.deepEqual(f.requests('resources/read'), []);
        assert.equal(branch.length, 0);
        allow = true;
        const loaded = await load(args);
        assert.ok(!loaded.isError);
        assert.match(loaded.content[0].text, /Body of field-guide/);
        assert.match(loaded.content[0].text, /skills_alpha_read_skill_file/);
        assert.ok(!(await load(args)).isError);
        assert.equal(asks, 2);
        assert.equal(branch[0]!.customType, 'agentpolyfill.skills.pi.loaded.v1');

        await full(first.api('full'));
        assert.ok(first.registrations.get('skills')!.every(t => t.exposure === 'hidden'));
        assert.equal((await load(args)).isError, true);
        assert.equal(paths.filter(path => existsSync(path)).length, 1);
        assert.match((await tool(peer, 'skills_alpha_list_skills')()).content[0].text, /field-guide/);
        assert.ok(!(await tool(first, 'list_skills')()).isError);
    } finally {
        await first.stop();
        await peer.stop();
    }
    assert.deepEqual(stubFolders(root), []);
});

test('a confirmed load keeps its resource-read checks across a change of serving copy', async t => {
    const root = setup(t), r = runtime(root), { f, guide } = fixture(t);
    const branch: object[] = [];
    const confirmations: string[] = [];
    Object.assign(r.ctx.sessionManager, { getBranch: () => branch });
    Object.assign(r.ctx.ui, { confirm: async (_title: string, message: string) => { confirmations.push(message); return false; } });
    const alpha = copy(root), beta = copy(root, 'beta');
    const a = r.api('alpha'), b = r.api('beta');
    a.appendEntry = (customType, data) => { branch.push({ type: 'custom', customType, data }); };
    const on = t.mock.method(b, 'on');
    r.seen.set('alpha', [{ name: 'docs', config: f.config, extensionPath: alpha.server }]);
    joinBundle(a, alpha.entry);
    joinBundle(b, beta.entry);
    await r.start();
    try {
        r.ctx.ui.select = async () => 'Load it';
        assert.ok(!(await tool(r, 'skills_alpha_load_skill')({ server: 'docs', uri: guide.uri })).isError);
        r.ctx.ui.select = async () => 'Not now';
        await r.fire('input', { source: 'rpc', text: 'skills preference alpha' });
        const guard = on.mock.calls.find(c => String(c.arguments[0]) === 'tool_call')?.arguments[1] as unknown as
            (event: { toolName: string; input: object }, ctx: typeof r.ctx) => Promise<{ block: boolean; reason: string }>;
        assert.ok(guard);
        const own = await guard({ toolName: 'read_mcp_resource', input: { server: 'docs', uri: guide.root + '/notes.md' } }, r.ctx);
        assert.equal(own.block, true);
        assert.match(own.reason, /skills_alpha_read_skill_file/);
        for (const toolName of ['skills_beta_load_skill', 'skills_beta_read_skill_file', 'read_mcp_resource']) {
            const cross = await guard({ toolName, input: { server: 'other' } }, r.ctx);
            assert.equal(cross.block, true);
            assert.match(cross.reason, /"docs".*"other"/);
        }
        assert.equal(confirmations.length, 3);
    } finally { await r.stop(); }
});

test('a copy that loses permission during a load discards the late approval and the stub folder', async t => {
    const root = setup(t), r = runtime(root), pkg = copy(root), { f, guide } = fixture(t);
    const started = Promise.withResolvers<AbortSignal>(), answer = Promise.withResolvers<string>();
    r.ctx.ui.select = async (_title, choices, opts) => {
        if (choices.includes('Turn on')) return 'Not now';
        started.resolve(opts!.signal!);
        return answer.promise;
    };
    r.seen.set('alpha', [{ name: 'docs', config: f.config, extensionPath: pkg.server }]);
    joinBundle(r.api('alpha'), pkg.entry);
    await r.start();
    try {
        const pending = tool(r, 'skills_alpha_load_skill')({ server: 'docs', uri: guide.uri });
        const signal = await started.promise;
        const aborted = new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
        const disable = r.fire('input', { source: 'rpc', text: 'skills preference alpha' });
        await aborted;
        answer.resolve('Load it');
        assert.equal((await pending).isError, true);
        await disable;
        assert.deepEqual(f.requests('resources/read'), []);
        assert.deepEqual(stubFolders(root), []);
        assert.ok(!readdirSync(join(root, 'mcp-skills/bundled'), { recursive: true, encoding: 'utf8' }).some(name => name.endsWith('approvals.json')));
    } finally { answer.resolve("Don't load it"); await r.stop(); }
});

test('the stub writer leaves a replacement directory and another marked Skills folder alone', t => {
    const root = setup(t), first = bundledStubFolder(root), other = bundledStubFolder(root);
    renameSync(first.root, join(root, 'moved'));
    renameSync(other.root, first.root);
    assert.equal(first.owns(), false);
    assert.equal(first.remove(), false);
    assert.ok(existsSync(first.root));
    renameSync(first.root, other.root);
    mkdirSync(first.root);
    writeFileSync(join(first.root, 'personal'), 'keep');
    assert.equal(first.remove(), false);
    assert.equal(readFileSync(join(first.root, 'personal'), 'utf8'), 'keep');
    assert.equal(other.remove(), true);
});
