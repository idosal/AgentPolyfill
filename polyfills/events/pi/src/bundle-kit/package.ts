import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, matchesGlob, relative, resolve } from 'node:path';

export type Package = { name: string; root: string };

const packageName = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;

// Pi accepts file paths and glob patterns. A declared extension directory
// contributes its index, or its immediate extension files and child indexes.
function declares(root: string, entries: unknown, path: string): boolean {
    if (!Array.isArray(entries) || !entries.every(e => typeof e === 'string')) return false;
    const matches = (candidate: string, pattern: string) => matchesGlob(candidate, resolve(root, pattern));
    const exact = (pattern: string) => resolve(root, pattern) === path;
    if (entries.some(e => e.startsWith('-') && exact(e.slice(1)))) return false;
    if (!entries.some(e => e.startsWith('+') && exact(e.slice(1))) &&
        entries.some(e => e.startsWith('!') && (matches(path, e.slice(1)) || matchesGlob(basename(path), e.slice(1))))) return false;
    return entries.filter(e => !/^[!+-]/.test(e)).some(e => {
        if (matches(path, e)) return true;
        for (let dir = dirname(path); dir !== root && dir !== dirname(dir); dir = dirname(dir)) {
            if (!matches(dir, e)) continue;
            const rel = relative(dir, path);
            if (rel.split(/[/\\]/).some(s => s.startsWith('.') || s === 'node_modules')) continue;
            const index = ['index.ts', 'index.js'].map(f => join(dir, f)).find(existsSync);
            if (index) return path === index;
            return dirname(path) === dir || (dirname(dirname(path)) === dir && /^index\.(js|ts)$/.test(basename(path)));
        }
        return false;
    });
}

// A nested package and a dependency each have their own declarations. The
// canonical extension path also prevents a link from lending a package origin.
export function packageOf(entry: string, bundle = false, excluded?: ReadonlySet<string>): (Package & { path: string }) | undefined {
    try {
        const path = realpathSync(entry);
        if (excluded?.has(path)) return;
        for (let dir = dirname(path); dir !== dirname(dir); dir = dirname(dir)) {
            if (basename(dir) === 'node_modules') return;
            const manifest = join(dir, 'package.json');
            if (!existsSync(manifest)) continue;
            const stat = statSync(manifest);
            if (!stat.isFile() || stat.size > 1024 * 1024) return;
            const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
            const entries = pkg.pi?.extensions;
            if (!pkg.pi) continue;
            if (typeof pkg.name !== 'string' || pkg.name.length > 214 || !packageName.test(pkg.name)) return;
            if (bundle ? !Array.isArray(entries) || !entries.some(e => typeof e === 'string' && resolve(dir, e) === path) : !declares(dir, entries, path)) return;
            return { root: dir, name: pkg.name, path };
        }
    } catch { /* No verified package origin. */ }
}
