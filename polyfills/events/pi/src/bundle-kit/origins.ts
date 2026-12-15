import { createHash } from 'node:crypto';
import { packageOf } from './package.ts';
import { readPiEntries } from '../pi-config.ts';

// Only installed extensions can contribute bundled work. A personal or project
// override, including one with the same endpoint, cannot inherit that work.
export function piOrigins(options: Parameters<typeof readPiEntries>[0]) {
    const rows = options.registered ?? [];
    const registered = new Map<string, typeof rows[number] | undefined>();
    for (const row of rows) registered.set(row.name, registered.has(row.name) ? undefined : row);
    const origins = new Map<string, string>();
    for (const [name, entry] of readPiEntries(options).entries) {
        if (entry.source !== 'extension') continue;
        const row = registered.get(name);
        if (!row || !('extensionPath' in row) || typeof row.extensionPath !== 'string') continue;
        const pkg = packageOf(row.extensionPath);
        if (pkg) origins.set(name, createHash('sha256').update(pkg.name + '\0' + pkg.root).digest('hex'));
    }
    return origins;
}
