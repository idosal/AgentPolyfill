// Full colour (opts.truecolor), drawn as styled text: photo cells keep the
// scene's own colours, off Claude Code's 16-level Raster grid, and the frame
// comes as rows of styled runs.

import assert from "node:assert/strict";
import { test } from "node:test";
import { composeFrame } from "../render.mjs";
import { page, fill, grid } from "./pixels.mjs";
import { COLS, ROWS, scene } from "./scene.mjs";

test("full colour keeps a 3D scene's own colours, as rows of styled runs", () => {
  const frame = composeFrame(scene(5), [], {
    cols: COLS, rows: ROWS, cellWidth: 8, cellHeight: 16, pageBackground: 0,
    photos: [{ x: 0, y: 0, w: COLS * 8, h: ROWS * 16 }], memory: {}, painter: {}, now: 0,
    truecolor: true, lines: true,
  });
  assert.equal(frame.lines.length, ROWS);
  const colours = new Set();
  for (const runs of frame.lines) {
    assert.equal(runs.reduce((n, [text]) => n + [...text].length, 0), COLS);
    for (const [, fg, bg] of runs) for (const c of [fg, bg]) if (c) colours.add(c);
  }
  const offGrid = [...colours].filter((c) => [1, 3, 5].some((i) => parseInt(c.slice(i, i + 2), 16) % 17));
  assert.ok(colours.size > 1000, `only ${colours.size} colours`);
  assert.ok(offGrid.length > colours.size / 2, `${offGrid.length} of ${colours.size} off the 16-level grid`);
});

test("truecolor preserves adjacent UI shades and alpha-blended label colors across mode changes", () => {
  const image = page(64 * 8, 16, [0, 0, 0]);
  for (let i = 0; i < 64; i++) fill(image, i * 8, 0, 8, 16, Array(3).fill(48 + i));
  const memory = {};
  for (const truecolor of [false, true, false]) {
    const frame = composeFrame(image, [], grid(64, 1, {memory, truecolor, lines:true}));
    const colors = frame.lines[0].flatMap(([text,,bg]) => Array.from(text, () => bg));
    if (truecolor) {
      assert.deepEqual(colors, Array.from({length:64}, (_, i) => "#" + (48 + i).toString(16).repeat(3)));
    } else {
      assert.equal(new Set(colors).size, 5);
    }
  }
  const imageWithLabel = page(24, 16, [48, 56, 64]);
  fill(imageWithLabel, 16, 0, 8, 16, [48, 56, 65]);
  const frame = composeFrame(imageWithLabel, [{x:0, cy:8, t:"x", color:"rgba(128, 156, 192, 0.5)"}],
    grid(3, 1, {lines:true, truecolor:true, pageBackground:0x303840}));
  assert.deepEqual(frame.lines[0], [["x", "#586a80", "", 0], [" ", "", "", 0], [" ", "", "#303841", 0]]);
});

test("bright moving edges follow a turn and disappear when the cell becomes flat", () => {
  const opts = grid(1, 1, {lines:true, truecolor:true, memory:{}, photos:[{x:0, y:0, w:8, h:16}]});
  for (const [width, height, expected] of [
    [4, 16, ["▌", "#e0e0e0", "#a0a0a0", 0]],
    [8, 8, ["▀", "#e0e0e0", "#a0a0a0", 0]],
    [0, 0, [" ", "", "#a0a0a0", 0]],
  ]) {
    const image = fill(page(8, 16, [160,160,160]), 0, 0, width, height, [224,224,224]);
    assert.deepEqual(composeFrame(image, [], opts).lines[0], [expected]);
  }
});

test("a truecolor tile updates on a one-channel step and on return to the page background", () => {
  const memory = {};
  const opts = grid(3, 1, {lines:true, truecolor:true, pageBackground:0x303030});
  for (const green of [48, 49, 50, 49, 48]) {
    const img = fill(page(24, 16, [48, 48, 48]), 8, 0, 8, 16, [48, green, 48]);
    const frame = composeFrame(img, [], {...opts, memory});
    const colors = frame.lines[0].flatMap(([text,,bg]) => Array.from(text, () => bg));
    assert.deepEqual(colors, ["", green === 48 ? "" : "#30" + green.toString(16) + "30", ""]);
  }
});

test("truecolor photo cells draw all six subcells when the terminal supports sextants", () => {
  const memory = {};
  const cols = 64, height = 17;
  const image = page(cols * 8, height, [39, 67, 89]);
  for (let mask = 0; mask < 64; mask++) {
    for (let y = 0; y < height; y++) for (let x = 0; x < 8; x++) {
      const bit = (y < 6 ? 0 : y < 11 ? 2 : 4) + (x < 4 ? 0 : 1);
      if (mask & (1 << bit)) image.data.set([165, 201, 237], (y * image.width + mask * 8 + x) * 4);
    }
  }
  for (const sextants of [false, true, false]) {
    const frame = composeFrame(image, [], grid(cols, 1, {cellHeight:height, lines:true, truecolor:true,
      sextants, memory, photos:[{x:0, y:0, w:image.width, h:height}]}));
    const tiles = frame.lines[0].flatMap(([text,fg,bg]) => Array.from(text, ch => ({ch,fg,bg})));
    const isSextant = ch => ch.codePointAt(0) >= 0x1fb00 && ch.codePointAt(0) <= 0x1fb3b;
    if (!sextants) { assert.ok(tiles.every(tile => !isSextant(tile.ch))); continue; }
    for (let mask = 0; mask < 64; mask++) {
      const {ch, fg, bg} = tiles[mask];
      if (mask === 0 || mask === 63) {
        assert.equal(bg, mask ? "#a5c9ed" : "#274359");
      } else {
        assert.deepEqual([fg, bg].sort(), ["#274359", "#a5c9ed"]);
        if (isSextant(ch)) {
          const offset = ch.codePointAt(0) - 0x1fb00;
          const glyphMask = offset + 1 + Number(offset >= 20) + Number(offset >= 40);
          assert.equal(fg === "#a5c9ed" ? glyphMask : glyphMask ^ 63, mask);
        }
      }
    }
    assert.ok(tiles.filter(tile => isSextant(tile.ch)).length >= 50);
  }
});

test("unchanged pixel bands still take text edits and partially clipped updates", () => {
  for (const [width, height] of [[32, 48], [32, 44], [29, 44]]) {
    const memory = {};
    const image = page(width, height, [52, 71, 89]);
    const opts = grid(4, 3, {lines:true, truecolor:true});
    for (const label of ["a", "b", "c"]) {
      if (label === "c") fill(image, 0, 32, 8, height - 32, [164, 125, 98]);
      const texts = [{x:0, cy:8, t:label, color:"#d2e1f3"}];
      assert.deepEqual(composeFrame(image, texts, {...opts, memory}), composeFrame(image, texts, opts));
    }
  }
});

test("subcell shapes with an empty side never displace a flat source pixel", () => {
  for (const [cw, ch] of [[1, 1], [1, 3], [3, 1]]) {
    const image = fill(page(2 * cw, ch, [91, 103, 193]), cw, 0, cw, ch, [153, 81, 39]);
    const frame = composeFrame(image, [], grid(2, 1, {cellWidth:cw, cellHeight:ch, lines:true, truecolor:true,
      sextants:true, photos:[{x:0, y:0, w:image.width, h:image.height}]}));
    assert.deepEqual(frame.lines[0], [[" ", "", "#5b67c1", 0], [" ", "", "#995127", 0]]);
  }
});
