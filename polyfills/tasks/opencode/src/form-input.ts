import { validateFormAnswer } from '../../core/src/forms.ts';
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
        if (typeof field.minLength === 'number') lines.push('Minimum length ' + field.minLength);
        if (typeof field.maxLength === 'number') lines.push('Maximum length ' + field.maxLength);
        return lines.join('\n');
    }
    return 'Enter a JSON object with these fields.\n' + exact(JSON.stringify(cleaned, null, 2)).text;
}

export function formAnswer(raw: string | undefined, requested: Json) {
    if (raw === undefined || raw.length > 6000) return;
    const field = singleTextField(requested);
    if (field && !raw.trimStart().startsWith('{')) return validateFormAnswer({ [field]: raw }, requested);
    // Keep accepting the complete JSON form used by existing terminal and Desktop clients.
    try { return validateFormAnswer(JSON.parse(raw), requested); }
    catch { return field ? validateFormAnswer({ [field]: raw }, requested) : undefined; }
}
