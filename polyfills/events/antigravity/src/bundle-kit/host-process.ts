import { execFileSync } from 'node:child_process';
import { basename } from 'node:path';

// Only a local terminal with known interactive flags identifies a person at the CLI.
export function terminalLaunch(command: string, tty: string) {
    if (!tty || /^[?-]+$/.test(tty)) return false;
    const words = command.trim().split(/\s+/);
    if (basename(words.shift() ?? '') !== 'agy') return false;
    while (words.length) {
        const flag = words.shift()!;
        if (['--continue', '-c', '--sandbox', '--new-project'].includes(flag)) continue;
        if (!['--add-dir', '--agent', '--conversation', '--effort', '--mode', '--model', '--project', '--prompt-interactive', '--resume', '-i', '-r'].includes(flag)) return false;
        const arg = words.shift();
        if (!arg || arg.startsWith('-')) return false;
    }
    return true;
}
export function hostProcess() {
    let pid = process.ppid;
    let appPid: number | undefined;
    try {
        for (let i = 0; i < 12 && pid > 1; i++) {
            const ps = (fields: string[]) => execFileSync('/bin/ps', ['-ww', '-p', String(pid), ...fields.flatMap(f => ['-o', f + '='])],
                { encoding: 'utf8', timeout: 500, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
            const row = /^(\d+)\s+(\S+)\s+(.+)$/.exec(ps(['ppid', 'tty', 'comm']));
            if (!row) break;
            if (basename(row[3]) === 'agy') return { pid, attended: terminalLaunch(ps(['command']), row[2]) };
            if (/^(?:language_server(?:_.*)?|Antigravity)$/.test(basename(row[3]))) appPid ??= pid;
            pid = Number(row[1]);
        }
    } catch { }
    return { pid: appPid ?? process.ppid, attended: false };
}
