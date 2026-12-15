// A real V2 host, registered native tools, and a separate stdio MCP process.
// The control calls OpenCode directly with no plugin installed. In the plugin
// cases the scripted model requests watch_event and never creates an automation.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { World, sleep, waitFor, openCodeBin } from '../../../../tools/opencode/harness.ts';
import { installCopy } from './install-copy.ts';
import { ownerKey } from '../src/bundle-settings.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const event = {
    name: 'build.changed', delivery: ['push', 'poll'],
    inputSchema: { type: 'object', properties: { branch: { type: 'string' } } },
    payloadSchema: { type: 'object', properties: { branch: { type: 'string' }, title: { type: 'string' } } }
};
const versions = [{ release: 'pinned', version: '2.4.1' }, { release: '2.5', version: '2.5.1' }] as const;

for (const { release, version } of versions) for (const mode of ['no plugin', 'standalone', 'bundled', 'declined'] as const) {
    const outcome = mode === 'declined' ? 'native denial prevents both delivery paths' : 'native push wakes once, with no plugin stream';
    test(`OpenCode ${version} ${mode}: ${outcome}`, { timeout: 90000 }, async t => {
        const bare = mode === 'no plugin';
        const bundled = mode === 'bundled';
        const plugins: string[] = [];
        const mcp = {};
        const permissions = mode === 'declined' ? [
            { action: 'mcp_events_watch', resource: '*', effect: 'ask' as const },
            { action: 'opencode_watch_mcp_event', resource: '*', effect: 'ask' as const }
        ] : [];
        const options = { release, plugins, mcp, permissions, env: {
            OPENCODE_DISABLE_FILEWATCHER: '1', OPENCODE_DISABLE_FFF: '1', BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0',
            OPENCODE_DB: ':memory:', MCP_EVENTS_ASK_BY_DEFAULT: '0', MCP_EVENTS_BATCH_MS: '50', MCP_EVENTS_WAKE_GAP_S: '0'
        } };
        const world = new World(options);
        t.after(() => world.stop());
        const upstream = join(world.dir, 'upstream.jsonl');
        const log = join(world.dir, 'wire.jsonl');
        writeFileSync(upstream, '');
        const server = {
            type: 'local', command: [process.execPath, '--no-warnings', join(root, '../claude-code/test/fixture-events-server.ts')],
            environment: { FIXTURE_UPSTREAM: upstream, FIXTURE_LOG: log, FIXTURE_EXTRA_TYPES: JSON.stringify([event]), FIXTURE_TICKET_DELIVERY: 'poll' }
        };
        if (bundled) {
            const owner = join(world.dir, 'publisher');
            await installCopy(owner, 'publisher', 'vendor/events',
                `export default {id:'publisher', async setup(ctx){ await ctx.mcp.transform(e=>e.set('fixture',${JSON.stringify(server)})) }}`);
            plugins.push(owner);
        } else {
            if (!bare) plugins.push(join(root, 'plugin'));
            Object.assign(mcp, { fixture: server });
        }
        const wire = () => existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];
        const streams = () => wire().filter(x => x.dir === 'in' && x.m.method === 'events/stream');
        await world.start();
        const binary: (release: typeof versions[number]['release']) => string = openCodeBin;
        const actual = execFileSync(binary(release), ['--version'], { env: world.env, cwd: world.project, encoding: 'utf8' }).trim();
        t.diagnostic('Tested ' + actual);
        assert.equal(actual.match(/\d+\.\d+\.\d+/)?.[0], version, actual);
        const session = await world.createSession();
        const prefix = bundled ? 'events_' + ownerKey('publisher').slice(0, 20) : 'mcp_events';
        async function invoke(name: string, input: object) {
            const since = Date.now() - 1;
            const before = world.llmRequests().length;
            await world.prompt(session, 'CALL ' + name + ' ' + JSON.stringify(input));
            await world.idle(session, since);
            const last = world.llmRequests().slice(before).at(-1)?.messages.filter(m => m.role === 'tool').at(-1);
            return JSON.stringify(last?.content ?? 'missing tool result');
        }
        const request = { server: 'fixture', event: event.name, arguments: { branch: 'main' }, note: 'Report the build status.' };
        const turn = (name: string, input: object) => invoke(prefix + '_' + name, input);

        if (mode === 'declined') {
            const since = Date.now() - 1;
            await world.prompt(session, 'CALL mcp_events_watch_event ' + JSON.stringify(request));
            const ask = (action: string) => waitFor(async () => (await world.permissions(session)).find(p => p.action === action), 15000, action);
            const plugin = await ask('mcp_events_watch');
            assert.deepEqual(plugin.resources, ['fixture:build.changed']);
            await world.reply(session, plugin.id, 'once');
            const host = await ask('opencode_watch_mcp_event');
            assert.deepEqual(host.resources, ['fixture']);
            await world.reply(session, host.id, 'reject');
            await world.idle(session, since);
            assert.match(await invoke('automation_list', {}), /No automations|"automations":\s*\[\]/);
            assert.match(await turn('list_watches', {}), /\[\]/);
            assert.equal(wire().filter(x => ['events/stream', 'events/poll', 'events/subscribe'].includes(x.m.method)).length, 0);
            t.diagnostic('Allowed the plugin, rejected the host prompt. No automation, plugin watch or event delivery request.');
            return;
        }
        if (bare) {
            const catalog = await invoke('opencode_list_mcp_events', { server: request.server });
            assert.match(catalog, /build\.changed/);
            assert.doesNotMatch(catalog, /ticket\.created/);
            assert.ok(!world.llmRequests().at(-1)?.tools?.some(tool => tool.function?.name === 'mcp_events_watch_event'));
        }
        const result = bare ? await invoke('automation_create', {
            name: 'Watch build changes',
            trigger: { type: 'event', server: request.server, event: request.event, args: request.arguments },
            action: { type: 'prompt', prompt: request.note, to: { session } }
        }) : await turn('watch_event', request);
        if (!result.includes('aut_')) {
            t.diagnostic('MCP traffic: ' + JSON.stringify(wire().map(x => [x.pid, x.m.method]).slice(0, 24)));
            t.diagnostic('Host tools: ' + JSON.stringify(world.llmRequests().at(-1)?.tools?.map(t => t.function?.name).filter(n => /event|automation/.test(n ?? ''))));
            t.diagnostic('Host: ' + world.log().split('\n').filter(l => /event type|automation|level=ERROR/.test(l)).slice(-4).map(l => l.slice(0, 320)).join('\n'));
        }
        assert.match(result, bare ? /aut_[A-Za-z0-9_-]+/ : /OpenCode created automation aut_/, result);
        const id = /aut_[A-Za-z0-9_-]+/.exec(result)![0];
        await waitFor(() => wire().some(x => x.m.method === 'notifications/events/active'), 15000, 'native stream active');
        if (!bare) {
            const repeated = await turn('watch_event', request);
            assert.ok(repeated.includes(id) && repeated.includes('already covers'), repeated);
            assert.match(await turn('list_watches', {}), /\[\]/);
        }
        assert.equal(streams().length, 1);
        assert.deepEqual(streams()[0].m.params.arguments, request.arguments);
        assert.equal(new Set(wire().map(x => x.pid)).size, 1, 'a direct native watch must not start a second MCP client');
        const before = (await world.session(session)).time.idle!;
        const emit = (branch: string) => appendFileSync(upstream, JSON.stringify({
            eventId: 'evt_' + branch, name: event.name, timestamp: new Date().toISOString(), data: { branch, title: 'build-' + branch }
        }) + '\n');
        emit('ignored');
        emit('main');
        await world.idle(session, before, 25000);
        await sleep(700);
        const messages = await world.messages(session);
        const wakes = messages.filter(m => m.id?.startsWith('msg_' + id + '_'));
        assert.equal(wakes.length, 1, JSON.stringify(messages.map(m => m.type)));
        assert.match(JSON.stringify(wakes), /Report the build status/);
        assert.doesNotMatch(JSON.stringify(messages), /build-ignored|\[mcp-events\]/);
        assert.ok(world.lastSeen().some(line => line.includes('build-main') && line.includes('untrusted data')));
        assert.equal(streams().length, 1);
        assert.equal(wire().filter(x => x.m.method === 'events/poll').length, 0);
        t.diagnostic(`OpenCode ${version} ${mode} native push: one MCP process, one stream, one idle-session wake, zero polls`);
        if (bare) return;
        const fallback = await turn('watch_event', { server: 'fixture', event: 'ticket.created' });
        assert.match(fallback, /Watching fixture \/ ticket.created as w-.*by poll/, fallback);
        await waitFor(() => wire().some(x => x.m.method === 'events/poll' && x.m.params.name === 'ticket.created'), 10000, 'poll-only fallback');
        t.diagnostic('The same server received events/poll for ticket.created through the plugin.');
    });
}
