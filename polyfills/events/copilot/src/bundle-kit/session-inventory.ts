// The service needs a host inventory before its one opportunity to register tools.
// A fresh request directory binds the reply to this service startup.
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, constants, fchmodSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join } from 'node:path';
import { userInfo } from 'node:os';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import type { Family } from '../../../core/src/bundle/family.ts';
import { validPlugins, type InstalledPlugin } from './plugin-servers.ts';
import { LookupFailure } from './diagnostics.ts';

function directoryFailure(family: Family, path: string, why: string) {
    const name = Object.values(family.names).includes(basename(path)) ? basename(path) : family.names.start;
    return new LookupFailure(`${family.label} cannot use ${name} because ${why}, so inspect its permissions in your Copilot home.`);
}

function accessList(fd: number, path: string): boolean {
    const stat = fstatSync(fd);
    // Both commands inspect the same current directory even if its pathname is renamed.
    const result = execFileSync('/bin/sh', ['-c', "/usr/bin/stat -f '%d:%i' . && exec /bin/ls -lden ."], {
        cwd: path, encoding: 'utf8', env: { LC_ALL: 'C' }, timeout: 1500, stdio: ['ignore', 'pipe', 'ignore']
    });
    if (!result.startsWith(stat.dev + ':' + stat.ino + '\nd')) throw Error();
    return /\n\s*\d+: /.test(result);
}

export function privateDirectory(family: Family, path: string) {
    const fail = (why: string) => directoryFailure(family, path, why);
    if (!isAbsolute(path)) throw fail('the directory path is relative');
    try {
        let stat = lstatSync(path, { throwIfNoEntry: false });
        if (!stat) {
            mkdirSync(path, { mode: 0o700, recursive: true });
            stat = lstatSync(path);
        }
        if (stat.isSymbolicLink()) throw fail('it is a symbolic link');
        if (!stat.isDirectory()) throw fail('it is not a directory');
        if (process.platform === 'win32') return checkWindows(family, path);
        const uid = process.getuid?.() ?? userInfo().uid;
        if (stat.uid !== uid) throw fail('it belongs to another user');
        if (stat.mode & 0o022) throw fail('another user can write to it');
        // macOS access control lists are separate from the mode. On Linux the group bits are also
        // the mask of any list, so mode 0700 leaves no entry in effect.
        const macos = process.platform === 'darwin';
        if (!(stat.mode & 0o077)) {
            if (macos && /\n\s*\d+: /.test(execFileSync('/bin/ls', ['-lden', '--', path], {
                encoding: 'utf8', env: { LC_ALL: 'C' }, timeout: 500, stdio: ['ignore', 'pipe', 'ignore']
            }))) throw fail('it has an access control list');
            return;
        }
        if (!macos && process.platform !== 'linux') throw fail('other users can read it');
        // Nobody else could write here, so making the directory private loses nothing.
        const fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
        try {
            const before = fstatSync(fd);
            if (stat.dev !== before.dev || stat.ino !== before.ino || before.uid !== uid || (before.mode & 0o022)) throw fail('its permissions changed');
            if (macos && accessList(fd, path)) throw fail('it has an access control list');
            fchmodSync(fd, 0o700);
            if (macos && accessList(fd, path)) throw fail('it has an access control list');
            const after = lstatSync(path);
            if (!after.isDirectory() || after.dev !== before.dev || after.ino !== before.ino || after.uid !== uid || (after.mode & 0o077)) {
                throw fail('its permissions changed');
            }
        } finally { closeSync(fd); }
    } catch (e) {
        if (e instanceof LookupFailure) throw e;
        throw fail('its private directory permissions could not be verified');
    }
}

function checkWindows(family: Family, path: string) {
    // Windows mode bits do not describe who can read or write the handoff.
    const shell = join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
    const variable = 'COPILOT_' + family.key.toUpperCase().replace(/[^A-Z0-9_]/g, '_') + '_CHECK_DIR';
    execFileSync(shell, ['-NoProfile', '-NonInteractive', '-Command', `
        $ErrorActionPreference = 'Stop'
        $sid = [System.Security.Principal.SecurityIdentifier]
        $user = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
        $trusted = @($user, 'S-1-5-18', 'S-1-5-32-544')
        $acl = Get-Acl -LiteralPath $env:${variable}
        if ($acl.GetOwner($sid).Value -notin $trusted) { exit 1 }
        $rules = $acl.GetAccessRules($true, $true, $sid)
        if (!$rules.Count) { exit 1 }
        foreach ($rule in $rules) {
            if ($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference.Value -notin $trusted -and
                !($rule.IdentityReference.Value -eq 'S-1-3-0' -and ($rule.PropagationFlags -band 2))) { exit 1 }
        }`], { env: { ...process.env, [variable]: path }, windowsHide: true, timeout: 5000, stdio: 'ignore' });
}

export function rendezvous(family: Family, home: string, session: string, bundle: string) {
    const base = join(home, family.names.start);
    privateDirectory(family, base);
    const group = createHash('sha256').update(JSON.stringify([process.ppid, session.toLowerCase(), bundle])).digest('hex');
    const dir = join(base, group);
    privateDirectory(family, dir);
    return dir;
}

export function handoffFailure(family: Family) {
    return new LookupFailure(`${family.label} could not read the plugins.json inventory reply in ${family.names.start}, so open the Copilot session log.`);
}

export async function requestInventory(family: Family, dir: string) {
    const request = join(dir, process.pid + '-' + randomUUID());
    privateDirectory(family, request);
    try {
        for (let i = 0; i < 200; i++) {
            try {
                const plugins: unknown = JSON.parse(readFileSync(join(request, 'plugins.json'), 'utf8'));
                if (!validPlugins(plugins)) throw handoffFailure(family);
                return plugins;
            } catch (e) {
                if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw handoffFailure(family);
            }
            await delay(25);
        }
        throw handoffFailure(family);
    } finally {
        try { rmSync(request, { recursive: true, force: true }); } catch { throw handoffFailure(family); }
        try { rmdirSync(dir); } catch { /* Another startup can share the directory. */ }
    }
}

export async function replyInventory(dir: string, plugins: InstalledPlugin[]) {
    const snapshot = JSON.stringify(plugins.map(({ name, marketplace, rootPath, enabled, version, source, installed, directSourceId }) =>
        ({ name, marketplace, rootPath, enabled, version, source, installed, directSourceId })));
    for (let i = 0; i < 200; i++) {
        let sent = false;
        for (const item of readdirSync(dir, { withFileTypes: true })) {
            const match = /^(\d+)-[0-9a-f-]{36}$/.exec(item.name);
            if (!match || !item.isDirectory()) continue;
            const request = join(dir, item.name);
            try { process.kill(Number(match[1]), 0); } catch { continue; }
            const tmp = join(request, randomUUID());
            try {
                writeFileSync(tmp, snapshot, { flag: 'wx', mode: 0o600 });
                renameSync(tmp, join(request, 'plugins.json'));
                sent = true;
            } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
        }
        if (sent) return;
        await delay(25);
    }
}
