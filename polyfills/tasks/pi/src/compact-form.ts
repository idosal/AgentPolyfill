import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { formatText, misfit, validateFormAnswer } from '../../core/src/forms.ts';
import type { FormAnswer } from '../../core/src/host.ts';
import { exact } from '../../core/src/untrusted.ts';

type Json = Record<string, unknown>;
type Scalar = string | number | boolean;
type Choice = { value: Scalar; label: string };
type Field = { name: string; label: string; type: string; choices?: Choice[] };
const object = (x: unknown): x is Json => !!x && typeof x === 'object' && !Array.isArray(x);
const scalar = (x: unknown): x is Scalar => typeof x === 'string' || typeof x === 'boolean' || typeof x === 'number' && Number.isFinite(x);
const quoted = (s: Scalar) => exact(JSON.stringify(s)).text;

// Keep the core's attribution on its own line and quote the entire publisher message.
export function questionText(message: string): string {
    const boundary = message.indexOf('\n\n');
    if (boundary < 0) return quoted(message);
    return message.slice(0, boundary) + '\n' + quoted(message.slice(boundary + 2));
}

const unanswered: FormAnswer = { unavailable: 'no answer was submitted' };
const invalid: FormAnswer = { unavailable: 'the answer did not match the requested form' };

function fieldChoices(rule: Json): Choice[] | undefined {
    const choices: Choice[] = [];
    function add(value: unknown, title?: unknown) {
        if (!scalar(value) || (title !== undefined && typeof title !== 'string')) return false;
        const label = typeof title === 'string' && title !== value ? quoted(title) + ' (' + quoted(value) + ')' : quoted(value);
        choices.push({ value, label });
        return true;
    }
    if (Array.isArray(rule.enum) && !('oneOf' in rule)) {
        const names = rule.enumNames;
        if (names !== undefined && (!Array.isArray(names) || names.length !== rule.enum.length)) return;
        if (!rule.enum.every((value, index) => add(value, names?.[index]))) return;
    } else if (Array.isArray(rule.oneOf) && !('enum' in rule) && !('enumNames' in rule)) {
        if (!rule.oneOf.every(option => object(option) && Object.keys(option).every(k => k === 'const' || k === 'title') && add(option.const, option.title))) return;
    } else if (rule.type === 'boolean' && !('enum' in rule || 'enumNames' in rule || 'oneOf' in rule)) {
        return [{ value: true, label: 'Yes' }, { value: false, label: 'No' }];
    }
    if (choices.length && choices.length <= 8 && new Set(choices.map(c => c.value)).size === choices.length) return choices;
}

// Offer only metadata we can represent in the compact dialog. The full schema is still
// available to the existing review path, and validation always uses the original.
function compactField(name: string, rule: unknown, required: boolean): Field | undefined {
    if (!object(rule)) return;
    const type = rule.type;
    const choices = fieldChoices(rule);
    if (type !== 'string' && type !== 'integer' && type !== 'number' && type !== 'boolean' && !(type === undefined && choices)) return;
    const keys = ['type', 'title', 'description', 'default'];
    if (choices) keys.push('enum', 'enumNames', 'oneOf');
    const limits = type === 'string' ? ['minLength', 'maxLength'] : type === 'number' || type === 'integer' ? ['minimum', 'maximum'] : [];
    if (type === 'string') keys.push('format');
    if (Object.keys(rule).some(k => !keys.includes(k) && !limits.includes(k))) return;
    if (rule.title !== undefined && typeof rule.title !== 'string' || rule.description !== undefined && typeof rule.description !== 'string') return;
    const label = [quoted(name)];
    if (typeof rule.title === 'string' && rule.title !== name) label.push(quoted(rule.title));
    if (typeof rule.description === 'string') label.push(quoted(rule.description));
    if (!choices && type !== 'string') label.push(type === 'integer' ? 'whole number' : 'number');
    const format = formatText(rule);
    if (!choices && format) label.push(format);
    for (const key of limits) {
        if (!(key in rule)) continue;
        if (typeof rule[key] !== 'number' || !Number.isFinite(rule[key])) return;
        const unit = type === 'string' ? ' characters' : '';
        label.push((key.startsWith('min') ? 'at least ' : 'at most ') + rule[key] + unit);
    }
    if (!required) label.push('optional');
    return { name, label: label.join(' · '), type: String(type), choices };
}

// Pi's multiline editor has no signal option. Release the task when its session or
// tool call ends, even if the editor is still waiting for someone to dismiss it.
async function editLines(ctx: ExtensionContext, title: string, signal?: AbortSignal): Promise<string | undefined> {
    if (!signal) return ctx.ui.editor(title);
    if (signal.aborted) return;
    let onAbort: () => void;
    const stopped = new Promise<undefined>(resolve => { onAbort = () => resolve(undefined); });
    signal.addEventListener('abort', onAbort!, { once: true });
    try {
        return await Promise.race([ctx.ui.editor(title), stopped]);
    } finally {
        signal.removeEventListener('abort', onAbort!);
    }
}

function readValue(field: Field, line: string): Scalar | undefined {
    if (field.choices) {
        const answer = line.trim().toLowerCase();
        if (field.type === 'boolean' && field.choices[0].label === 'Yes') {
            if (answer === 'yes') return true;
            if (answer === 'no') return false;
        }
        if (/^[1-8]$/.test(answer)) return field.choices[Number(answer) - 1]?.value;
        return;
    }
    if (field.type === 'string') return line;
    const text = line.trim();
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return Number(text);
}

/** Undefined means the form needs the full review. A dismissed dialog stays unanswered. */
export async function askCompact(ctx: ExtensionContext, question: string, schema: Json, signal?: AbortSignal): Promise<FormAnswer | undefined> {
    if (!object(schema.properties)) return;
    const entries = Object.entries(schema.properties);
    if (!entries.length || entries.length > 4) return;
    const fields: Field[] = [];
    for (const [name, rule] of entries) {
        const field = compactField(name, rule, Array.isArray(schema.required) && schema.required.includes(name));
        if (!field) return;
        fields.push(field);
    }
    const [first] = fields;
    const single = fields.length === 1;
    const legend = fields.map((f, i) => {
        if (single) return f.label;
        const options = f.choices?.map((c, j) => (j + 1) + ' ' + c.label).join(', ');
        return `${i + 1}. ${f.label}${options ? ' — ' + options : ''}`;
    });
    const hint = single ? 'Submit to send your answer.' : 'Enter one answer per line. Use a choice number for a list. Leave optional lines blank.\nShift+Enter adds a line. Submit to send your answers.';
    const title = ['MCP task input', question, ...legend, hint].join('\n');
    const options = single && first.choices?.map(c => c.label);
    // Long questions, labels and choice lists need the full paged display.
    if ([title, ...(options || [])].join('\n').split('\n').reduce((n, line) => n + Math.max(1, Math.ceil([...line].length / 40)), 0) > 16) return;
    const answers: Json = Object.create(null);
    if (options) {
        const picked = await ctx.ui.select(title, ['Decline', ...options], { signal });
        if (signal?.aborted || picked === undefined) return unanswered;
        if (picked === 'Decline') return { action: 'decline' };
        const choice = first.choices!.find(c => c.label === picked);
        if (!choice) return invalid;
        answers[first.name] = choice.value;
    } else {
        const input = single ? await ctx.ui.input(title, undefined, { signal }) : await editLines(ctx, title, signal);
        if (signal?.aborted || input === undefined || input === '') return unanswered;
        if (input.length > 6000) return invalid;
        const lines = single ? [input] : input.split(/\r?\n/);
        if (lines.length > fields.length) return invalid;
        for (const [i, line] of lines.entries()) {
            if (!line.length) continue;
            const field = fields[i];
            const value = readValue(field, line);
            if (value === undefined) return invalid;
            answers[field.name] = value;
        }
    }
    if (!Object.keys(answers).length) return unanswered;
    const content = validateFormAnswer({ ...answers }, schema);
    return content ? { action: 'accept', content } : { unavailable: misfit({ ...answers }, schema) };
}
