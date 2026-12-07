import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeRows, encodeRows } from '../row-frames.mjs';

test('sparse frames round-trip, reuse unchanged rows, reject a missing base and reset on resize or dense updates', () => {
    const frame = (texts, cols = 80) => ({cols, styled:texts.map(t => [[t, '', '', 0]])});
    const texts = Array(6).fill('old'.repeat(24));
    const first = encodeRows(undefined, frame(texts), 1);
    const base = decodeRows(undefined, first.frame, 1);
    texts[3] = 'new';
    const next = encodeRows(first.state, frame(texts), 2);
    assert.deepEqual(next.frame.changes, [[3, [['new', '', '', 0]]]]);
    const decoded = decodeRows(base, next.frame, 2);
    assert.deepEqual(decoded.lines, frame(texts).styled);
    assert.equal(decoded.lines[4], base.lines[4]);
    assert.throws(() => decodeRows(decoded, next.frame, 3));
    assert.ok(encodeRows(next.state, frame(texts, 81), 3).frame.lines);
    assert.ok(encodeRows(next.state, frame(Array(6).fill('different')), 3).frame.lines);
});
