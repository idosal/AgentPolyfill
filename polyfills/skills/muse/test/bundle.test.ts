import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { scenarioOf, skill } from '../../core/test-fixtures/harness.ts';
import { adapter, copies, guide, manifest, toolNames } from './copy-fixture.ts';

test('manifest ships the release, its native launcher and distinct approved hook commands', () => {
    assert.equal(manifest.host, 'muse');
    assert.equal(manifest.folder, 'lib/skills');
    assert.deepEqual(JSON.parse(readFileSync(join(adapter, 'bundle/version.json'), 'utf8')), { name: 'mcp-skills-muse', version: manifest.version });
    for (const f of manifest.files) assert.equal(createHash('sha256').update(readFileSync(join(adapter, f.from))).digest('hex'), f.sha256);
    assert.deepEqual(manifest.entry.json.flatMap(e => e.append.map(c => c.id)), ['skills-copy','skills-copy-prompt','skills-copy-open']);
    assert.ok(manifest.entry.json.every(e => e.append.every(c => c.command.includes('--skills=' + manifest.version))));
});

test('only participating owner servers enter either family, and native stubs contain metadata only', async t => {
    const { p, install, start, native, state } = copies(t);
    install('alpha');
    install('plain', undefined, undefined, false);
    const h = start('alpha');
    const tools = (await h.request('tools/list')).result.tools;
    assert.deepEqual(tools.map(t => t.name), toolNames);
    assert.deepEqual(tools[0].inputSchema.properties.server.enum, ['plugin:alpha:feed']);
    const events = (await p.connect('alpha'));
    const watches = (await events.request('tools/list')).result.tools.find(t => t.name === 'prepare_watch');
    // Both alpha and plain carry Events. Only alpha carries Skills.
    assert.deepEqual(watches.inputSchema.properties.source.enum.sort(), ['plugin:alpha:feed','plugin:plain:feed']);
    const [row] = JSON.parse((await h.call('list_skills', {}, p.session)).text);
    assert.equal(row.source, 'plugin:alpha:feed');
    assert.match(row.name, /^skills-copy:/);
    const stub = join(native, row.folder);
    const md = readFileSync(join(stub, 'SKILL.md'), 'utf8');
    assert.match(md, /Reference 1: references\/seed.md/);
    assert.doesNotMatch(md, /Plant this seed|Body of planting/);
    assert.doesNotMatch(readFileSync(join(p.data('alpha'), 'requests'), 'utf8'), /resources\/read/);
    assert.ok(existsSync(join(state('alpha'), 'native-catalog.sqlite')));
    assert.ok(existsSync(join(p.data('alpha'), 'mcp-events')));
    assert.ok(existsSync(join(p.claimsDir, '..', 'skills-claims')));
    const fullStub = join(native, 'mcp-skill-reference--personal');
    mkdirSync(fullStub);
    writeFileSync(join(fullStub, 'SKILL.md'), 'personal');
    await h.stop();
    assert.equal(existsSync(stub), false);
    assert.equal(readFileSync(join(fullStub, 'SKILL.md'), 'utf8'), 'personal');
});

test('startup consent, both global switches, and full Skills leave Events independent', async t => {
    const { p, install, listed, say, state } = copies(t);
    install('alpha', { ask: true });
    assert.deepEqual(await listed('alpha'), []);
    assert.equal(say('alpha', 'hello'), '');
    p.terminal(true);
    assert.match(say('alpha', 'hello').systemMessage, /"skip skills for alpha"/);
    assert.match(say('alpha', 'skip skills for alpha').reason, /Skills for alpha is off/);
    assert.deepEqual(await listed('alpha'), []);
    assert.match(say('alpha', 'turn on skills for alpha').reason, /Skills for alpha is on/);
    assert.deepEqual(await listed('alpha'), toolNames);
    p.terminal(false);
    assert.deepEqual(await listed('alpha'), []);
    p.terminal(true);
    const data = p.data('mcp-skill-reference');
    mkdirSync(data);
    for (const key of ['MCP_SKILLS_DISABLED','MCP_SKILLS_OFF']) {
        writeFileSync(join(data, 'settings.json'), JSON.stringify({ [key]: '1' }));
        assert.deepEqual(await listed('alpha'), []);
        writeFileSync(join(data, 'settings.json'), '{}');
    }
    writeFileSync(join(state('alpha'), 'settings.json'), '{"MCP_SKILLS_OFF":"1"}');
    assert.deepEqual(await listed('alpha'), []);
    writeFileSync(join(state('alpha'), 'settings.json'), '{}');
    p.approvals['plugin:alpha:hook:skills-copy-open'] = { enabled: false };
    p.save();
    assert.deepEqual(await listed('alpha'), []);
    install('alpha', { ask: true });
    assert.deepEqual(await listed('alpha'), toolNames);
    install('mcp-skill-reference', undefined, undefined, false);
    assert.deepEqual(await listed('alpha'), []);
    assert.ok((await p.start('alpha')).some(t => t.name === 'list_event_types'));
});

test('newest then first owner claims combined sources and excludes separate or disabled owners', async t => {
    const { p, install, start, listed, say } = copies(t);
    install('aaa', undefined, '0.3.9');
    install('beta');
    install('alpha');
    install('solo', { combine: false });
    install('off');
    p.terminal(true);
    say('off', 'turn off skills for off');
    const leader = start('alpha');
    const offered = async h => (await h.request('tools/list')).result.tools[0].inputSchema.properties.server.enum.sort();
    assert.deepEqual(await offered(leader), ['plugin:aaa:feed','plugin:alpha:feed','plugin:beta:feed']);
    assert.deepEqual(await listed('beta'), []);
    assert.deepEqual(await listed('off'), []);
    assert.deepEqual(await offered(start('solo')), ['plugin:solo:feed']);
    say('beta', 'turn off skills for beta');
    assert.deepEqual(await offered(leader), ['plugin:aaa:feed','plugin:alpha:feed']);
});

test('overlapping sessions share one native stub until the last claimed reader stops', async t => {
    const { p, install, start, native } = copies(t);
    install('alpha');
    const first = start('alpha'), second = start('alpha', { MUSE_SESSION_ID: randomUUID() });
    const listing = async h => JSON.parse((await h.call('list_skills', {}, p.session)).text);
    const [one] = await listing(first), [two] = await listing(second);
    assert.equal(one.folder, two.folder);
    assert.deepEqual(readdirSync(native), [one.folder]);
    await first.stop();
    assert.deepEqual(readdirSync(native), [one.folder]);
    await second.stop();
    assert.deepEqual(readdirSync(native), []);
});

test('native selection binds one dialog, publisher, session and fingerprinted files', async t => {
    const { p, install, start, hook, native } = copies(t);
    const root = install('alpha'), data = p.data('alpha');
    const mock = join(root, 'mock-dialog.mjs'), answer = join(data, 'answer');
    writeFileSync(mock, `import cp from 'node:child_process'; import fs from 'node:fs'; import {promisify} from 'node:util'; import {syncBuiltinESMExports} from 'node:module';
        const original=cp.execFile; cp.execFile=(...args)=>original(...args);
        Object.defineProperty(process,'platform',{value:'darwin'});
        cp.execFile[promisify.custom]=async (command,args)=>{
            if(command!=='/usr/bin/osascript' || !args.at(-1).includes('plugin:alpha:feed') || !args.at(-1).includes('references/seed.md')) throw Error('Unexpected dialog');
            return {stdout:fs.readFileSync(${JSON.stringify(answer)},'utf8')};
        }; syncBuiltinESMExports();`);
    const h = start('alpha', { NODE_OPTIONS: '--import=' + mock });
    const call = (tool, args) => h.call(tool, args, p.session);
    const [row] = JSON.parse((await call('list_skills', {})).text);
    const args = { server: row.source, uri: row.uri };
    function activate(turn: string, path = join(native, row.folder, 'SKILL.md')) {
        return hook('alpha', 'open', { turn_id: turn, tool_name: 'read_skill',
            tool_response: '<read-skill-result status="ok">\n<metadata>\npath: ' + path + '\nlocator: file://' + path + '\nsource: user\n' });
    }
    const select = (turn: string) => JSON.parse(activate(turn).hookSpecificOutput.additionalContext.match(/with (\{.*?\})\./)[1]).selection;
    const reads = () => readFileSync(join(data, 'requests'), 'utf8').trim().split('\n').map(s => JSON.parse(s)).filter(e => e.method === 'resources/read').map(e => e.params.uri);
    assert.equal(activate('other', join(native, 'personal/SKILL.md')), '');
    assert.equal((await call('load_skill', args)).isError, true);
    writeFileSync(answer, 'Decline');
    const refused = select('one');
    assert.equal((await call('load_skill', { ...args, selection: refused, reference: 1 })).isError, true);
    writeFileSync(answer, 'Read once');
    for (const selection of [refused, select('one')]) assert.equal((await call('load_skill', { ...args, selection, reference: 1 })).isError, true);
    assert.deepEqual(reads(), []);
    const suggestion = hook('alpha', 'prompt', { turn_id: 'two', prompt: 'Which seed does the planting guide cover?' });
    assert.match(suggestion.hookSpecificOutput.additionalContext, /skills-copy:plugin:alpha:feed:planting/);
    const selected = JSON.parse(activate('two').hookSpecificOutput.additionalContext.match(/with (\{.*?\})\./)[1]);
    assert.equal(selected.reference, 1);
    const selection = selected.selection;
    const other = start('alpha', { MUSE_SESSION_ID: randomUUID(), NODE_OPTIONS: '--import=' + mock });
    assert.equal((await other.call('load_skill', { ...args, selection, reference: 1 }, p.session)).isError, true);
    await other.stop();
    const runs = await Promise.all([1,2].map(() => call('load_skill', { ...args, selection, reference: 1 })));
    assert.equal(runs.filter(r => !r.isError).length, 1);
    assert.match(runs.find(r => !r.isError).text, /Plant this seed/);
    assert.deepEqual(reads(), [guide.uri, guide.root + '/references/seed.md']);
    assert.equal((await call('read_skill_file', { ...args, path: 'references/sun.md' })).isError, true);
    assert.equal((await call('list_skill_directory', { ...args, path: 'references' })).isError, false);
    assert.equal((await call('read_skill_file', { ...args, path: 'references/seed.md' })).isError, false);
    assert.deepEqual(reads(), [guide.uri, guide.root + '/references/seed.md']);
    writeFileSync(join(root, 'scenario.json'), JSON.stringify(scenarioOf([skill('planting', { 'references/seed.md':'Changed' })])));
    assert.match((await call('read_skill_file', { ...args, path: 'references/seed.md' })).text, /changed the guide/);
    assert.deepEqual(reads(), [guide.uri, guide.root + '/references/seed.md']);
    hook('alpha', 'prompt', { turn_id: 'three', prompt: 'Use what we already opened.' });
    assert.equal(activate('three'), '');
    p.approvals['plugin:alpha:mcp_server:feed'] = { enabled: false };
    p.save();
    assert.equal((await call('read_skill_file', { ...args, path: 'references/seed.md' })).isError, true);
});


test('an inactive launcher reaps crashed catalog writers and preserves a personal replacement', async t => {
    const { p, install, start, native, listed } = copies(t);
    const root = install('alpha');
    writeFileSync(join(root, 'scenario.json'), JSON.stringify(scenarioOf([guide, skill('growing')])));
    const h = start('alpha');
    const [first, second] = JSON.parse((await h.call('list_skills', {}, p.session)).text);
    const personal = join(native, second.folder, 'SKILL.md');
    writeFileSync(personal, 'My own guide');
    h.child.kill('SIGKILL');
    await h.exited;
    assert.ok(existsSync(join(native, first.folder, 'SKILL.md')));
    assert.deepEqual(await listed('alpha', { MCP_SKILLS_DISABLED: '1' }), []);
    assert.equal(existsSync(join(native, first.folder)), false);
    assert.equal(readFileSync(personal, 'utf8'), 'My own guide');
});

test('the skill listing explains when Muse cannot inspect another participating plugin', async t => {
    const { p, install, start } = copies(t);
    for (const owner of ['alpha', 'beta']) install(owner);
    p.hide('alpha', ['beta']);
    const listing = await start('alpha').call('list_skills', {}, p.session);
    const rows = JSON.parse(listing.text);
    assert.ok(rows.some(row => row.server === 'beta' && row.unavailable.includes('muse plugins inspect beta --json')));
    assert.ok(rows.some(row => row.source === 'plugin:alpha:feed'));
});

test('a publisher whose listing fails is named with the reason, and a later listing clears it', async t => {
    const { p, install, start } = copies(t);
    const root = install('alpha');
    const scenario = scenarioOf([guide]);
    writeFileSync(join(root, 'scenario.json'), JSON.stringify({ ...scenario, listError: true }));
    const h = start('alpha');
    const listing = async (args = {}) => JSON.parse((await h.call('list_skills', args, p.session)).text);
    for (const args of [{}, { server: 'plugin:alpha:feed' }]) {
        const rows = await listing(args);
        assert.equal(rows.length, 1);
        assert.equal(rows[0].server, 'plugin:alpha:feed');
        assert.match(rows[0].unavailable, /could not be listed \(the server answered error -32603/);
    }
    writeFileSync(join(root, 'scenario.json'), JSON.stringify(scenario));
    const rows = await listing();
    assert.deepEqual(rows.map(r => r.source), ['plugin:alpha:feed']);
});
