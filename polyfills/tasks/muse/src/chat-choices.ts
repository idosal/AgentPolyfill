import { randomBytes, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { formatText, supportsForm, validateFormAnswer } from '../../core/src/forms.ts';
import { singleTextField } from '../../core/src/text-field.ts';
import { UNSEEN, secrets } from '../../core/src/untrusted.ts';
import type { InputRequest, TaskState } from '../../core/src/protocol.ts';
import type { TextInbox } from './text-inbox.ts';

type Json = Record<string, unknown>;
const object = (v: unknown): v is Json => v !== null && typeof v === 'object' && !Array.isArray(v);
const printable = (v: unknown, limit: number): v is string => typeof v === 'string' &&
    v.length > 0 && v.length <= limit && v.trim() === v && v.search(UNSEEN) < 0;

function parseChoice(request: InputRequest, allowText: boolean) {
    const { mode, message, requestedSchema: schema } = request.params;
    if (request.method !== 'elicitation/create' || (mode !== undefined && mode !== 'form') ||
        !printable(message, 500) || secrets.holds(message) || !object(schema) || schema.type !== 'object' ||
        !object(schema.properties) || !Array.isArray(schema.required) || schema.required.length !== 1 ||
        Object.keys(schema.properties).length !== 1 || !supportsForm(schema)) return;
    const [field, rule] = Object.entries(schema.properties)[0];
    if (schema.required[0] !== field || !printable(field, 128) || !object(rule) || rule.type !== 'string') return;
    if (allowText && singleTextField(schema) === field) {
        for (const key of ['minLength', 'maxLength']) {
            if (rule[key] !== undefined && (!Number.isSafeInteger(rule[key]) || Number(rule[key]) < 0)) return;
        }
        return { message, field, schema, options: undefined, format: formatText(rule) };
    }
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
    return { message, field, options, schema, format: undefined };
}

type Presented = { expires: number; id: string; key: string; request: InputRequest; choice: NonNullable<ReturnType<typeof parseChoice>> };

export class ChoiceError extends Error {}

/** Scoped to one task and its original publisher connection for the lifetime of the handle. */
export class ChatChoices {
    private presented?: Presented;
    private attempted: Set<string>;

    private inbox?: TextInbox;
    private allowChoices: boolean;
    constructor(attempted: string[] = [], inbox?: TextInbox, allowChoices = true) {
        this.attempted = new Set(attempted);
        this.inbox = inbox;
        this.allowChoices = allowChoices;
    }

    clear() {
        if (this.presented && !this.presented.choice.options) this.inbox?.discard(this.presented.id);
        this.presented = undefined;
    }

    get attemptedKeys() { return [...this.attempted]; }

    observe(state: TaskState, expires = Date.now() + 3600000) {
        const requests = state.status === 'input_required' ? state.inputRequests : undefined;
        const current = this.presented;
        if (current && requests && Object.hasOwn(requests, current.key) &&
            isDeepStrictEqual(requests[current.key], current.request)) {
            // The question stands as long as its handle, whose time can change with each answer of the server.
            if (!current.choice.options && current.expires !== expires) this.inbox?.keep(current.id, expires);
            current.expires = expires;
            return;
        }
        this.clear();
        // Cap total distinct writes for a single job, including ambiguous deliveries.
        if (!requests || this.attempted.size >= 64) return;
        for (const [key, request] of Object.entries(requests)) {
            if (this.attempted.has(key)) continue;
            const choice = parseChoice(request, !!this.inbox);
            if (choice && (this.allowChoices || !choice.options)) {
                const id = choice.options ? randomUUID() : randomBytes(6).toString('hex');
                if (!choice.options) this.inbox!.offer(id, expires);
                this.presented = { id, key, request, choice, expires };
                return;
            }
        }
    }

    display() {
        const current = this.presented;
        if (current) return { question_id: current.id, question: current.choice.message,
            ...(current.choice.options ? { choices: current.choice.options.map(o => o.label) } : { replyPrefix: 'answer ' + current.id + ' ', ...(current.choice.format && { format: current.choice.format }) }) };
    }

    // Called with the task lock held, immediately after re-reading the outstanding requests.
    take(id: unknown, label: unknown) {
        const current = this.presented;
        if (!current || id !== current.id) throw new ChoiceError('This question is no longer pending. Check the task.');
        const option = current.choice.options?.find(o => o.label === label);
        if (!option) throw new ChoiceError('Select an exact displayed option for this question.');
        return this.consume(current, option.value);
    }

    takeText(id: unknown) {
        const current = this.presented;
        if (!current || id !== current.id || current.choice.options || !this.inbox)
            throw new ChoiceError('This text question is no longer pending. Check the task.');
        const answer = this.inbox.take(current.id);
        if (answer === undefined) throw new ChoiceError('Waiting for the person to type their answer in this Muse session.');
        if (secrets.holds(answer) || !validateFormAnswer({ [current.choice.field]: answer }, current.choice.schema)) {
            this.inbox.offer(current.id, current.expires);
            throw new ChoiceError(`The typed answer cannot be sent. Check the task and enter ${current.choice.format ?? 'a value that fits the field'}.`);
        }
        return this.consume(current, answer);
    }

    private consume(current: Presented, value: string) {
        this.attempted.add(current.key);
        this.presented = undefined;
        return { [current.key]: { action: 'accept', content: { [current.choice.field]: value } } };
    }
}
