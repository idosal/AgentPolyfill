import {escapeApprovalText} from './approval-text.mjs';
import {labeledInputs} from './review-fields.mjs';

function element(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
}

function fields(rows) {
    const list = document.createElement('dl');
    for (const {label, value} of rows) list.append(element('dt', label), element('dd', value));
    return list;
}

// Sharing app data with the agent is the one request the view asks about.
export function renderApprovalCard(dialog, {content:blocks, structuredContent}, json) {
    const content = dialog.querySelector('.review-content');
    const disclosure = dialog.querySelector('details');
    dialog.querySelector('h2').textContent = 'Share app data with this agent?';
    dialog.querySelector('[value="allow"]').textContent = 'Share';
    content.replaceChildren();
    disclosure.open = false;
    disclosure.querySelector('pre').textContent = json;
    const appendFields = input => {
        const rows = labeledInputs(input, 32);
        if (rows) content.append(fields(rows));
        else disclosure.open = true;
    };
    for (const {text, type, ...attributes} of blocks ?? []) {
        content.append(element('p', escapeApprovalText(text, {keepWhitespace:true}) || '""'));
        if (Object.keys(attributes).length) appendFields(attributes);
    }
    if (structuredContent) {
        content.append(element('h3', 'Structured content'));
        if (Object.keys(structuredContent).length) appendFields(structuredContent);
        else content.append(element('pre', '{}'));
    } else if (!blocks?.length) content.append(element('p', 'No app data.'));
}
