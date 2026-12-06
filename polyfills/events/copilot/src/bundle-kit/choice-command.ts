// Commands in the Copilot timeline can be copied into a POSIX shell or Windows PowerShell.
import { join } from 'node:path';

export function shellQuote(arg: string) {
    return "'" + arg.replaceAll("'", process.platform === 'win32' ? "''" : "'\"'\"'") + "'";
}

export function choiceCommand(folder: string, ...args: string[]) {
    return ['node', shellQuote(join(folder, 'choice.mjs')), ...args.map(arg => /^[a-zA-Z0-9_.:-]+$/.test(arg) ? arg : shellQuote(arg))].join(' ');
}
