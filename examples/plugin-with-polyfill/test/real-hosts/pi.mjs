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
export function inspect(c, full) {
    if (full) command(process.execPath, [c.bin, 'install', join(repo, 'polyfills/tasks/pi/extension')]);
    c.note(command('python3', ['-B', join(here, 'pi-terminal.py'), process.execPath, c.bin, c.observer, c.report, c.phase, owner]).trim());
    const data = json(c.report);
    if (!full && !data.consent) c.problem('Pi did not present the ARD question: ' + data.screen);
    if (data.consent) console.log('Pi answered Turn on to the native ARD question.');
    for (const error of data.errors) c.problem(error);
    c.unique('command', data.commands); c.unique('server', data.servers);
    scoped(c, data.tools, f => short(f) + '_' + owner + '_', full && takeover, '', tools.tasks);
}
