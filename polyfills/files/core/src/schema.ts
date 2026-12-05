// File arguments. A server marks one with `x-mcp-file` in a tool's input schema. This client doesn't
// send files, so a marked branch is left out of what a model is shown (K6), and a call that tries to
// fill one by hand isn't made (K7).

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const MARK = 'x-mcp-file';

/** Whether a schema marks a file argument anywhere. */
export function marksFiles(schema: unknown, depth = 0): boolean {
    if (typeof schema !== 'object' || schema === null) return false;
    // Too deep to tell.
    if (depth > 64) return true;
    if (isObject(schema) && Object.hasOwn(schema, MARK)) return true;
    return Object.values(schema).some((v) => marksFiles(v, depth + 1));
}

/**
 * A tool's input schema without its file arguments, or nothing if the tool can't be called without one.
 * A local definition that can only be filled with a file takes the branches that use it along.
 */
export function withoutFiles(schema: unknown): Json | undefined {
    if (!isObject(schema)) return undefined;
    if (!marksFiles(schema)) return schema;
    const defs = ['$defs', 'definitions'].flatMap((k) => (isObject(schema[k]) ? Object.keys(schema[k]).map((name) => ({ k, name })) : []));
    const gone = new Set<string>();
    const ref = (k: string, name: string) => `#/${k}/${name.replace(/~/g, '~0').replace(/\//g, '~1')}`;

    const strip = (v: unknown, depth: number): unknown => {
        if (!isObject(v)) return v;
        if (depth > 64 || Object.hasOwn(v, MARK) || (typeof v.$ref === 'string' && gone.has(v.$ref))) return undefined;
        const out: Json = { ...v };
        for (const key of ['anyOf', 'oneOf']) {
            if (!Array.isArray(v[key])) continue;
            const left = v[key].map((b) => strip(b, depth + 1)).filter((b) => b !== undefined);
            if (!left.length) return undefined;
            out[key] = left;
        }
        if (Array.isArray(v.allOf)) {
            const left = v.allOf.map((b) => strip(b, depth + 1));
            if (left.includes(undefined)) return undefined;
            out.allOf = left;
        }
        for (const key of ['items', 'additionalProperties']) {
            if (!isObject(v[key])) continue;
            const left = strip(v[key], depth + 1);
            if (left === undefined && key === 'items') return undefined;
            out[key] = left ?? false;
        }
        if (isObject(v.properties)) {
            const required = Array.isArray(v.required) ? v.required : [];
            const properties: Json = {};
            for (const [name, p] of Object.entries(v.properties)) {
                const left = strip(p, depth + 1);
                if (left !== undefined) properties[name] = left;
                else if (required.includes(name)) return undefined;
            }
            out.properties = properties;
        }
        return out;
    };

    // Definitions can use each other: repeat until none more turns out to need a file. A schema that takes more
    // rounds than any written by hand isn't worth the time.
    for (let changed = true, round = 0; changed; round++) {
        if (round > 20) return undefined;
        changed = false;
        for (const { k, name } of defs) {
            if (!gone.has(ref(k, name)) && strip((schema[k] as Json)[name], 1) === undefined) {
                gone.add(ref(k, name));
                changed = true;
            }
        }
    }
    const out = strip(schema, 0) as Json | undefined;
    if (!out) return undefined;
    for (const k of ['$defs', 'definitions']) if (isObject(schema[k])) out[k] = Object.fromEntries(Object.entries(schema[k]).flatMap(([name, d]) => (gone.has(ref(k, name)) ? [] : [[name, strip(d, 1)]])));
    // Somewhere else in it, such as under `if` or `prefixItems`: what it would be without the file isn't known.
    return marksFiles(out) ? undefined : out;
}

/** Whether arguments hold something shaped like a file (the extension's `FileInput`) where the schema takes one, or doesn't say what it takes. */
export function holdsFile(schema: Json, args: Json): boolean {
    if (!marksFiles(schema)) return false;
    const { properties: given, $defs, definitions, ...rest } = schema;
    const properties = isObject(given) ? given : {};
    // A mark under `allOf` and the like can be about any argument.
    const anywhere = marksFiles(rest) || JSON.stringify(rest).includes('"$ref"');
    const takesOne = (name: string) => anywhere || !Object.hasOwn(properties, name) || marksFiles(properties[name]) || JSON.stringify(properties[name]).includes('"$ref"');
    return Object.entries(args).some(([name, v]) => takesOne(name) && isFile(v));
}
function isFile(v: unknown, depth = 0): boolean {
    if (depth > 64 || typeof v !== 'object' || v === null) return false;
    if (isObject(v) && typeof v.mimeType === 'string' && typeof v.size === 'number' && typeof v.id === 'string') return true;
    return Object.values(v).some((x) => isFile(x, depth + 1));
}
