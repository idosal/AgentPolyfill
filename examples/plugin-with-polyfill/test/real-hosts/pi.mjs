import { join } from 'node:path';
import { command, here, json, owner, repo, scoped, short, tools, write } from './common.mjs';
export const takeover = 'tasks';
export function prepare(c) {
    Object.assign(process.env, { PI_CODING_AGENT_DIR: join(c.home, '.pi/agent'), PI_SKIP_VERSION_CHECK: '1', TERM: 'xterm-256color' });
    command(process.execPath, [c.bin, 'install', c.installed]);
    c.report = join(c.root, 'tools.json');
    c.observer = join(c.root, 'inspect.mjs');
    write(c.observer, `import { writeFileSync, renameSync } from 'node:fs';
        export default pi => pi.on('session_start', () => {
            const file = ${JSON.stringify(c.report)};
            const timer = setInterval(() => {
                const tools = pi.getAllTools().filter(t => t.exposure !== 'hidden').map(t => t.name);
                const commands = pi.getCommands().map(c => c.name);
                const servers = pi.getMcpServers().map(s => s.name);
                writeFileSync(file + '.tmp', JSON.stringify({ tools, commands, servers }));
                renameSync(file + '.tmp', file);
            }, 150);
            timer.unref();
        });`);
}
export async function inspect(c, full) {
    if (full) command(process.execPath, [c.bin, 'install', join(repo, 'polyfills/tasks/pi/extension')]);
    c.note(command('python3', ['-B', join(here, 'pi-terminal.py'), process.execPath, c.bin, c.observer, c.report, c.phase, owner, ...(c.auto ? ['--auto'] : [])]).trim());
    const data = json(c.report);
    if (c.phase === 'bundled' && !c.auto && !data.consent) c.problem('Pi did not present the ARD question: ' + data.screen);
    if (c.phase === 'recovery' && data.consent) c.problem('recovery: repeated a previously answered ARD prompt');
    if (data.consent) console.log('Pi answered Turn on to the native ARD question.');
    for (const error of data.errors) c.problem(error);
    c.unique('command', data.commands); c.unique('server', data.servers);
    if (!full && data.tools.some(name => tools.tasks.includes(name))) c.problem('full Tasks tools remained after removal');
    scoped(c, data.tools, f => short(f) + '_' + owner + '_', full && takeover, '', tools.tasks);
    if (c.auto) {
        if (data.consent || data.tools.includes('mcp__feed__refresh_view')) c.problem('unexpected prompt or exposed app-only tool');
        c.expect('model-visible app tool', data.tools.join(' '), /mcp__feed__preview/);
        const { Pi } = await import('../../../../polyfills/events/pi/test/pi-rpc.ts');
        const checks = [
            ['events', 'list_event_types', /harvest\.ready/], ['tasks', 'list_task_servers', /feed: offers Tasks/],
            ['skills', 'list_skills', /planting/], ['files', 'describe_file_tool', /harvest/],
        ];
        const rules = checks.map(([family, tool]) => ({ when: '^check ' + family + '$',
            call: { name: family + '_' + owner + '_' + tool, args: family === 'files' ? { server: 'feed', tool: 'harvest' } : {} } }));
        const pi = new Pi({ piBin: c.bin, agentDir: process.env.PI_CODING_AGENT_DIR, cwd: c.root, extensions: [], rules,
            env: { HOME: c.home } });
        try {
            await pi.ready();
            for (const [i, [family, tool, expected]] of checks.entries()) {
                await pi.prompt('check ' + family);
                const [answer] = pi.toolResults(rules[i].call.name);
                if (!answer || answer.isError) throw Error(tool + ': ' + (answer?.text ?? pi.stderr));
                c.expect(tool, answer.text, expected);
            }
            if (pi.ui.length) c.problem('Unexpected Pi questions during listing ' + JSON.stringify(pi.ui));
        } finally { await pi.stop(); }
    }
}

export function restore(c) {
    command(process.execPath, [c.bin, 'remove', join(repo, 'polyfills/tasks/pi/extension')]);
}
