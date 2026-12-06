import { plainObject } from './object.ts';

export type Family = {
    id: string;
    key: string;
    label: string;
    full: string;
    off: string;
    /** Other names of the global off switch that the family's adapters already read. */
    offAliases?: readonly string[];
    marker: string;
    askDefault: boolean;
    names: Record<string, string>;
};

export function defineFamily(value: unknown): Family {
    if (!plainObject(value)) throw Error('Expected a family object with an id.');
    function field(name: string, input: unknown, pattern: RegExp): string {
        if (typeof input !== 'string' || !pattern.test(input)) throw Error('Invalid family ' + name + '.');
        return input;
    }
    const token = /^[a-z][a-z0-9-]{0,31}$/;
    const plugin = /^[a-z0-9][a-z0-9._-]{0,63}$/;
    const id = field('id', value.id, token);
    const key = field('key', value.key, token);
    const label = field('label', value.label, /^[ -~]{1,32}$/);
    const full = field('full', value.full, plugin);
    const variable = /^[A-Z][A-Z0-9_]{0,63}$/;
    const off = field('off', value.off, variable);
    const aliases = value.offAliases ?? [];
    if (!Array.isArray(aliases) || aliases.length > 4) throw Error('Invalid family offAliases.');
    const offAliases = Object.freeze(aliases.map(alias => field('offAliases', alias, variable)));
    const marker = field('marker', value.marker, plugin);
    const { askDefault, names } = value;
    if (typeof askDefault !== 'boolean') throw Error('Invalid family askDefault.');
    if (!plainObject(names)) throw Error('Invalid family names.');
    const folders = Object.entries(names).map(([key, folder]) => {
        // A name is a folder, or a relative path of folders, under a root the host shell chooses.
        if (typeof folder !== 'string' || !folder || /\\|\.\.|\p{Cc}|^\/|\/$|\/\//u.test(folder)) throw Error('Invalid family names.');
        return [key, folder] as const;
    });
    return Object.freeze({ id, key, label, full, off, offAliases, marker, askDefault, names: Object.freeze(Object.fromEntries(folders)) });
}

/** Whether the family's global off switch is set to 1 under any of its names. */
export function familyOff(family: Family, env: Record<string, unknown>): boolean {
    return [family.off, ...(family.offAliases ?? [])].some(name => env[name] === '1');
}
