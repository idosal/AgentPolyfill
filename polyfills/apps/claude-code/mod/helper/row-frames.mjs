// The helper writes frames on an ordered stream. A grid change starts a new base.
function sameRow(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const left = a[i], right = b[i];
    if (left[0] !== right[0] || left[1] !== right[1] || left[2] !== right[2] || left[3] !== right[3]) return false;
  }
  return true;
}

export function encodeRows(previous, frame, version) {
  const rows = frame.styled ?? frame.lines;
  const state = {cols:frame.cols, rows, version};
  const full = {cols:frame.cols, rows:rows.length, lines:rows};
  if (!previous || previous.cols !== frame.cols || rows.length !== previous.rows.length) return {state, frame:full};
  const changes = [];
  let saved = 0;
  for (let i = 0; i < rows.length; i++) {
    if (sameRow(rows[i], previous.rows[i])) {
      // Each run has at least three JSON strings, two commas and brackets.
      for (const run of rows[i]) saved += 10 + run[0].length + run[1].length + run[2].length;
    } else changes.push([i, rows[i]]);
  }
  return {state, frame:saved > 48 + changes.length * 12
    ? {cols:frame.cols, rows:rows.length, base:previous.version, changes} : full};
}

export function decodeRows(previous, frame, version) {
  const full = frame.styled ?? frame.lines;
  if (full) return {cols:frame.cols, lines:full, version};
  if (!previous || previous.version !== frame.base || previous.cols !== frame.cols ||
      previous.lines.length !== frame.rows || !Array.isArray(frame.changes)) throw Error('Missing base for MCP App frame.');
  const lines = previous.lines.slice();
  for (const [i, row] of frame.changes) {
    if (!Number.isInteger(i) || i < 0 || i >= lines.length || !Array.isArray(row)) throw Error('Invalid MCP App row.');
    lines[i] = row;
  }
  return {cols:frame.cols, lines, version};
}
