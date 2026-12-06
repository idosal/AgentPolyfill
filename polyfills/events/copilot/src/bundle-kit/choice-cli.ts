import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { existsSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { installedMembers, type CopilotFamily } from './bundle.ts';
import { changeChoice, saveChoice } from './choice.ts';
import { choiceCommand } from './choice-command.ts';
import { copilotHome } from './host.ts';
import { copilotCommand } from './copilot-command.ts';
import { mountedCopies } from './mounted-copies.ts';
import type { InstalledPlugin } from './plugin-servers.ts';

// The ordinary "plugin list --json" output omits direct install identities and roots.
// Ask the same read-only inventory API as the extension. No session or agent turn is started.
export function installedPlugins(command = copilotCommand()): InstalledPlugin[] {
    const request = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'plugins.list', params: {} });
    const [program, ...args] = command;
    const output = execFileSync(program, [...args, '--headless', '--no-auto-update', '--no-auto-login', '--disable-client-telemetry', '--stdio'], {
        input: 'Content-Length: ' + Buffer.byteLength(request) + '\r\n\r\n' + request,
        stdio: ['pipe', 'pipe', 'pipe'], timeout: 10000, maxBuffer: 8 * 1024 * 1024, windowsHide: true
    });
    const start = output.indexOf('\r\n\r\n');
    const length = /^Content-Length: (\d+)$/im.exec(output.toString('ascii', 0, start));
    if (!length || start < 0 || output.length !== start + 4 + Number(length[1])) throw Error();
    const reply = JSON.parse(output.subarray(start + 4).toString());
    if (reply.id !== 1 || !Array.isArray(reply.result?.plugins)) throw Error();
    return reply.result.plugins;
}

async function setAnswer(family: CopilotFamily, moduleUrl: string): Promise<string | undefined> {
    const args = process.argv.slice(2);
    const answer = args.pop();
    if (args.length > 2 || (answer !== 'on' && answer !== 'off' && answer !== 'reset')) {
        return `Expected [plugin [source]] followed by on, off or reset. From the plugin’s ${family.label} folder, run node choice.mjs on.`;
    }
    const [owner, origin] = args;
    const home = copilotHome(), folder = realpathSync(dirname(fileURLToPath(moduleUrl)));
    let plugins;
    try { plugins = installedPlugins(); }
    catch { return 'Could not read Copilot’s installed plugins. Run copilot plugin list to check your setup.'; }
    try {
        if (existsSync(join(home, family.names.mounts))) plugins.push(...mountedCopies(family, home));
    } catch {
        return `Could not read ${family.label} mounts. Check permissions on ${family.names.mounts} in your Copilot home, then run ` + choiceCommand(folder, ...args, answer);
    }
    const copies = installedMembers(family, plugins, home);
    const unique = [...new Map(copies.map(copy => [JSON.stringify([copy.key, copy.folder]), copy])).values()];
    if (!unique.length) return `No installed plugin carries ${family.label}. Run copilot plugin list to check your installs.`;
    let matches = unique.filter(copy => (owner === undefined ? copy.folder === folder : copy.owner === owner) &&
        (origin === undefined || copy.origin === origin));
    if (matches.length > 1) {
        const local = matches.filter(copy => copy.folder === folder);
        if (local.length) matches = local;
    }
    if (matches.length !== 1) {
        const available = matches.length ? matches : unique;
        const commands = available.map(m => choiceCommand(m.folder, m.owner, m.origin, answer)).sort().join(' or ');
        return (matches.length ? 'More than one copy matches.' : `No installed ${family.label} copy matches.`) + ' Run ' + commands;
    }
    const copy = matches[0]!;
    const command = choiceCommand(copy.folder, copy.owner, copy.origin, answer);
    if (!process.getBuiltinModule?.('node:sqlite')) return 'Use Node 22.13 or newer with SQLite, then run ' + command;
    try {
        if (!await changeChoice(family, home, copy.key, async () => saveChoice(family, home, copy.key, answer))) {
            return `Close the open ${family.label} question, then run ` + command;
        }
    } catch { return 'Could not save the answer. Check write access to your Copilot home, then run ' + command; }
    const status = answer === 'reset' ? `The ${family.label} answer for ${copy.owner} was reset.` : `${family.label} for ${copy.owner} is ${answer}.`;
    console.info(status + ' Restart each open Copilot session.');
}

// This one-shot command reports its own actionable diagnostics. Some Node releases
// print an additional experimental SQLite warning when taking a settings lock.
export async function runChoice(family: CopilotFamily, moduleUrl: string) {
    process.removeAllListeners('warning');
    const error = await setAnswer(family, moduleUrl);
    if (error) {
        console.error(error);
        process.exitCode = 1;
    }
}
