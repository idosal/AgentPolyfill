import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';

export function copilotCommand(platform = process.platform, path = process.env.PATH ?? ''): [string, ...string[]] {
    if (platform !== 'win32') return ['copilot'];
    for (const entry of path.split(';')) {
        const dir = entry.replace(/^"(.*)"$/, '$1');
        if (!isAbsolute(dir)) continue;
        const exe = join(dir, 'copilot.exe');
        if (existsSync(exe)) return [exe];
        if (!existsSync(join(dir, 'copilot.cmd'))) continue;
        // npm places global shims in the prefix and project shims in node_modules/.bin.
        const modules = basename(dir).toLowerCase() === '.bin' ? dirname(dir) : join(dir, 'node_modules');
        const pkg = join(modules, '@github', 'copilot');
        const manifest = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'));
        if (manifest.name === '@github/copilot' && typeof manifest.bin?.copilot === 'string') {
            return [process.execPath, join(pkg, manifest.bin.copilot)];
        }
        break;
    }
    throw Error('Copilot CLI was not found on PATH.');
}
