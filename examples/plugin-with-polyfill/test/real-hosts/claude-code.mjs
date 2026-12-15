import { cpSync, mkdirSync, realpathSync, symlinkSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { command, here, json, owner, repo, tools, write } from './common.mjs';
export const takeover = 'events';
export function prepare(c) {
    const { owner } = c;
    const native = realpathSync(c.bin), config = join(c.home, '.claude');
    const project = join(c.root, 'project');
    mkdirSync(project);
    if (basename(dirname(native)) === 'versions') {
        const installed = join(c.home, '.local/share/claude/versions', basename(native));
        mkdirSync(dirname(installed), { recursive: true }); symlinkSync(native, installed);
        const link = join(c.home, '.local/bin/claude');
        mkdirSync(dirname(link), { recursive: true }); symlinkSync(installed, link);
    }
    const key = 'sk-ant-local-inventory-fixture-only';
    Object.assign(process.env, { CLAUDE_CONFIG_DIR: config, CLAUDE_CODE_TMPDIR: process.env.TMPDIR, TERM: 'xterm-256color', SHELL: '/bin/sh',
        ANTHROPIC_API_KEY: key, ANTHROPIC_BASE_URL: process.env.HTTP_PROXY, DISABLE_TELEMETRY: '1', API_RETRY_MAX: '0', USE_BUILTIN_RIPGREP: '0',
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL: '1', MCP_EVENTS_RUNTIME: process.execPath });
    write(join(config, '.claude.json'), { hasCompletedOnboarding: true, theme: 'dark', customApiKeyResponses: { approved: [key.slice(-20)], rejected: [] },
        projects: { [project]: { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true } } });
    c.validate(() => command(c.bin, ['plugin', 'validate', c.installed]));
    if (!c.auto) cpSync(join(repo, 'polyfills/events/claude-code/mod'), join(c.market, 'mcp-events'), { recursive: true,
        filter: path => !['node_modules', 'types', '.test-state', '.wrangler'].includes(basename(path)) });
    write(join(c.market, '.claude-plugin/marketplace.json'), { name: 'local-bundles', owner: { name: 'fixture' }, plugins: (c.auto ? [owner] : [owner, 'mcp-events']).map(name => ({ name, source: './' + name })) });
    write(join(c.root, 'observer/.claude-plugin/plugin.json'), { name: 'observer', version: '1.0.0' });
    write(join(c.root, 'observer/hooks/hooks.json'), { modules: ['./inspect.ts'] });
    write(join(c.root, 'observer/hooks/inspect.ts'), `export const register = on => on('session.start', {}, async ($, e, next) => {
        const started = await next(e);
        let checkPublisher = ${c.auto};
        let connecting = 0;
        const observe = async () => {
            const inventory = (await $.tool.list()).filter(t => t.name.startsWith('mcp__'));
            // Only count explicit flags. Older engines may omit isDeferred.
            const visibility = inventory.map(t => [t.name, typeof t.isDeferred === 'boolean' ? t.isDeferred : null]);
            $.ui.log('BUNDLE_VISIBILITY ' + JSON.stringify(visibility), { to: 'debug' });
            $.ui.log('BUNDLE_INVENTORY ' + JSON.stringify(inventory.map(t => t.name)), { to: 'debug' });
            const tool = 'mcp__orchard__list_event_types';
            if (checkPublisher && inventory.some(t => t.name === tool)) {
                checkPublisher = false;
                try {
                    const result = await $.mcp.call('orchard', 'list_event_types', {});
                    $.ui.log('BUNDLE_RESULT ' + JSON.stringify(result), { to: 'debug' });
                } catch (error) {
                    // The MCP connection can still be opening when the tool first appears.
                    if (String(error).includes('no connected MCP tool') && connecting++ < 20) checkPublisher = true;
                    else $.ui.log('BUNDLE_RESULT ' + String(error), { to: 'debug' });
                }
            }
            $.clock.after(450, observe);
        };
        $.clock.after(250, observe);
        return started;
    });\n`);
    command(c.bin, ['plugin', 'marketplace', 'add', c.market]); command(c.bin, ['plugin', 'install', owner + '@local-bundles']);
}
export function inspect(c, full) {
    if (full) command(c.bin, ['plugin', 'install', 'mcp-events@local-bundles']);
    // Claude's Apps hooks render inline and register a preference command.
    // Only Pi has an open_mcp_app tool.
    const families = c.families.filter(f => f !== 'apps');
    const expected = families.flatMap(f => tools[f].map(n => `mcp__${full && f === takeover ? 'mcp-events' : owner}__${n}`));
    c.note(command('python3', ['-B', join(here, 'claude-terminal.py'), c.bin, c.root, owner, c.phase, JSON.stringify(expected), ...(c.auto ? ['--auto'] : [])]).trim());
    const data = json(join(c.root, 'claude-inventory.json'));
    if (!c.auto && c.phase === 'bundled' && !data.consent) c.problem('Claude Code did not present the ARD question: ' + data.screen);
    if (c.phase === 'recovery' && data.consent) c.problem('recovery: repeated a previously answered ARD prompt');
    if (data.consent) console.log('Claude Code answered Turn on to the native ARD question.');
    for (const id of data.registrations) if (!data.tools.includes(id)) c.note(`Claude logged ${id} visible but $.tool.list() omitted it.`);
    c.unique('tool', data.tools); c.unique('command', data.commands);
    for (const error of data.errors) c.problem(error);
    const prefix = `mcp__${owner}__`;
    const observed = new Map(data.visibility);
    const visible = data.tools.filter(n => expected.includes(n));
    if (visible.length) {
        const deferred = visible.filter(n => observed.get(n) === true).length;
        const eager = visible.filter(n => observed.get(n) === false).length;
        c.measure({ deferred, eager, visibilityUnknown: visible.length - deferred - eager });
        c.note('Claude Code reported ' + eager + ' eager and ' + deferred + ' deferred tools. Visibility unknown for ' +
            (visible.length - eager - deferred) + '.');
    }
    const ids = data.tools.filter(n => n.startsWith(prefix)).map(n => n.slice(prefix.length));
    if (c.families.includes('apps')) c.family('apps', data.commands.filter(n => n === '/' + owner + '-apps'), ['/' + owner + '-apps']);
    for (const f of families) c.family(f, ids.filter(n => tools[f].includes(n)), full && f === takeover ? [] : tools[f]);
    if (!full && data.tools.some(n => /^mcp__mcp[-_]events__/.test(n))) c.problem('full Events tools remained after removal');
    if (full) c.full(takeover, data.tools.filter(n => n.startsWith('mcp__mcp-events__') || n.startsWith('mcp__mcp_events__')).map(n => n.split('__').at(-1)), tools.events);
    if (c.auto) c.expect('list_event_types', data.result, /harvest\.ready/);
}

export function restore(c) {
    command(c.bin, ['plugin', 'uninstall', 'mcp-events@local-bundles']);
}
