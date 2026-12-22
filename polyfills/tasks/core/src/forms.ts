import { secrets } from './untrusted.ts';

type Json = Record<string, unknown>;
const object = (x: unknown): x is Json => !!x && typeof x === 'object' && !Array.isArray(x);
const formRules = new Set(['type', 'properties', 'required', 'additionalProperties', '$schema']);
const fieldRules = new Set(['type', 'title', 'description', 'default', 'enum', 'enumNames', 'oneOf', 'anyOf', 'items', 'const', 'format', 'minLength', 'maxLength', 'minimum', 'maximum', 'minItems', 'maxItems', 'uniqueItems']);

/** Whether text is a full date (RFC 3339) that the calendar has. */
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
/**
 * The string formats of form mode elicitation, as said to the person, and a check that refuses only what is
 * plainly not one: addresses and URIs may hold non-ASCII characters, and a date and time a space for its "T".
 */
const FORMATS: Record<string, { is: string; fits: (s: string) => boolean }> = {
    email: { is: 'an email address, as name@example.com', fits: (s) => /^(?:[^\s@]+|".+")@[^\s@]+$/.test(s) },
    uri: { is: 'a full URI, as https://example.com/page', fits: (s) => /^[a-z][a-z\d+.-]*:\S*$/i.test(s) },
    date: { is: 'a date, as 2026-03-31', fits: isDate },
    'date-time': {
        is: 'a date and time with its zone, as 2026-03-31T09:30:00Z',
        fits: (s) => isDate(s.slice(0, 10)) && /^[t ](?:[01]\d|2[0-3]):[0-5]\d:(?:[0-5]\d|60)(?:\.\d+)?(?:z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i.test(s.slice(10))
    }
};
const formatOf = (field: unknown) => object(field) && typeof field.format === 'string' && Object.hasOwn(FORMATS, field.format) ? FORMATS[field.format] : undefined;

/** What a field takes, for a host that draws its own text input: nothing when the field names no format. */
export const formatText = (field: unknown): string | undefined => formatOf(field)?.is;

function supported(field: unknown, depth = 0): boolean {
    if (!object(field) || depth > 2 || Object.keys(field).some((key) => !fieldRules.has(key))) return false;
    if (field.format !== undefined && !formatOf(field)) return false;
    if (!['string', 'integer', 'number', 'boolean', 'array', undefined].includes(field.type as string | undefined)) return false;
    if (field.type === 'array' && !supported(field.items, depth + 1)) return false;
    return ['oneOf', 'anyOf'].every((key) => field[key] === undefined || (Array.isArray(field[key]) && field[key].every((option) => supported(option, depth + 1))));
}

function valid(value: unknown, field: Json): boolean {
    if ('const' in field && value !== field.const) return false;
    if (Array.isArray(field.enum) && !field.enum.includes(value)) return false;
    if (Array.isArray(field.oneOf) && field.oneOf.filter((option) => valid(value, option as Json)).length !== 1) return false;
    if (Array.isArray(field.anyOf) && !field.anyOf.some((option) => valid(value, option as Json))) return false;
    if (typeof value === 'string' && formatOf(field)?.fits(value) === false) return false;
    if (field.type === 'boolean') return typeof value === 'boolean';
    const bounded = (n: number, min: unknown, max: unknown) => (typeof min !== 'number' || n >= min) && (typeof max !== 'number' || n <= max);
    if (field.type === 'string') return typeof value === 'string' && bounded([...value].length, field.minLength, field.maxLength);
    if (field.type === 'number' || field.type === 'integer') return typeof value === 'number' && Number.isFinite(value) && (field.type !== 'integer' || Number.isInteger(value)) && bounded(value, field.minimum, field.maximum);
    if (field.type === 'array') return Array.isArray(value) && bounded(value.length, field.minItems, field.maxItems) && (field.uniqueItems !== true || new Set(value.map((x) => JSON.stringify(x))).size === value.length) && value.every((x) => valid(x, field.items as Json));
    return true;
}

export function supportsForm(requested: Json): boolean {
    const properties = object(requested.properties) ? requested.properties : {};
    return Object.keys(requested).every((key) => formRules.has(key)) &&
        (requested.additionalProperties === undefined || typeof requested.additionalProperties === 'boolean') &&
        (requested.properties === undefined || object(requested.properties)) &&
        (requested.required === undefined || (Array.isArray(requested.required) &&
            requested.required.every((key) => typeof key === 'string' && Object.hasOwn(properties, key)))) &&
        Object.values(properties).every((field) => supported(field)) && !secrets.holds(requested);
}

export function validateFormAnswer(data: unknown, requested: Json): Json | undefined {
    const properties = object(requested.properties) ? requested.properties : {};
    const required = Array.isArray(requested.required) ? requested.required : [];
    if (!object(data) || required.some((key) => !Object.hasOwn(data, key)) ||
        Object.entries(data).some(([key, value]) => !Object.hasOwn(properties, key) || !valid(value, properties[key] as Json))) return;
    return data;
}

/** Why `validateFormAnswer` refused an answer, for the person: with the format a field takes, where that is what it misses. */
export function misfit(data: unknown, requested: Json, said = 'the answer did not match the requested form'): string {
    const fields = object(requested.properties) && object(data) ? Object.entries(requested.properties) : [];
    const missed = fields.find(([key, field]) => {
        const value = (data as Json)[key];
        return typeof value === 'string' && formatOf(field)?.fits(value) === false;
    });
    return missed ? `${said}: ${JSON.stringify(missed[0])} has to be ${formatText(missed[1])}` : said;
}
