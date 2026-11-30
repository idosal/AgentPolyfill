import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const checker = fileURLToPath(new URL('../../formal-verification/node_modules/everystate/bin/everystate.mjs', import.meta.url));

export function checkModel(cwd, model, config, expectedInvariant = null) {
    const run = spawnSync(process.execPath, [checker, '-json', '-workers', '1', '-deadlock', '-config', config, model + '.tla'],
        { cwd, encoding: 'utf8', timeout: 180000, maxBuffer: 8 * 1024 * 1024 });
    let result;
    try { result = JSON.parse(run.stdout); } catch { /* Report launcher and parse errors below. */ }
    const passed = expectedInvariant
        ? run.status === 12 && result?.status === 'invariant' && result.name === expectedInvariant
        : run.status === 0 && result?.status === 'ok' && result.distinct > 0;
    if (!passed) {
        throw Error(model + '/' + config + ': ' + (run.error?.message || '') + '\n' + (run.stderr + run.stdout).slice(-4000));
    }
    return result.distinct;
}
