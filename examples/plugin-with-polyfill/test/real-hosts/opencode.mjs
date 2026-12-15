import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { World, waitFor } from '../../../../tools/opencode/harness.ts';
import { answer } from '../../../../polyfills/ard/opencode/test/bundle-fixture.ts';
import { command, hash, here, json, owner, repo, scoped, short, tools } from './common.mjs';
export const takeover = 'tasks';
const standalone = join(repo, 'polyfills/tasks/opencode/plugin');
export function prepare(c) {
    const { owner } = c;
    process.env.OPENCODE_BIN = c.bin;
    c.plugins = [c.installed];
    if (c.auto) {
        const spec = 'git+' + pathToFileURL(c.installed).href + '#main';
        command(c.bin, ['plugin', 'add', spec]);
        assert.deepEqual(json(join(process.env.XDG_CONFIG_HOME, 'opencode/opencode.json')).plugins, [spec]);
        const roots = globSync(join(process.env.XDG_CACHE_HOME, 'opencode/npm/*/*/node_modules', owner));
        assert.equal(roots.length, 1, 'expected one cached publisher');
        for (const f of c.families) for (const entry of ['owner-server.mjs', 'owner-terminal.mjs']) {
            const file = join('vendor', f, entry);
            assert.equal(hash(readFileSync(join(roots[0], file))), hash(readFileSync(join(c.installed, file))), file);
        }
        c.note('Verified installed server and terminal exports for ' + c.families.join(', '));
        // Keep the native plugin install, including its cache. The test project
        // specifies only the scripted loopback model. It supplies no plugins.
        c.world = new World({ env: {
            ...Object.fromEntries(['HOME', 'USERPROFILE', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME',
                'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'BUN_CONFIG_NO_INSTALL', 'npm_config_offline', 'MCP_EVENTS_RELAY']
                .map(name => [name, process.env[name]])),
            OPENCODE_DB: ':memory:', OPENCODE_DISABLE_FFF: '1', OPENCODE_DISABLE_FILEWATCHER: '1'
        } });
        return;
    }
    c.world = new World({ plugins: c.plugins, env: {
        OPENCODE_DB: ':memory:', OPENCODE_DISABLE_FFF: '1', OPENCODE_DISABLE_FILEWATCHER: '1', BUN_CONFIG_NO_INSTALL: '1',
        BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0', npm_config_offline: 'true', HTTP_PROXY: process.env.HTTP_PROXY, HTTPS_PROXY: process.env.HTTPS_PROXY, NO_PROXY: process.env.NO_PROXY } });
    answer(process.env.XDG_DATA_HOME, owner, 'on');
    answer(join(c.world.home, '.local/share'), owner, 'on');
}
export function restore(c) {
    if (c.plugins.pop() !== standalone) throw Error('Expected the standalone Tasks plugin in the test project.');
}
export async function inspect(c, full) {
    if (full) c.plugins.push(standalone);
    const expected = c.families.filter(f => (!full || f !== takeover) && json(join(repo, 'polyfills', f, 'opencode/bundle-manifest.json')).entry.modules.some(m => m.export === './tui'))
        .map(f => short(f) + '.' + hash(owner));
    const file = join(c.root, c.phase + '-commands.json');
    c.note(command('python3', ['-B', join(here, 'opencode-terminal.py'), c.bin, c.root, owner, file, c.phase, ...(c.auto ? [] : c.plugins)],
        { env: { ...process.env, BUNDLE_EXPECT_COMMANDS: JSON.stringify(expected) } }).trim());
    const terminal = json(file);
    const commands = terminal.commands.filter(x => x.id).map(x => x.id);
    c.unique('palette command', commands);
    const copies = commands.filter(id => id.endsWith('.' + hash(owner)));
    console.log('OpenCode palette:', copies.join(', '));
    if (JSON.stringify(copies.sort()) !== JSON.stringify(expected.sort())) c.problem(c.phase + ' palette listed [' + copies + '], expected [' + expected + ']: ' + terminal.screen);

    const world = c.world;
    try {
        await world.start();
        console.log('$', c.bin, 'serve --hostname 127.0.0.1 --port', new URL(world.url).port, '--print-logs');
        const sessionID = await world.createSession();
        const location = '?location[directory]=' + encodeURIComponent(world.project);
        await world.api('GET', '/api/skill' + location);
        let ids = [], servers = [];
        const prefix = f => short(f) + '_' + hash(owner).slice(0, 20) + '_';
        try {
            await waitFor(async () => {
                ({ output: { ids, servers } } = await world.api('POST', '/api/rpc/orchard/inventory' + location, { input: {} }));
                // On a cold start the bundled tools can still be listed for a moment after the full ones appear.
                // The host publishes plugin tools before its MCP server inventory on some cold starts.
                return servers.some(s => s.name === 'feed') && (!c.auto || ids.includes('feed_harvest')) &&
                    c.families.every(f => ids.some(n => n.startsWith(full && f === takeover ? 'mcp_tasks_' : prefix(f))))
                    && !(full && ids.some(n => n.startsWith(prefix(takeover))));
            }, 15000, 'publisher tools');
        } catch (e) { c.problem(e.message); }
        c.unique('server', servers.map(s => s.name));
        for (const s of servers) if (s.status?.status === 'failed') c.problem(c.phase + ' MCP server ' + JSON.stringify(s));
        if (!servers.some(s => s.name === 'feed')) c.problem(c.phase + ': feed is missing from the server inventory');
        if (!full && ids.some(id => id.startsWith('mcp_tasks_'))) c.problem('full Tasks tools remained after removal');
        scoped(c, ids, prefix, full && takeover, 'mcp_tasks_', tools.tasks, { files: ['list_servers', 'describe_tool', 'call_tool'] });
        if (c.auto) {
            for (const [family, name, pattern] of [
                ['tasks', 'list_task_servers', /feed: offers Tasks; tools: harvest/],
                ['files', 'list_servers', /feed: tools: harvest/],
                ['events', 'list_event_types', /harvest\.ready/],
                ['skills', 'list_skills', /planting/],
            ]) {
                const { output } = await world.api('POST', '/api/rpc/orchard/list' + location, {
                    input: { sessionID, tool: prefix(family) + name },
                });
                c.expect(name, output.content, pattern);
            }
        }
        const plugins = (await world.api('GET', '/api/plugin' + location)).data;
        c.unique('plugin', plugins.map(p => p.id));
        for (const p of plugins) if (p.state?.status === 'failed' || p.state?.error || p.id === owner && p.state?.status !== 'active') c.problem(JSON.stringify(p));
        if (world.llmRequests().length) c.problem('OpenCode recorded a model request');
        for (const line of world.log().split('\n')) if (/error|fail/i.test(line) && /orchard|vendor\/|loading plugin/i.test(line)) c.problem(line);
    } finally { await world.stop({ keep: !c.auto && c.phase !== 'recovery' }); }
}
