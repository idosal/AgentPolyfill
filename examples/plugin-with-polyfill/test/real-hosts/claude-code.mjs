import { cpSync, mkdirSync, realpathSync, symlinkSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { command, here, json, owner, repo, tools, write } from './common.mjs';
export const takeover = 'events';
export function prepare(c) {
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
    cpSync(join(repo, 'polyfills/events/claude-code/mod'), join(c.market, 'mcp-events'), { recursive: true,
        filter: path => !['node_modules', 'types', '.test-state', '.wrangler'].includes(basename(path)) });
    write(join(c.market, '.claude-plugin/marketplace.json'), { name: 'local-bundles', owner: { name: 'fixture' }, plugins: [owner, 'mcp-events'].map(name => ({ name, source: './' + name })) });
    write(join(c.root, 'observer/.claude-plugin/plugin.json'), { name: 'observer', version: '1.0.0' });
    write(join(c.root, 'observer/hooks/hooks.json'), { modules: ['./inspect.ts'] });
    write(join(c.root, 'observer/hooks/inspect.ts'), `export const register = on => on('session.start', {}, async ($, e, next) => {
        const started = await next(e);
        const observe = async () => {
            const names = (await $.tool.list()).map(t => t.name).filter(n => n.startsWith('mcp__'));
            $.ui.log('BUNDLE_INVENTORY ' + JSON.stringify(names), { to: 'debug' });
            $.clock.after(450, observe);
        };
        $.clock.after(250, observe);
        return started;
    });\n`);
    command(c.bin, ['plugin', 'marketplace', 'add', c.market]); command(c.bin, ['plugin', 'install', owner + '@local-bundles']);
}
export function inspect(c, full) {
    if (full) command(c.bin, ['plugin', 'install', 'mcp-events@local-bundles']);
    const expected = c.families.flatMap(f => tools[f].map(n => `mcp__${full && f === takeover ? 'mcp-events' : owner}__${n}`));
    c.note(command('python3', ['-B', join(here, 'claude-terminal.py'), c.bin, c.root, owner, c.phase, JSON.stringify(expected)]).trim());
    const data = json(join(c.root, 'claude-inventory.json'));
    if (!full && !data.consent) c.problem('Claude Code did not present the ARD question: ' + data.screen);
    if (data.consent) console.log('Claude Code answered Turn on to the native ARD question.');
    for (const id of data.registrations) if (!data.tools.includes(id)) c.note(`Claude logged ${id} visible but $.tool.list() omitted it.`);
    c.unique('tool', data.tools); c.unique('command', data.commands);
    for (const error of data.errors) c.problem(error);
    const prefix = `mcp__${owner}__`;
    const ids = data.tools.filter(n => n.startsWith(prefix)).map(n => n.slice(prefix.length));
    for (const f of c.families) c.family(f, ids.filter(n => tools[f].includes(n)), full && f === takeover ? [] : tools[f]);
    if (full) c.full(takeover, data.tools.filter(n => n.startsWith('mcp__mcp-events__') || n.startsWith('mcp__mcp_events__')).map(n => n.split('__').at(-1)), tools.events);
}
