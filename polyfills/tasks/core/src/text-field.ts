// A raw string can represent the complete form only when the one required field is free text.
export function singleTextField(schema: Record<string, unknown>) {
    const props = schema.properties;
    if (!props || typeof props !== 'object' || Array.isArray(props) ||
        !Array.isArray(schema.required) || schema.required.length !== 1) return;
    const fields = Object.entries(props);
    if (fields.length !== 1) return;
    const [name, rule] = fields[0];
    if (schema.required[0] === name && rule?.type === 'string' &&
        Object.keys(rule).every(k => ['type', 'description', 'title', 'minLength', 'maxLength', 'default', 'format'].includes(k)))
        return name;
}
