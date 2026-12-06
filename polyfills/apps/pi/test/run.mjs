// The full adapter's integration fixtures resolve dependencies at the shared
// helper's installed path, including inside clean Pi subprocesses.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const adapter = dirname(dirname(fileURLToPath(import.meta.url)));
const repo = resolve(adapter, '../../..');
const helper = 'polyfills/apps/claude-code/mod/helper';
let root = adapter, temp;
try {
    if (process.env.PI_APPS_BUILD_MODULES) {
        // An alternate installation is read-only. Give the original test files
        // their usual relative layout without changing either installed package.
        const modules = resolve(process.env.PI_APPS_BUILD_MODULES);
        temp = mkdtempSync(join(tmpdir(), 'pi-apps-suite-'));
        root = join(temp, 'polyfills/apps/pi');
        cpSync(adapter, root, {recursive:true, filter:path => basename(path) !== 'node_modules'});
        symlinkSync(join(adapter,'node_modules'), join(root,'node_modules'), 'junction');
        const target = join(temp, helper);
        mkdirSync(join(target, 'host'), {recursive:true});
        for (const file of readdirSync(join(repo, helper))) {
            if (/\.(json|mjs)$/.test(file)) cpSync(join(repo, helper, file), join(target, file));
        }
        cpSync(join(repo, helper, 'host/host.js'), join(target, 'host/host.js'));
        symlinkSync(modules, join(target, 'node_modules'), 'junction');
        symlinkSync(join(repo,'polyfills/events'), join(temp,'polyfills/events'), 'junction');
        symlinkSync(join(repo,'tools'), join(temp,'tools'), 'junction');
        cpSync(join(repo,'LICENSE'), join(temp,'LICENSE'));
        process.env.PI_APPS_BUILD_MODULES = modules;
    }
    const files = readdirSync(join(root, 'test')).filter(f => f.endsWith('.test.mjs')).sort();
    const run = spawnSync(process.execPath, ['--test', ...files.map(f => join('test',f))], {cwd:root, stdio:'inherit'});
    if (run.error) throw run.error;
    process.exitCode = run.status ?? 1;
} finally {
    if (temp) rmSync(temp, {recursive:true, force:true});
}
