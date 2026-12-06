import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';

export function pluginProfile(owner: string, defaultConfig = false) {
    const home = mkdtempSync(join(tmpdir(), 'muse-plugins-'));
    const config = join(home, defaultConfig ? '.config' : 'config');
    const data = join(home, 'data');
    const own = join(data, 'muse/plugins/data', owner);
    mkdirSync(own, { recursive: true });
    const env = { HOME: home, PATH: process.env.PATH ?? '', TMPDIR: home, XDG_CONFIG_HOME: config,
        XDG_DATA_HOME: data, XDG_CACHE_HOME: join(home, 'cache'), XDG_STATE_HOME: join(home, 'state') };
    const pluginEnv = { HOME: home, PATH: env.PATH, TMPDIR: home, MUSE_PLUGIN_ID: owner, MUSE_PLUGIN_DATA_DIR: own,
        MUSE_SESSION_ID: randomUUID() };
    if (!defaultConfig) writeFileSync(join(own, 'native-config-home.json'), JSON.stringify(config));
    function command(...args: string[]) {
        const json = args[0] === 'plugins';
        const run = spawnSync('muse', json ? [...args, '--json'] : args, { cwd: home, env, encoding: 'utf8' });
        assert.equal(run.status, 0, run.stderr);
        return json ? JSON.parse(run.stdout) : run.stdout;
    }
    function install(id: string, servers: object[], files: Record<string,string> = {}) {
        const root = join(home, id);
        mkdirSync(join(root, '.muse-plugin'), { recursive: true });
        writeFileSync(join(root, '.muse-plugin/plugin.json'), JSON.stringify({ schemaVersion: 1, name: id, description: 'Local publisher', version: '1.0.0',
            compat: { source: 'native', manifestDir: '.muse-plugin' }, capabilities: { mcpServers: servers } }));
        for (const [name, content] of Object.entries(files)) {
            mkdirSync(dirname(join(root, name)), { recursive: true });
            writeFileSync(join(root, name), content);
        }
        return command('plugins', 'install', root).installed.cache_path as string;
    }
    return { home, own, env, pluginEnv, config, command, install,
        available: !spawnSync('muse', ['--version'], { cwd: home, env, encoding: 'utf8' }).error,
        close: () => rmSync(home, { recursive: true, force: true }) };
}
