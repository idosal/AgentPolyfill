// The service needs a host inventory before its one opportunity to register tools.
// A fresh request directory binds the reply to this service startup.
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { userInfo } from 'node:os';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import type { Family } from '../../../core/src/bundle/family.ts';
import type { InstalledPlugin } from './plugin-servers.ts';

export function privateDirectory(family: Family, path: string) {
    if (!isAbsolute(path)) throw Error(family.label + ' requires an absolute directory.');
    mkdirSync(path, { mode: 0o700, recursive: true });
    const stat = lstatSync(path);
    if (!stat.isDirectory()) throw Error(family.label + ' requires a private directory.');
    if (process.platform !== 'win32') {
        if (stat.uid !== (process.getuid?.() ?? userInfo().uid) || (stat.mode & 0o077)) throw Error(family.label + ' requires a private directory.');
        if (process.platform === 'darwin' && /\n\s*\d+: /.test(execFileSync('/bin/ls', ['-lden', '--', path], { encoding: 'utf8', env: { LC_ALL: 'C' }, timeout: 500 }))) {
            throw Error(family.label + ' requires a directory without an ACL.');
        }
        return;
    }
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

export async function requestInventory(family: Family, dir: string) {
    const request = join(dir, process.pid + '-' + randomUUID());
    privateDirectory(family, request);
    try {
        for (let i = 0; i < 200; i++) {
            try { return JSON.parse(readFileSync(join(request, 'plugins.json'), 'utf8')) as InstalledPlugin[]; }
            catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
            await delay(25);
        }
        return [];
    } finally {
        rmSync(request, { recursive: true, force: true });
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
