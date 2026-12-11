import { join } from 'node:path';
import { command, here, json, owner, scoped } from './common.mjs';
export const takeover = 'ard';
export function prepare() {}
export function inspect(c, full) {
    const path = join(c.root, 'gateway.json');
    c.note(command('python3', ['-B', join(here, 'hermes-gateway.py'), c.bin, c.installed, path, c.phase], { timeout: 110000 }).trim());
    const data = json(path);
    for (const error of data.errors) c.problem(error);
    if (data.answer) console.log('Hermes /' + owner + '-ard → Turn on:', data.answer);
    c.unique('command', data.commands);
    // Tasks and Files are user-operated slash commands on Hermes.
    const commands = ['tasks', 'files'];
    for (const f of commands) c.family(f, data.commands.filter(n => n === owner + '-' + f), [owner + '-' + f]);
    const prefixes = { events: 'ev', skills: 'sk', 'server-cards': 'sc', ard: 'ard' };
    const fullNames = ['ard_discover', 'ard_search', 'ard_add_mcp_server', 'ard_remove_mcp_server'];
    scoped({ ...c, families: c.families.filter(f => !commands.includes(f)) }, data.tools, f => prefixes[f] + '_' + owner + '_', full && takeover, '', fullNames);
}
