import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';

const source = await readFile(process.argv[2], 'utf8');
const audit = await readFile(new URL('../HOST-CONFORMANCE.md', import.meta.url), 'utf8');
const digest = createHash('sha256').update(source).digest('hex');
assert.ok(audit.includes(digest), 'Spec revision changed. Review the clauses before updating the audit.');
const ranges = [...audit.matchAll(/^\| (\d+)–(\d+) \|/gm)].map(([,start,end]) => [Number(start),Number(end)]);
const normative = source.split('\n').flatMap((line,i) =>
    /\b(MUST|SHOULD|REQUIRED|RECOMMENDED|MAY)\b/.test(line) ? [i+1] : []);
for (const line of normative)
    assert.equal(ranges.filter(([a,b]) => line >= a && line <= b).length, 1, 'Unmapped or ambiguous normative line ' + line);
console.log(normative.length + ' normative source lines indexed in ' + ranges.length + ' reviewed sections.');
