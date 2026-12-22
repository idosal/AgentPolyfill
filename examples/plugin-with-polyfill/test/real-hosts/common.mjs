import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const here = dirname(fileURLToPath(import.meta.url));
export const repo = join(here, '../../../..');
export const owner = 'orchard';
// These hosts read the same .mcp.json at the root of a plugin.
export const sharing = ['claude-code', 'codex', 'copilot'];
export const manifest = { name: owner, version: '1.0.0', description: 'Local inventory fixture' };
export const fixture = join(repo, 'polyfills/tasks/codex/test/fixture-tasks-server.mjs');
export const json = file => JSON.parse(readFileSync(file, 'utf8'));
export function write(file, value) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n');
}
export function command(bin, args, options = {}) {
    console.log('$', [bin, ...args].map(arg => /^[\w/@:.,=+\-]+$/.test(arg) ? arg : "'" + arg.replaceAll("'", "'\\''") + "'").join(' '));
    const r = spawnSync(bin, args, { encoding: 'utf8', timeout: 60000, maxBuffer: 4 * 1024 * 1024, ...options });
    if (r.status !== 0) throw Error([r.error?.message, r.stderr, r.stdout].filter(Boolean).join('\n').trim() || 'exit ' + r.status);
    return r.stdout;
}
export const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export function tree(root, path = '', result = {}) {
    for (const name of readdirSync(join(root, path)).sort()) {
        const key = join(path, name), file = join(root, key), stat = lstatSync(file);
        result[key] = stat.isDirectory() ? 'directory' : stat.isSymbolicLink() ? 'link ' + readlinkSync(file) : hash(readFileSync(file));
        if (stat.isDirectory()) tree(root, key, result);
    }
    return result;
}
export const tools = {
    events: ['get_event', 'list_event_types', 'list_watches', 'recent_events', 'unwatch_event', 'watch_event'],
    tasks: ['cancel_task', 'get_task', 'get_task_result', 'list_task_servers', 'list_tasks', 'provide_task_input', 'start_task'],
    skills: ['list_skill_directory', 'list_skills', 'load_skill', 'read_skill_file'],
    files: ['call_file_tool', 'describe_file_tool', 'list_file_servers'],
    ard: ['ard_copy_discover', 'ard_copy_search'], 'server-cards': ['cards_discover_mcp_servers'], apps: ['open_mcp_app'],
};
export const short = family => family === 'server-cards' ? 'cards' : family;
// Flat tool registries prefix each copy's names. The full plugin has its own names.
export function scoped(c, ids, prefixes, full, fullPrefix, fullNames, overrides = {}) {
    const expected = family => overrides[family] ?? ({ ard: ['copy_discover', 'copy_search'], 'server-cards': ['discover_mcp_servers'] }[family] ?? tools[family]);
    c.unique('tool', ids);
    for (const family of c.families) {
        const prefix = prefixes(family);
        c.family(family, ids.filter(id => id.startsWith(prefix)), family === full ? [] : expected(family).map(n => prefix + n));
    }
    if (full) c.full(full, ids.filter(id => fullPrefix ? id.startsWith(fullPrefix) : fullNames.includes(id)), fullNames.map(n => fullPrefix + n));
}
