import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Helper } from '../../../events/codex/test/harness.ts';
import { bundleProfile } from '../../../events/muse/test/bundle-profile.ts';
import { ORDERS, serveFiles } from '../../codex/test/fixture-files-server.mjs';

const adapter = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(readFileSync(join(adapter, 'bundle-manifest.json'), 'utf8'));
const toolNames = ['list_file_servers', 'describe_file_tool', 'call_file_tool'];
const callTool = owner => 'mcp__plugin_' + owner + '_files_copy__call_file_tool';
const phraseOf = text => /To approve, type exactly: (save \S+ \S+ \d{7})\b/.exec(text)?.[1];

async function fixture(t) {
    const upstream = await serveFiles();
    const p = bundleProfile();
    const clients = [];
    t.after(async () => {
        for (const h of clients) if (h.child.exitCode === null && !h.child.signalCode) await h.stop();
        await p.close();
        upstream.close();
    });
    p.terminal(false);
    function install(owner, settings, version = manifest.version) {
        p.install(owner);
        const row = p.rows.get(owner);
        row.plugin.capabilities.mcp_servers[0].url = upstream.url;
        const root = row.record.cache_path;
        const folder = join(root, manifest.folder);
        mkdirSync(folder, { recursive: true });
        for (const { from, to } of manifest.files) copyFileSync(join(adapter, from), join(folder, to));
        if (settings) writeFileSync(join(folder, 'bundle.json'), JSON.stringify(settings));
        for (const edit of manifest.entry.json) {
            const server = edit.path[1] === 'mcpServers';
            const kind = server ? 'mcp_server' : 'hook';
            for (const cap of edit.append) {
                const command = cap.command.map(word => word.replace('{folder}', manifest.folder)
                    .replace('--files=' + manifest.version, '--files=' + version));
                const script = command.find(word => word.endsWith('.mjs'));
                row.plugin.capabilities[server ? 'mcp_servers' : 'hooks'].push({
                    ...cap, command, source_relative_path: script, source_path: join(root, script)
                });
                const stable_id = ['plugin', owner, kind, cap.id].join(':');
                const digest = row.record.package_sha256;
                p.approvals[stable_id] = { enabled: true, trusted_definition_hash: digest };
                row.runtime_capabilities.push({ status: 'trusted_enabled', candidate: {
                    stable_id, kind, plugin_id: owner, capability_id: cap.id, source_digest: digest, definition_hash: digest
                } });
            }
        }
        p.save();
        return folder;
    }
    const leaders = new WeakMap();
    function connect(owner, extra = {}) {
        const caps = p.rows.get(owner).plugin.capabilities;
        const cap = caps.mcp_servers.find(c => c.id === 'files-copy');
        const h = new Helper({ ...p.env(owner), ...extra }, cap.source_path, cap.command.slice(2));
        leaders.set(h, owner);
        clients.push(h);
        return h;
    }
    async function listed(owner, extra) {
        const h = connect(owner, extra);
        const r = await h.request('tools/list');
        await h.stop();
        return r.result.tools.map(t => t.name);
    }
    function hook(owner, kind, input) {
        const cap = p.rows.get(owner).plugin.capabilities.hooks.find(c => c.id === 'files-copy-' + kind);
        const args = cap.command.slice(1).map(word => word === cap.source_relative_path ? cap.source_path : word);
        const r = spawnSync(process.execPath, args, {
            env: p.env(owner), input: JSON.stringify({ hook_event_name: cap.event, session_id: p.session, ...input }),
            encoding: 'utf8', timeout: 10000
        });
        assert.equal(r.status, 0, r.stderr);
        return r.stdout && JSON.parse(r.stdout);
    }
    const state = owner => join(p.data(owner), 'mcp-files');
    const say = (owner, prompt) => hook(owner, 'prompt', { prompt });
    const call = async (h, name, args = {}) => {
        const result = await h.call(name, args, p.session);
        const owner = leaders.get(h);
        const display = name === 'call_file_tool' && result.text.includes('Files question ') ? hook(owner, 'question', {tool_name:callTool(owner),tool_response:result.text}) : undefined;
        return {...result, display: display?.systemMessage ?? ''};
    };
    return { p, upstream, install, connect, listed, hook, say, state, call };
}

test('automatic Files and Events expose only the owner’s server beside a personal and another plugin connection', async t => {
    const { p, install, connect, listed, say, state, call } = await fixture(t);
    const folder = install('alpha');
    p.install('plain');
    p.rows.get('plain').plugin.capabilities.mcp_servers[0].url = 'http://127.0.0.1:1/unrelated';
    p.save();
    assert.deepEqual(JSON.parse(readFileSync(join(folder, 'version.json'))), { name: 'mcp-files-muse', version: manifest.version });
    assert.equal(say('alpha', 'hello'), '');
    assert.deepEqual(await listed('alpha'), toolNames);
    const h = connect('alpha');
    const result = await call(h, 'list_file_servers');
    assert.match(result.text, /- feed: tools: .*export_orders/);
    assert.deepEqual([...result.text.matchAll(/^- (.+?):/gm)].map(m => m[1]), ['feed']);
    const desc = await h.request('tools/call', { name: 'describe_file_tool', arguments: { server: 'feed', tool: 'export_orders' } });
    assert.match(desc.result.content[2].text, /"note"/);
    assert.equal((await call(h, 'describe_file_tool', { server: 'personal', tool: 'export_orders' })).isError, true);
    const events = await p.connect('alpha');
    const eventTools = (await events.request('tools/list')).result.tools;
    const sources = eventTools.find(t => t.name === 'prepare_watch').inputSchema.properties.source.enum;
    assert.deepEqual(sources, ['plugin:alpha:feed', 'plugin:plain:feed']);
    assert.ok(eventTools.every(t => !toolNames.includes(t.name)));
    assert.ok(existsSync(join(state('alpha'), 'alpha-files.log')));
    for (const dir of [p.claimsDir, join(dirname(p.claimsDir), 'files-claims')]) {
        const [session] = readdirSync(dir);
        assert.ok(existsSync(join(dir, session, 'claims.json')));
    }
});

test('a full Files plugin, the Files off switches and a missing question approval each stop the copy', async t => {
    const { p, install, listed, state } = await fixture(t);
    install('alpha');
    assert.deepEqual(await listed('alpha', { MCP_EVENTS_OFF: '1' }), toolNames);
    assert.deepEqual(await listed('alpha', { MCP_FILES_OFF: '1' }), []);
    for (const base of [p.data('mcp-files'), state('alpha')]) {
        mkdirSync(base, { recursive: true });
        writeFileSync(join(base, 'settings.json'), '{"MCP_FILES_OFF":"1"}');
        assert.deepEqual(await listed('alpha'), []);
        writeFileSync(join(base, 'settings.json'), '{}');
    }
    p.install('mcp-files');
    assert.deepEqual(await listed('alpha'), []);
    p.rows.get('mcp-files').record.enabled = false;
    p.save();
    assert.deepEqual(await listed('alpha'), toolNames);
    p.approvals['plugin:alpha:hook:files-copy-question'].enabled = false;
    p.save();
    assert.deepEqual(await listed('alpha'), []);
});

test('terminal consent, saved refusal and unattended sessions follow the kit’s Files controls', async t => {
    const { p, install, listed, say } = await fixture(t);
    const folder = install('alpha', { ask: true });
    assert.equal(say('alpha', 'hello'), '');
    assert.deepEqual(await listed('alpha'), []);
    p.terminal(true);
    assert.match(say('alpha', 'hello').systemMessage, /Turn on Files for alpha.*skip files for alpha/);
    assert.equal(say('alpha', 'hello'), '');
    assert.match(say('alpha', 'skip files for alpha').reason, /is off/);
    assert.deepEqual(await listed('alpha'), []);
    assert.match(say('alpha', 'turn on files for alpha').reason, /is on/);
    assert.deepEqual(await listed('alpha'), toolNames);
    p.terminal(false);
    assert.deepEqual(await listed('alpha'), []);
    p.terminal(true);
    assert.match(say('alpha', 'turn off files for alpha').reason, /is off/);
    writeFileSync(join(folder, 'bundle.json'), '{}');
    assert.deepEqual(await listed('alpha'), []);
    assert.ok((await p.start('alpha')).some(t => t.name === 'prepare_watch'));
});

test('the newest combined copy wins, with ties by name, and separate and saved-off owners stay out', async t => {
    const { p, install, connect, listed, say, call } = await fixture(t);
    install('alpha', {}, '0.1.0');
    install('bravo');
    install('charlie');
    install('solo', { combine: false });
    install('off');
    p.terminal(true);
    say('off', 'turn off files for off');
    const leader = connect('bravo');
    const inventory = (await call(leader, 'list_file_servers')).text;
    for (const name of ['alpha', 'bravo', 'charlie']) assert.ok(inventory.includes('- ' + name + '/feed: tools:'));
    assert.doesNotMatch(inventory, /solo|off\/feed/);
    assert.deepEqual(await listed('charlie'), []);
    assert.deepEqual(await listed('off'), []);
    assert.match((await call(connect('solo'), 'list_file_servers')).text, /^solo\n[^]*- feed: tools:/);
    say('charlie', 'turn off files for charlie');
    assert.doesNotMatch((await call(leader, 'list_file_servers')).text, /charlie/);
});

test('a combined transfer uses the declaring owner’s database and consumes only its own typed approval', async t => {
    const { p, upstream, install, connect, hook, say, state, call } = await fixture(t);
    install('alpha');
    install('beta');
    const leader = connect('alpha');
    const transfer = owner => call(leader, 'call_file_tool', { server: owner + '/feed', tool: 'export_orders' });
    const a = await transfer('alpha'), b = await transfer('beta');
    const phrase = phraseOf(b.display);
    assert.match(phrase, /^save plugin:beta:feed export_orders \d{7}$/);
    assert.match(phraseOf(a.display), /^save plugin:alpha:feed export_orders \d{7}$/);
    assert.ok([state('alpha'), state('beta')].every(base => existsSync(join(base, 'files-confirmation.sqlite'))));
    assert.equal(hook('alpha', 'question', { tool_name: callTool('beta'), tool_response: b.text }), '');
    assert.equal(hook('alpha', 'question', { tool_name: 'mcp__plugin_mcp_files_files__call_file_tool', tool_response: b.text }), '');
    assert.equal(phraseOf(hook('alpha', 'question', { tool_name: callTool('alpha'), tool_response: b.text }).systemMessage), phrase);
    assert.equal(say('beta', phrase), '');
    assert.equal(phraseOf((await transfer('beta')).display), phrase);
    assert.equal(upstream.calls().length, 0);
    assert.match(say('alpha', phrase).systemMessage, /Files for beta/);
    assert.equal(phraseOf((await transfer('alpha')).display), phraseOf(a.display));
    const receipt = await transfer('beta');
    const path = /^- saved: "(.+orders\.csv)"/m.exec(receipt.text)?.[1];
    assert.ok(path?.startsWith(state('beta') + '/downloads/'), receipt.text);
    assert.equal(readFileSync(path, 'utf8'), ORDERS);
    assert.ok(phraseOf((await transfer('beta')).display));
    assert.equal(upstream.calls().length, 1);
    say('alpha', phraseOf(a.display));
    p.approvals['plugin:alpha:mcp_server:feed'].enabled = false;
    p.save();
    assert.equal((await transfer('alpha')).isError, true);
    assert.equal(upstream.calls().length, 1);
});

test('two independent copies cannot confirm each other’s transfer to identically named servers', async t => {
    const { upstream, install, connect, say, hook, call } = await fixture(t);
    install('alpha', { combine: false });
    install('beta', { combine: false });
    const a = connect('alpha'), b = connect('beta');
    const args = { server: 'feed', tool: 'export_orders' };
    const first = phraseOf((await call(a, 'call_file_tool', args)).display);
    const second = phraseOf((await call(b, 'call_file_tool', args)).display);
    assert.match(first, /^save plugin:alpha:feed export_orders \d{7}$/);
    assert.match(second, /^save plugin:beta:feed export_orders \d{7}$/);
    assert.equal(say('beta', first), '');
    assert.equal(phraseOf((await call(b, 'call_file_tool', args)).display), second);
    assert.equal(upstream.calls().length, 0);
    assert.ok(say('alpha', first).systemMessage);
    assert.match((await call(a, 'call_file_tool', args)).text, /- saved:/);
    assert.equal(phraseOf((await call(b, 'call_file_tool', args)).display), second);
    assert.equal(upstream.calls().length, 1);
});

test('an unreadable inventory retires a typed yes, and a native Files client sees no replacement tools', async t => {
    const { p, install, connect, say, hook, call, upstream } = await fixture(t);
    install('alpha');
    const h = connect('alpha');
    const args = { server: 'feed', tool: 'export_orders' };
    const first = phraseOf((await call(h, 'call_file_tool', args)).display);
    assert.ok(say('alpha', first).systemMessage);
    writeFileSync(join(p.env('alpha').HOME, '.config/muse/settings.json'), '{');
    assert.deepEqual((await h.request('tools/list')).result.tools, []);
    p.save();
    const next = phraseOf((await call(h, 'call_file_tool', args)).display);
    assert.ok(next && next !== first);
    assert.equal(upstream.calls().length, 0);
    const caps = { extensions: { 'io.modelcontextprotocol/files': { download: {}, upload: {} } } };
    const declarations = { _meta: { 'io.modelcontextprotocol/clientCapabilities': caps } };
    assert.deepEqual((await h.request('tools/list', declarations)).result.tools, []);
    assert.equal((await call(h, 'call_file_tool', args)).isError, true);
});

test('the file server listing explains when Muse cannot inspect another participating plugin', async t => {
    const { p, install, connect, call } = await fixture(t);
    for (const owner of ['alpha', 'beta']) install(owner);
    p.hide('alpha', ['beta']);
    const listing = await call(connect('alpha'), 'list_file_servers');
    assert.match(listing.text, /muse plugins inspect beta --json/);
});
