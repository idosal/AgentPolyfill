import { execFileSync } from 'node:child_process';
import { lstatSync } from 'node:fs';
import { win32 } from 'node:path';
import { LocalError } from '../../../tasks/core/src/untrusted.ts';

/** QueryDosDevice returns the local NT namespace mapping without opening the drive. */
export const localDriveDevice = (device: string) => /^\\Device\\(?:HarddiskVolume\d+|CdRom\d+)$/i.test(device);

export function checkWindowsDrive(absolute: string) {
    const root = win32.parse(absolute).root;
    const drive = root.slice(0, 2);
    if (!/^[a-z]:$/i.test(drive)) throw new LocalError('Use a local drive path');
    const windows = process.env.SystemRoot;
    if (!windows || !/^[a-z]:[\\/]/i.test(windows)) throw new LocalError('The local Windows drive could not be verified');
    const shell = win32.join(windows, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const source = '[System.Runtime.InteropServices.DllImport("kernel32.dll", CharSet=System.Runtime.InteropServices.CharSet.Unicode)] public static extern uint QueryDosDevice(string drive, System.Text.StringBuilder buffer, int count);';
    // Only the drive letter enters this fixed script. No file or directory name is passed to PowerShell.
    const script = [
        "$ErrorActionPreference='Stop'",
        "Add-Type -Namespace Files -Name LocalDevice -MemberDefinition '" + source + "'",
        '$b = New-Object Text.StringBuilder 32768',
        "if ([Files.LocalDevice]::QueryDosDevice('" + drive + "', $b, $b.Capacity) -eq 0) { exit 1 }",
        '[Console]::Write($b.ToString())'
    ].join('\n');
    let device: string;
    try {
        device = execFileSync(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
            { cwd: win32.join(windows, 'System32'), encoding: 'utf8', timeout: 5000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch { throw new LocalError('The local Windows drive could not be verified'); }
    if (!localDriveDevice(device)) throw new LocalError('Use a local drive. Redirected drives cannot be inspected');
    // A directory junction on a local drive can lead to a share.
    let directory = root;
    for (const component of absolute.slice(root.length).split('\\').slice(0, -1)) {
        directory = win32.join(directory, component);
        if (lstatSync(directory).isSymbolicLink()) throw new LocalError('Use a local path without a directory junction or symbolic link on Windows');
    }
}
