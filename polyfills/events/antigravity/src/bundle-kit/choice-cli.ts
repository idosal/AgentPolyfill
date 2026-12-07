import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { workspaceStatus, workspaceWarning } from './hooks.ts';
import { choiceCommand, type choices } from './choice.ts';
import type { discovery } from './view.ts';
import type { Options, Host } from './types.ts';

export async function setChoice(entry: string, argv: string[], options: Options, host: Host, kit: ReturnType<typeof discovery> & ReturnType<typeof choices>) {
    const { label } = options.family;
    const error = (message: string) => { process.stderr.write(message + '\n'); process.exitCode = 1; };
    const [flag, answer] = argv;
    try {
        const location = kit.choiceLocation(entry);
        if (!location) {
            if (kit.inspect(entry, true).reasons.length) { process.exitCode = 1; return; }
            return error(`This file is not an installed ${label} copy. Run agy plugin list --json and find the plugin’s ${options.serverKey} server.mjs under ` + join(dirname(host.configPath()), 'plugins') + '.');
        }
        const valid = argv.length === 2 && flag === '--choice' && (answer === 'on' || answer === 'off' || answer === 'reset');
        if (!location.installed) return error(`This is outside ${location.owner}'s installed copy. ` +
            (existsSync(location.target) ? 'Run ' : `Install ${location.owner}, then run `) + choiceCommand(location.target, valid ? answer : 'on'));
        if (!valid) return error('Expected --choice and one of on, off or reset. Run ' + choiceCommand(entry, 'on') + ' (or use off or reset).');
        await kit.preference(location.base, location.owner, answer);
        const { view, reasons } = kit.inspect(entry, true);
        if (view?.self.permitted && workspaceStatus({ workspacePaths: [process.cwd()] }, view.switches, options.family.full) === 'unverified') {
            const why = workspaceWarning(label);
            kit.warn(why);
            reasons.push(why);
        }
        if (reasons.length) {
            process.stdout.write(`${label} saved the ${answer} choice for ${location.owner}.\n${reasons.join('\n')}\n`);
            return;
        }
        const status = answer === 'reset' ? `${label} now uses the default for ` : `${label} is ` + answer + ' for ';
        process.stdout.write(status + location.owner + '. Reopen the conversation.\n');
    } catch { error(`Could not save the ${label} setting. Check file permissions and retry ` + choiceCommand(entry, ['off', 'reset'].includes(answer) ? answer : 'on')); }
}
