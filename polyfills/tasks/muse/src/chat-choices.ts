import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { supportsForm, validateFormAnswer } from '../../core/src/forms.ts';
import { exact, secrets } from '../../core/src/untrusted.ts';
import type { InputRequest, TaskState } from '../../core/src/protocol.ts';

type Json = Record<string, unknown>;
const object = (v: unknown): v is Json => v !== null && typeof v === 'object' && !Array.isArray(v);
const printable = (v: unknown, limit: number): v is string => typeof v === 'string' &&
    v.length > 0 && v.length <= limit && v.trim() === v && !v.includes('\n') && !exact(v).escaped;

function parseChoice(request: InputRequest) {
    const { mode, message, requestedSchema: schema } = request.params;
    if (request.method !== 'elicitation/create' || (mode !== undefined && mode !== 'form') ||
        !printable(message, 500) || secrets.holds(message) || !object(schema) || schema.type !== 'object' ||
        !object(schema.properties) || !Array.isArray(schema.required) || schema.required.length !== 1 ||
        Object.keys(schema.properties).length !== 1 || !supportsForm(schema)) return;
    const [field, rule] = Object.entries(schema.properties)[0];
    if (schema.required[0] !== field || !printable(field, 128) || !object(rule) || rule.type !== 'string') return;
    const options: { value: string; label: string }[] = [];
    if (Array.isArray(rule.enum) && rule.oneOf === undefined) {
        const labels = rule.enumNames ?? rule.enum;
        if (!Array.isArray(labels) || labels.length !== rule.enum.length || labels.length > 12) return;
        for (const [i, value] of rule.enum.entries()) {
            if (!printable(value, 128) || !printable(labels[i], 128)) return;
            options.push({ value, label: labels[i] });
        }
    } else if (Array.isArray(rule.oneOf) && rule.enum === undefined && rule.enumNames === undefined && rule.oneOf.length <= 12) {
        for (const variant of rule.oneOf) {
            if (!object(variant) || !printable(variant.const, 128) || !printable(variant.title, 128)) return;
            options.push({ value: variant.const, label: variant.title });
        }
    } else return;
    if (!options.length || new Set(options.map(o => o.value)).size !== options.length ||
        new Set(options.map(o => o.label.normalize('NFKC').toLowerCase())).size !== options.length ||
        options.some(o => !validateFormAnswer({ [field]: o.value }, schema))) return;
    return { message, field, options };
}

type Presented = { id: string; key: string; request: InputRequest; choice: NonNullable<ReturnType<typeof parseChoice>> };

export class ChoiceError extends Error {}

/** Scoped to one task and its original publisher connection for the lifetime of the handle. */
export class ChatChoices {
    private presented?: Presented;
    private attempted: Set<string>;

    constructor(attempted: string[] = []) { this.attempted = new Set(attempted); }

    get attemptedKeys() { return [...this.attempted]; }

    observe(state: TaskState) {
        const requests = state.status === 'input_required' ? state.inputRequests : undefined;
        const current = this.presented;
        if (current && requests && Object.hasOwn(requests, current.key) &&
            isDeepStrictEqual(requests[current.key], current.request)) return;
        this.presented = undefined;
        // Cap total distinct writes for a single job, including ambiguous deliveries.
        if (!requests || this.attempted.size >= 64) return;
        for (const [key, request] of Object.entries(requests)) {
            if (this.attempted.has(key)) continue;
            const choice = parseChoice(request);
            if (choice) {
                this.presented = { id: randomUUID(), key, request, choice };
                return;
            }
        }
    }

    display() {
        const current = this.presented;
        if (current) return { question_id: current.id, question: current.choice.message,
            choices: current.choice.options.map(o => o.label) };
    }

    // Called with the task lock held, immediately after re-reading the outstanding requests.
    take(id: unknown, label: unknown) {
        const current = this.presented;
        if (!current || id !== current.id) throw new ChoiceError('This question is no longer pending. Check the task.');
        const option = current.choice.options.find(o => o.label === label);
        if (!option) throw new ChoiceError('Select an exact displayed option for this question.');
        this.attempted.add(current.key);
        this.presented = undefined;
        return { [current.key]: { action: 'accept', content: { [current.choice.field]: option.value } } };
    }
}
