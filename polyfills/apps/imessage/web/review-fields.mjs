// Show the literal argument value, including invisible characters and ambiguous strings.
const invisible = /[\p{Cf}\p{Zl}\p{Zp}\u007f-\u009f]/gu;
export const visibleText = text => text.replace(invisible, char =>
  char.split('').map(unit => '\\u' + unit.charCodeAt(0).toString(16).padStart(4, '0')).join(''));

export function literal(value) {
  if (typeof value === 'string' && value.length && value === value.trim() &&
      !/^(?:true|false|null|[-+\d.]|[[{])/u.test(value) && !/["\\\p{C}\p{Zl}\p{Zp}]/u.test(value)) return value;
  return visibleText(JSON.stringify(value));
}

// Paths distinguish nested keys, array positions and keys that contain literal dots.
export function inputRows(input, limit = 16) {
  const rows = [];
  function visit(value, path, depth) {
    if (rows.length >= limit || depth > 12) return false;
    if (value !== null && typeof value === 'object' && Object.keys(value).length) {
      return Object.entries(value).every(([key, child]) => {
        let next;
        if (Array.isArray(value)) next = path + '[' + key + ']';
        else if (/^[a-zA-Z_][\w-]*$/.test(key)) next = path ? path + '.' + key : key;
        else next = path + '[' + visibleText(JSON.stringify(key)) + ']';
        return visit(child, next, depth + 1);
      });
    }
    rows.push({label: path || 'Value', value: literal(value)});
    return true;
  }
  if (input && !Array.isArray(input) && typeof input === 'object' && !Object.keys(input).length) return [];
  return visit(input, '', 0) ? rows : undefined;
}

// The identifier remains available in the exact request. Only turn ordinary identifiers
// into display copy; punctuation, non-Latin text and long names stay literal.
export function displayName(identifier) {
  if (typeof identifier !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/.test(identifier)) return;
  const words = identifier.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim();
  const names = {api: 'API', discord: 'Discord', id: 'ID', mcp: 'MCP', url: 'URL', uri: 'URI'};
  return words.split(' ').map((word, index) =>
    Object.hasOwn(names, word.toLowerCase()) ? names[word.toLowerCase()] :
      index === 0 ? word[0].toUpperCase() + word.slice(1) : word.toLowerCase()).join(' ');
}

export function toolAction(tool) {
  return displayName(tool) || 'Run tool';
}

export function labeledInputs(input, limit) {
  const rows = inputRows(input, limit);
  if (!rows) return;
  const labels = rows.map(row => displayName(row.label) || row.label);
  return rows.map((row, index) => ({...row, label:
    labels.indexOf(labels[index]) === labels.lastIndexOf(labels[index]) ? labels[index] : row.label}));
}
