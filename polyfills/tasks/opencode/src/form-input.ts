import { formatText, misfit, validateFormAnswer } from '../../core/src/forms.ts';
import type { FormAnswer } from '../../core/src/host.ts';
import { singleTextField } from '../../core/src/text-field.ts';
import { exact } from '../../core/src/untrusted.ts';

type Json = Record<string, unknown>;

export function formPrompt(cleaned: Json, requested: Json) {
    const name = singleTextField(requested);
    if (name) {
        const field = (cleaned.properties as Record<string, Json>)[name];
        const lines = ['Type your answer for ' + name + '.'];
        for (const label of [field.title, field.description]) {
            if (typeof label === 'string') lines.push(exact(JSON.stringify(label)).text);
        }
        const format = formatText(field);
        if (format) lines.push('It has to be ' + format);
        if (typeof field.minLength === 'number') lines.push('Minimum length ' + field.minLength);
        if (typeof field.maxLength === 'number') lines.push('Maximum length ' + field.maxLength);
        return lines.join('\n');
    }
    return 'Enter a JSON object with these fields.\n' + exact(JSON.stringify(cleaned, null, 2)).text;
}

/** What was typed, as the form's fields. */
function typed(raw: string | undefined, requested: Json): unknown {
    if (raw === undefined || raw.length > 6000) return;
    const field = singleTextField(requested);
    if (field && !raw.trimStart().startsWith('{')) return { [field]: raw };
    // Keep accepting the complete JSON form used by existing terminal and Desktop clients.
    try { return JSON.parse(raw); }
    catch { return field ? { [field]: raw } : undefined; }
}

export const formAnswer = (raw: string | undefined, requested: Json) => validateFormAnswer(typed(raw, requested), requested);

export function formReply(raw: string | undefined, requested: Json): FormAnswer {
    const content = formAnswer(raw, requested);
    return content ? { action: 'accept', content } : { unavailable: misfit(typed(raw, requested), requested) };
}
