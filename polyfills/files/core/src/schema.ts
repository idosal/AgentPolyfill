import { LocalError } from '../../../tasks/core/src/untrusted.ts';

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

/** Whether arguments hold something shaped like a file (the extension's `FileInput`) where the schema takes one, or doesn't say what it takes. */
export function holdsFile(schema: Json, args: Json): boolean {
    if (!marksFiles(schema)) return false;
    function contains(node: unknown, value: unknown): boolean {
        if (!isObject(node)) return isFile(value);
        if (!marksFiles(node) && !JSON.stringify(node).includes('"$ref"')) return false;
        if (Object.hasOwn(node, MARK)) return isFile(value);
        const { properties, items, $defs, definitions, anyOf, oneOf, ...rest } = node;
        if (marksFiles(rest) || JSON.stringify(rest).includes('"$ref"')) return isFile(value);
        const alternatives = anyOf ?? oneOf;
        if (Array.isArray(alternatives)) {
            const branch = alternatives.filter(s => isObject(s) && (s.type === 'integer' ? 'number' : s.type) === kind(value));
            return branch.length === 1 ? contains(branch[0], value) : isFile(value);
        }
        if (Array.isArray(value) && items) return value.some(v => contains(items, v));
        if (isObject(properties) && isObject(value)) return Object.entries(value).some(([k,v]) =>
            Object.hasOwn(properties,k) ? contains(properties[k], v) : isFile(v));
        return isFile(value);
    }
    return contains(schema, args);
}
function isFile(v: unknown, depth = 0): boolean {
    if (depth > 64 || typeof v !== 'object' || v === null) return false;
    if (isObject(v) && typeof v.mimeType === 'string' && typeof v.size === 'number' && typeof v.id === 'string') return true;
    return Object.values(v).some((x) => isFile(x, depth + 1));
}

export type FileSlot = { accept?: string[]; maxSize?: number; digest: boolean };
type Node = { model: unknown; bind: (value: unknown, visit: Visit, at: string[]) => unknown };
type Visit = (path: string, slot: FileSlot, at: string[]) => Json;
const unsupported = (): never => { throw new LocalError('This tool uses an unsupported or ambiguous file argument schema'); };
const unmarked = (model: unknown): Node => ({ model, bind: value => value });
const handle = { type: 'object', properties: { localPath: { type: 'string', minLength: 1, description: 'Local file path. Use an absolute path unless the host supplies the session working directory.' } }, required: ['localPath'], additionalProperties: false };

function kind(value: unknown) {
    return Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
}

function compile(schema: unknown): Node {
    if (!marksFiles(schema)) return unmarked(schema);
    if (!isObject(schema)) return unsupported();
    if (Object.hasOwn(schema, MARK)) {
        const desc = schema[MARK];
        if (!isObject(desc) || schema.type !== 'object') return unsupported();
        const { accept, maxSize } = desc;
        if (accept !== undefined && (!Array.isArray(accept) || !accept.every(a => typeof a === 'string' && /^(?:\.[a-z0-9.+_-]+|\*\/\*|[a-z0-9!#$&^_.+-]+\/(?:\*|[a-z0-9!#$&^_.+-]+))$/i.test(a)))) return unsupported();
        if (maxSize !== undefined && (typeof maxSize !== 'number' || !Number.isSafeInteger(maxSize) || maxSize < 0)) return unsupported();
        const slot = { accept, maxSize, digest: Array.isArray(schema.required) && schema.required.includes('digest') };
        return { model: handle, bind(value, visit, at) {
            if (!isObject(value) || Object.keys(value).length !== 1 || typeof value.localPath !== 'string' || !value.localPath) throw new LocalError('A file argument needs one localPath containing a local file path');
            return visit(value.localPath, slot, at);
        } };
    }
    // Refuse constructs whose evaluation could apply another file schema to this value.
    const { properties, items, anyOf, oneOf, ...rest } = schema;
    if (marksFiles(rest) || ['$ref', '$dynamicRef', 'allOf', 'if', 'not', 'patternProperties', 'prefixItems', 'contains', 'dependentSchemas'].some(k => Object.hasOwn(rest, k))) return unsupported();
    if (anyOf || oneOf) {
        const alternatives = anyOf ?? oneOf;
        if ((anyOf && oneOf) || properties || items || !Array.isArray(alternatives)) return unsupported();
        const byKind = new Map<string, Node>();
        const models = alternatives.map(s => {
            if (!isObject(s) || typeof s.type !== 'string' || !['string','object','array','number','integer','boolean','null'].includes(s.type)) return unsupported();
            const type = s.type === 'integer' ? 'number' : s.type;
            if (byKind.has(type)) return unsupported();
            const node = compile(s);
            byKind.set(type, node);
            return node.model;
        });
        return { model: { ...rest, [anyOf ? 'anyOf' : 'oneOf']: models }, bind(value, visit, at) {
            const node = byKind.get(kind(value));
            if (!node) throw new LocalError('A file argument does not match an offered alternative');
            return node.bind(value, visit, at);
        } };
    }
    if (items && !properties && schema.type === 'array') {
        const node = compile(items);
        return { model: { ...rest, items: node.model }, bind(value, visit, at) {
            if (!Array.isArray(value)) throw new LocalError('A file list must be an array');
            return value.map((v, i) => node.bind(v, visit, [...at, String(i)]));
        } };
    }
    if (!isObject(properties) || items || schema.type !== 'object') return unsupported();
    const nodes = new Map(Object.entries(properties).map(([name, s]) => [name, compile(s)]));
    return { model: { ...rest, properties: Object.fromEntries([...nodes].map(([k, n]) => [k, n.model])) }, bind(value, visit, at) {
        if (!isObject(value)) throw new LocalError('Expected an object containing the file arguments');
        if (Array.isArray(schema.required) && schema.required.some(k => typeof k === 'string' && !Object.hasOwn(value, k))) throw new LocalError('A required argument is missing');
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, nodes.get(k)?.bind(v, visit, [...at, k]) ?? v]));
    } };
}

// A sibling can reference a marked property without containing a mark of its own.
// Until references are resolved, presenting that sibling verbatim would lose the binding.
function fileSchema(schema: Json): Node {
    if (!marksFiles(schema)) return unmarked(schema);
    const hasReference = (value: unknown, depth = 0): boolean => {
        if (!value || typeof value !== 'object') return false;
        if (depth > 64) return unsupported();
        if (isObject(value) && (typeof value.$ref === 'string' || typeof value.$dynamicRef === 'string' || typeof value.$recursiveRef === 'string')) return true;
        return Object.values(value).some(child => hasReference(child, depth + 1));
    };
    if (hasReference(schema)) return unsupported();
    return compile(schema);
}

export function modelSchema(schema: Json): Json {
    return fileSchema(schema).model as Json;
}

export function bindFiles(schema: Json, args: Json, visit: Visit): Json {
    if (holdsFile(schema, args)) throw new LocalError('Use a localPath for a file argument. File bytes and FileInput objects cannot be supplied by the model');
    return fileSchema(schema).bind(args, visit, []) as Json;
}
