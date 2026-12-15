// Ship the example clock unchanged. Neither package contains a test RPC or an
// observer. The only extra host functionality comes from the CLI's --auto step.
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { command, here, json, manifest, tools, write } from './common.mjs';

export function publish({ host, plugin, owner }) {
    const put = (path, data) => write(join(plugin, path), data);
    const info = { ...manifest, name: owner, description: 'Read the UTC clock and watch for the next minute.' };
    mkdirSync(plugin, { recursive: true });
    copyFileSync(join(here, '../../codex/server.mjs'), join(plugin, 'clock.mjs'));
    if (host === 'claude-code') {
        put('.claude-plugin/plugin.json', info);
        put('.mcp.json', { mcpServers: { clock: { command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/clock.mjs'] } } });
    } else {
        put('package.json', { ...info, type: 'module', exports: { '.': './index.mjs' } });
        put('dev.json', { mcpServers: { clock: { command: 'node', args: ['clock.mjs'] } } });
        put('.npmignore', 'dev.json\n');
        put('index.mjs', `import { fileURLToPath } from 'node:url';
export default {
    id: '${owner}',
    async setup(ctx) {
        const clock = await ctx.mcp.transform(edit => edit.set('clock', {
            type: 'local', command: ['node', fileURLToPath(new URL('./clock.mjs', import.meta.url))]
        }));
        return () => clock.dispose();
    }
};\n`);
    }
}

// This runs in a separate, test-only Claude Code observer. Use Claude's MCP
// client for both the publisher tool and the tools registered by the bundle.
function observe(on) {
    let delivery = '';
    on('prompt.submit', async ($, e, next) => {
        if (e.origin?.kind === 'plugin' && e.origin.name === 'minute-clock') delivery = e.text;
        return next(e);
    });
    on('session.start', async ($, e, next) => {
        const started = await next(e);
        $.clock.after(600, async () => {
            let step = 'startup';
            const result = {};
            const log = (label, data) => $.ui.log(label + ' ' + JSON.stringify(data), { to: 'debug' });
            try {
                const owner = 'minute-clock', server = 'plugin:minute-clock:clock';
                for (let i = 0; i < 100; i++) {
                    const names = (await $.tool.list()).map(t => t.name).filter(n => n.startsWith('mcp__'));
                    log('BUNDLE_INVENTORY', names);
                    if (names.some(n => n.endsWith('__current_minute')) && names.includes('mcp__minute-clock__list_event_types')) break;
                    await $.clock.sleep(120);
                }
                async function call(tool, args = {}) {
                    step = tool;
                    const reply = await $.mcp.call(tool === 'current_minute' ? server : owner, tool, args);
                    const text = reply.content[0].text;
                    if (reply.isError) throw Error(text);
                    return text;
                }
                result.minute = await call('current_minute');
                result.catalog = await call('list_event_types');
                result.started = await call('watch_event', { server, event: 'minute.started' });
                if (!result.started.includes('Watching ')) throw Error(result.started);
                step = 'minute.started delivery';
                for (let i = 0; i < 375 && !delivery; i++) await $.clock.sleep(200);
                const id = delivery.match(/\b(e\d+)\b/)?.[1];
                if (!id) throw Error('Missing event ID in ' + delivery);
                result.wake = delivery;
                result.record = await call('get_event', { id });
                const { watch } = JSON.parse(result.record.split('\n\n')[1]);
                result.stopped = await call('unwatch_event', { watch });
                result.remaining = await call('list_watches');
            } catch (error) {
                result.error = step + ': ' + String(error);
            }
            log('BUNDLE_RESULT', result);
        });
        return started;
    });
}

function claude(c) {
    write(join(c.root, 'observer/hooks/inspect.ts'), 'export const register = ' + observe.toString() + ';\n');
    command('python3', ['-B', join(here, 'claude-terminal.py'), c.bin, c.root, c.owner, c.phase, '[]', '--clock'], { timeout: 115000 });
    const data = json(join(c.root, 'claude-inventory.json'));
    c.unique('tool', data.tools);
    const prefix = 'mcp__' + c.owner + '__';
    c.family('events', data.tools.filter(n => n.startsWith(prefix)).map(n => n.slice(prefix.length)), tools.events);
    assert.deepEqual(data.errors, []);
    assert.ok(data.result, 'Claude Code did not finish the clock check. ' + data.screen);
    return JSON.parse(data.result);
}

async function opencode(c) {
    const { waitFor, textOf } = await import('../../../../tools/opencode/harness.ts');
    const world = c.world;
    try {
        await world.start();
        const session = await world.createSession();
        const location = '?location[directory]=' + encodeURIComponent(world.project);
        await world.api('GET', '/api/skill' + location);
        let lastStatus;
        await waitFor(async () => {
            const { data } = await world.api('GET', '/api/mcp' + location);
            const status = data.find(s => s.name === 'clock')?.status;
            const snapshot = JSON.stringify(status ?? 'starting');
            if (snapshot !== lastStatus) c.note('Clock MCP status ' + snapshot.slice(0, 480));
            lastStatus = snapshot;
            return status?.status === 'connected';
        }, 20000, 'the installed clock MCP connection');
        async function turn(prompt, permission) {
            const since = Date.now() - 1;
            await world.prompt(session, prompt);
            if (permission === 'clock_current_minute') {
                // Some host profiles ask about the read-only MCP call. A grant
                // here is scoped to this single clock read in this session.
                const pending = await waitFor(async () => {
                    const request = (await world.permissions(session))[0];
                    if (request) return { request };
                    const { busy, idle } = (await world.session(session)).time;
                    return busy > since && idle >= busy && { request: null };
                }, 15000, 'the clock read or its permission prompt');
                if (pending.request) {
                    assert.equal(pending.request.action, permission);
                    await world.reply(session, pending.request.id, 'once');
                }
            } else if (permission) {
                const request = await waitFor(async () => (await world.permissions(session))[0], 12000, permission);
                assert.equal(request.action, permission);
                if (permission === 'mcp_events_watch') assert.deepEqual(request.resources, ['clock:minute.started']);
                await world.reply(session, request.id, 'once');
            }
            await world.idle(session, since);
            return world.llmRequests().at(-1);
        }
        const available = (await turn('What time is it?')).tools.map(t => t.function);
        const names = available.map(t => t.name);
        c.unique('tool', names);
        const lists = names.filter(name => name.endsWith('_list_event_types'));
        assert.equal(lists.length, 1, JSON.stringify(names));
        const prefix = lists[0].slice(0, -'list_event_types'.length);
        assert.notEqual(prefix, 'mcp_events_');
        c.family('events', names.filter(n => n.startsWith(prefix)).map(n => n.slice(prefix.length)), tools.events);
        async function invoke(name, args, permission) {
            const reply = await turn('CALL ' + name + ' ' + JSON.stringify(args), permission);
            const message = reply.messages.at(-1);
            assert.equal(message.role, 'tool', 'Expected a result for ' + name);
            const text = typeof message.content === 'string' ? message.content : JSON.stringify(message.content);
            c.note(name + ' returned ' + text.slice(0, 160));
            return text;
        }
        const call = (tool, args = {}, permission) => invoke(prefix + tool, args, permission);
        // MCP servers default to Code Mode. Leave the publisher declaration alone
        // and call the clock through the surface this host gives the agent.
        async function readMinute() {
            if (names.includes('clock_current_minute')) return invoke('clock_current_minute', {}, 'clock_current_minute');
            const execute = available.find(t => ['execute', 'opencode_execute'].includes(t.name));
            assert.ok(execute, 'Missing Code Mode and direct clock tool in ' + names.join(', '));
            const schema = execute.parameters;
            c.note('Code Mode parameters ' + JSON.stringify(schema).slice(0, 400));
            const code = 'return await tools.clock.current_minute({})';
            const key = ['code', 'input', 'script'].find(k => schema?.properties?.[k]);
            assert.ok(key, 'Missing JavaScript parameter in ' + JSON.stringify(schema));
            const args = { [key]: code };
            for (const label of ['description', 'title']) {
                if (schema.required?.includes(label)) args[label] = 'Read current UTC minute';
            }
            return invoke(execute.name, args, 'clock_current_minute');
        }
        const minute = await readMinute();
        const catalog = await call('list_event_types');
        const started = await call('watch_event', { server: 'clock', event: 'minute.started' }, 'mcp_events_watch');
        assert.match(started, /Watching /);
        const wake = await waitFor(async () => (await world.messages(session)).find(m =>
            m.type === 'synthetic' && textOf(m).includes('[minute-clock]')), 80000, 'minute.started delivery');
        c.note('Clock woke the OpenCode session: ' + textOf(wake).slice(0, 180));
        const id = textOf(wake).match(/\b(e\d+)\b/)?.[1];
        assert.ok(id, textOf(wake));
        await waitFor(() => world.lastSeen().some(line => line.includes('[minute-clock]') && line.includes('not typed by the user')),
            10000, 'OpenCode model turn after wake');
        await world.idle(session);
        const record = await call('get_event', { id });
        const { watch } = JSON.parse(record.split('\n\n')[1]);
        const stopped = await call('unwatch_event', { watch }, 'mcp_events_unwatch');
        const remaining = await call('list_watches');
        return { minute, catalog, started, wake: textOf(wake), record, stopped, remaining };
    } catch (error) {
        const pending = await world.allPermissions().catch(() => []);
        if (pending.length) c.note('Pending permissions: ' + pending.map(p => p.action).join(', '));
        c.note('Last messages: ' + world.lastSeen().slice(-3).join(' | ').slice(-750));
        throw error;
    } finally { await world.stop(); }
}

export async function inspect(c) {
    const start = Date.now();
    const run = c.host === 'claude-code' ? claude(c) : await opencode(c);
    assert.ok(!run.error, JSON.stringify(run));
    c.expect('current_minute', run.minute, /The current minute is \d\d:\d\d UTC/);
    const time = run.minute.match(/\d\d:\d\d/)[0];
    assert.ok(Array.from({ length: 1 + Math.ceil((Date.now() - start) / 60000) }, (_, i) => new Date(start + i * 60000).toISOString().slice(11, 16)).includes(time));
    c.expect('list_event_types', run.catalog, /minute\.started/);
    c.expect('watch_event', run.started, /Watching .*minute\.started/);
    c.expect('idle wake', run.wake, /\be\d+\b/);
    const event = JSON.parse(run.record.split('\n\n')[1]);
    assert.equal(event.name, 'minute.started');
    assert.equal(event.server, c.host === 'claude-code' ? 'plugin:minute-clock:clock' : 'clock');
    assert.equal(Date.parse(event.timestamp), Number(event.eventId) * 60000);
    assert.ok(Date.parse(event.timestamp) >= start && Date.parse(event.timestamp) <= Date.now());
    assert.ok(run.wake.includes(event.id) && run.started.includes(event.watch));
    c.expect('get_event', run.record, /minute\.started/);
    c.expect('unwatch_event', run.stopped, /Stopped w-/);
    assert.ok(run.stopped.includes(event.watch));
    assert.doesNotMatch(run.remaining, /minute\.started|w-[0-9a-f]{6}/);
    c.note('No watch remains after unwatch_event');
}
