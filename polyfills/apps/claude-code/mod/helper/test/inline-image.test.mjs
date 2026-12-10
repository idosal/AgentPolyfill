import assert from 'node:assert/strict';
import test from 'node:test';
import { inlineImagePng } from '../inline-image.mjs';
import { decodePng } from '../png.mjs';

test('a new Pi image preserves the browser PNG verbatim and a forced redraw changes only its stamp', () => {
  const encoded = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVQI12Osq6v7z8DAwMDEAAUAJcgCfSJnHtgAAAAASUVORK5CYII=';
  const png = Buffer.from(encoded, 'base64');
  assert.equal(inlineImagePng(encoded, 1, false), encoded);
  const first = inlineImagePng(encoded, 2, true);
  const next = inlineImagePng(encoded, 3, true);
  assert.notEqual(first, encoded);
  assert.notEqual(first, next);
  assert.equal(first, inlineImagePng(png, 2, false));
  assert.deepEqual(decodePng(Buffer.from(next, 'base64')), decodePng(png));
});
