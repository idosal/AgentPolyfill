import { dirname, normalize, sep } from 'node:path';

// Walk only the components under the trusted Codex home, checking parents first.
export function stateDirectories(leaf: string, subpath: string): string[] {
    const dirs = [];
    let dir = leaf;
    for (const part of normalize(subpath).split(sep)) {
        if (!part || part === '.') continue;
        dirs.unshift(dir);
        dir = dirname(dir);
    }
    return dirs;
}
