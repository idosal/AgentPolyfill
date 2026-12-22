import assert from "node:assert/strict";
import { test } from "node:test";
import { fitCellFrame, createCellWorker, createJsCellWorker } from "../cell-frame.mjs";
import { decodePng } from "../png.mjs";

import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNativeCellWorker, nativeCellBinary } from '../native-cells.mjs';
import { decodeRows } from '../row-frames.mjs';

// A 16x32 RGBA gradient with the PNG Up filter on every row, including the first.
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAABAAAAAgCAYAAAAbifjMAAAArklEQVR4nGNiYGD4z8fA9l+Ggee/FoPQfwsGif9uDHL/QxhU/icxaP0vYDD4X8dg9r+Hweb/LAan/ysYPP5vY/D7f4Qh5P8lhqj/TAzsbAwM7L8YyKWhBggB8TskCeL51HSBHBBrAfE1IH6ExUbs8sMzDMyA2AmI/YA4CoiXAfEmIN4HxKdGSBiMpgPMdJAGxEVAXAfEXUA8DYgXAfE6IN41TMNgNB2MlgcjMh0AAKYcHTDSIeEZAAAAAElFTkSuQmCC", "base64");

test("decodes Up-filtered RGBA bytes across the first and subsequent rows", () => {
  const { width, height, data } = decodePng(png);
  assert.deepEqual([width, height], [16, 32]);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const at = (y * width + x) * 4;
    assert.deepEqual([...data.subarray(at, at + 4)], [x * 14, y * 7, (x ^ y) * 6, 255]);
  }
});

test("the cell worker preserves ordered glyphs, colours and text across scroll and resize", async t => {
  const worker = createCellWorker();
  t.after(() => worker.close());
  const state = {};
  const request = { png, texts: [], photos: [{x:0, y:0, w:16, h:32}], top:0, cols:2, rows:2,
    cellWidth:8, cellHeight:16, pageBackground:0, sextants:true, truecolor:true, lines:true };
  for (const change of [{}, {texts:[{x:0, cy:8, t:"x", color:"#ffffff"}]}, {top:16, rows:1}, {cols:1, truecolor:false}]) {
    const frame = {...request, ...change};
    assert.deepEqual(await worker.paint(frame), fitCellFrame(state, frame));
  }
});

const haveNative = existsSync(nativeCellBinary);
const sample = {png, top:0, cols:8, rows:8, cellWidth:8, cellHeight:16, pageBackground:0,
  lines:true, truecolor:true, photos:[], texts:[{x:0, cy:8, t:'界e\u0301👩‍💻', color:'#547698', caret:3}]};

for (const [name, create] of [['JavaScript', createJsCellWorker], ['Rust', createNativeCellWorker]]) {
  test(name + ' worker patches only an accepted base and preserves terminal text', {skip:name === 'Rust' && !haveNative}, async t => {
    const worker = create();
    t.after(() => worker.close());
    const state = {};
    let base = null, last;
    for (const [i, changes] of [{}, {}, {}, {top:16}, {cols:7}, {truecolor:false}].entries()) {
      const version = base === null ? 1 : base + 1;
      const input = {...sample, ...changes};
      const wire = await worker.paint({...input, rowPatch:{base, version}});
      const received = decodeRows(last, wire, version);
      const raw = fitCellFrame(state, input);
      assert.deepEqual(received.lines, raw.styled ?? raw.lines);
      if (i === 1) {
        assert.deepEqual(wire.changes, []);
        continue; // The browser scrolled before delivery. Version 2 was discarded.
      }
      if (i === 2 || i === 4) assert.ok(wire.lines);
      last = received;
      base = version;
    }
  });
}

const nativeSelected = haveNative && process.env.MCP_APPS_CLI_CELL_ENGINE !== 'js' && process.env.MCP_APPS_CLI_SNAP !== '1';
test('a failed native fit retries the same frame on the JS worker and recovers the patch base', {skip:!nativeSelected}, async t => {
  const failures = [];
  const worker = createCellWorker({rowPatches:true, onFallback:error => failures.push(error)});
  t.after(() => worker.close());
  const first = await worker.paint({...sample, rowPatch:{base:null, version:1}});
  // This fixture is wider than the requested grid and exercises the native fallback.
  const clipped = {...sample, cols:1};
  const [second, third] = await Promise.all([
    worker.paint({...clipped, rowPatch:{base:1, version:2}}),
    worker.paint({...clipped, rowPatch:{base:2, version:3}}),
  ]);
  const base = decodeRows(decodeRows(undefined, first, 1), second, 2);
  assert.equal(failures.length, 1);
  assert.deepEqual(decodeRows(base, third, 3).lines, fitCellFrame({}, clipped).styled);
});

const selectNative = process.env.MCP_APPS_CLI_CELL_ENGINE !== 'js' && process.env.MCP_APPS_CLI_SNAP !== '1';
test('a silent native process times out, replays the frame, and preserves the queued patch', {skip:!selectNative}, async t => {
  // With stdin piped and no program argument, Node waits for EOF before replying.
  const failures = [];
  const worker = createCellWorker({rowPatches:true, binary:process.execPath, timeoutMs:100,
    onFallback:error => failures.push(error.message)});
  t.after(() => worker.close());
  const [first, next] = await Promise.all([
    worker.paint({...sample, rowPatch:{base:null, version:1}}),
    worker.paint({...sample, rowPatch:{base:1, version:2}})
  ]);
  assert.deepEqual(failures, ['Cell worker timed out']);
  assert.deepEqual(next.changes, []);
  assert.deepEqual(decodeRows(decodeRows(undefined, first, 1), next, 2).lines, fitCellFrame({}, sample).styled);
});

test('closing a stalled worker immediately settles all frames without starting a replacement', {skip:!selectNative}, async () => {
  const failures = [];
  const worker = createCellWorker({rowPatches:true, binary:process.execPath, onFallback:error => failures.push(error)});
  const request = {...sample, rowPatch:{base:null, version:1}};
  const pending = Promise.allSettled([worker.paint(request), worker.paint(request)]);
  await new Promise(resolve => setImmediate(resolve));
  worker.close();
  for (const item of await pending) {
    assert.equal(item.status, 'rejected');
    assert.match(item.reason.message, /closed/i);
  }
  assert.deepEqual(failures, []);
});

test('text cut through an emoji reaches the native worker as JSON it can read',
  {skip:process.platform === 'win32'}, async t => {
    const dir = mkdtempSync(join(tmpdir(), 'cell-worker-half-'));
    t.after(() => rmSync(dir, {recursive:true, force:true}));
    const binary = join(dir, 'worker.cjs');
    // Draws, in each row, the frame's text as it stood in the JSON.
    writeFileSync(binary, `#!${process.execPath}
      let got = Buffer.alloc(0);
      process.stdin.on('data', chunk => {
        got = Buffer.concat([got, chunk]);
        if (got.length < 8 || got.length < 8 + got.readUInt32BE(0) + got.readUInt32BE(4)) return;
        const text = /"t":("[^"]*")/.exec(got.subarray(8, 8 + got.readUInt32BE(0)))[1];
        console.log(JSON.stringify({cols:8, rows:8, lines:Array(8).fill([[text, '', '', 0]])}));
      });`, {mode:0o755});
    const worker = createNativeCellWorker(binary);
    t.after(() => worker.close());
    const frame = await worker.paint({...sample, texts:[{...sample.texts[0], t:'\ud83c party 🎉 \udf89'}], rowPatch:{base:null, version:1}});
    assert.equal(frame.lines[0][0][0], '"\ufffd party 🎉 \ufffd"');
  });

test('malformed and out-of-base replies repaint from JS before reaching the host',
  {skip:!selectNative || process.platform === 'win32'}, async t => {
    const dir = mkdtempSync(join(tmpdir(), 'cell-worker-replies-'));
    t.after(() => rmSync(dir, {recursive:true, force:true}));
    const binary = join(dir, 'worker');
    for (const reply of [{cols:8, rows:8, lines:Array(8).fill([42])}, {cols:8, rows:8, base:12, changes:[]}]) {
      writeFileSync(binary, "#!/bin/sh\nprintf '%s\\n' '" + JSON.stringify(reply) + "'\nexec /bin/cat >/dev/null\n", {mode:0o755});
      const failures = [];
      const worker = createCellWorker({rowPatches:true, binary, onFallback:error => failures.push(error.message)});
      try {
        const result = await worker.paint({...sample, rowPatch:{base:null, version:1}});
        assert.deepEqual(result.lines, fitCellFrame({}, sample).styled);
        assert.deepEqual(failures, ['Cell worker returned an invalid frame']);
      } finally { worker.close(); }
    }
  });
