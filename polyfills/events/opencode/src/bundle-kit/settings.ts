import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { familyOff, type Family } from '../../../core/src/bundle/family.ts';
import { readSettings } from '../../../core/src/bundle/settings.ts';

export type BundleOptions = {
    /** URL of the shipped server or terminal module. */
    moduleUrl: string;
    /** Omit to read { name, version } from version.json beside the module. */
    release?: { name: string; version: string };
    stateEnv?: string;
    /** Environment for an owner runtime. */
    environment?(owner: string): NodeJS.ProcessEnv;
    /** Whether this owner has work to restore on plugin.updated. */
    resume?(stateFolder: string): boolean;
    /** One sentence explaining what turning this family on allows. */
    explain(ownerLabel: string): string;
};

export const ownerKey = (owner: string) => createHash('sha256').update(owner).digest('hex');
/** Keep an owner label on one line, including when OpenCode accepts a control or a delimiter in its ID. */
export const ownerLabel = (owner: string) => owner.replace(/[^A-Za-z0-9._@/ -]/gu, (c) => '\\u{' + c.codePointAt(0)!.toString(16) + '}');

export const bundleSettings = (family: Family, folder: string) =>
    readSettings(join(folder, 'bundle.json'), { ask: family.askDefault });
export const choicePath = (family: Family, base: string, owner: string) =>
    join(base, family.names.choices, ownerKey(owner), 'answer');

export function stateDir(family: Family, stateEnv?: string, env = process.env) {
    if (stateEnv && env[stateEnv]) return env[stateEnv]!;
    return join(env.XDG_DATA_HOME || join(env.HOME || homedir(), '.local', 'share'), 'opencode', family.names.state);
}

export function readChoice(file: string): boolean | undefined {
    try {
        const stat = lstatSync(file);
        return stat.isFile() && stat.size === 3 && readFileSync(file, 'utf8') === 'on\n';
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'ENOENT' ? undefined : false;
    }
}

export function off(family: Family, options?: Record<string, unknown>) {
    const scoped = options?.[family.key];
    return familyOff(family, process.env) || options?.off === true ||
        (typeof scoped === 'object' && scoped !== null && 'off' in scoped && scoped.off === true);
}

export const copyFolder = (options: BundleOptions) => dirname(fileURLToPath(options.moduleUrl));

function packageAt(file: string): { name?: unknown; version?: unknown } | undefined {
    try {
        if (!lstatSync(file).isFile()) return;
        const value = JSON.parse(readFileSync(file, 'utf8'));
        if (value !== null && typeof value === 'object' && !Array.isArray(value)) return value;
    } catch { return undefined; }
}

export function copyVersion(family: Family, options: BundleOptions) {
    const marker = options.release ?? packageAt(join(copyFolder(options), 'version.json'));
    if (marker?.name === family.marker && typeof marker.version === 'string' && marker.version) return marker.version;
}

export function ownerPackage(folder: string, family: Family, owner: string) {
    // Authors may install the module deeper than the manifest's default copy folder.
    const expected = family.names.copy;
    const aboveCopy = expected.split('/').reduce(root => dirname(root), folder);
    if (join(aboveCopy, expected) === folder) {
        const pkg = packageAt(join(aboveCopy, 'package.json'));
        if (pkg) return { root: aboveCopy, name: typeof pkg.name === 'string' ? pkg.name : owner };
    }
    let root = folder;
    for (;;) {
        const pkg = packageAt(join(root, 'package.json'));
        if (pkg) return { root, name: typeof pkg.name === 'string' ? pkg.name : owner };
        const next = dirname(root);
        if (next === root) return { root: undefined, name: owner };
        root = next;
    }
}
