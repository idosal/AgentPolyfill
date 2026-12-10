import {visibleText} from './review-fields.mjs';

// Keep ordinary scripts readable and show the code point of each invisible character.
export function escapeApprovalText(text, {keepWhitespace = false} = {}) {
    return text.replace(/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}]/gu, char => {
        if (keepWhitespace && (char === '\n' || char === '\t')) return char;
        const hex = char.codePointAt(0).toString(16);
        return hex.length > 4 ? '\\u{' + hex + '}' : '\\u' + hex.padStart(4, '0');
    });
}

export function approvalJSON(value, indent) {
    // JSON escapes newlines inside strings. Only its own indentation introduces lines.
    return JSON.stringify(value, null, indent).split('\n').map(line => escapeApprovalText(line)).join('\n');
}

export function fullRequestJSON(params) {
    // Preserve the host's additional escapes for default-ignorable characters.
    return escapeApprovalText(visibleText(JSON.stringify(params, null, 2)), {keepWhitespace:true});
}
