// Replay the frames exported by bench/cell-fidelity.mjs. ImageMagick runs only during fixture setup.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {AppSurface} from '../surface.ts';
import {createJsCellWorker} from '../../claude-code/mod/helper/cell-frame.mjs';
import {createNativeCellWorker} from '../../claude-code/mod/helper/native-cells.mjs';
import {encodeRows, decodeRows} from '../../claude-code/mod/helper/row-frames.mjs';

const root = process.argv[2];
if (!root) throw Error('Pass the FRAME_DIR exported by cell-fidelity.mjs.');
const modes = ['JS full reply', 'JS row patches', 'Rust row patches'];
if (process.env.REVERSE) modes.reverse();

function loadFrames(name) {
  const dir = join(root, name);
  const options = JSON.parse(readFileSync(join(dir, 'options.json')));
  const size = (options.cols * options.cellWidth) + 'x' + (options.rows * options.cellHeight);
  return Array.from({length:8}, (_, i) => ({
    ...options, top:0, photos:options.photos ?? [],
    texts:JSON.parse(readFileSync(join(dir, i + '.json'))),
    png:execFileSync('magick', ['-size', size, '-depth', '8', 'RGBA:' + join(dir, i + '.rgba'),
      '-define', 'png:compression-level=1', '-define', 'png:compression-filter=2', 'PNG32:-'], {maxBuffer:8 << 20}),
  }));
}

function counterFrames() {
  // A small panel with a static button. The reported DOM count changes each frame.
  const png = execFileSync('magick', ['-size','288x128','xc:white','-fill','#ededed','-stroke','#888888',
    '-draw','rectangle 24,60 118,80','-depth','8','PNG32:-']);
  return Array.from({length:8}, (_, i) => ({png, top:0, cols:36, rows:8, cellWidth:8, cellHeight:16,
    pageBackground:0xffffff, lines:true, truecolor:true, photos:[], texts:[
      {x:8,cy:24,t:'Counter',color:'#222',bold:true}, {x:8,cy:72,t:String(i),color:'#222'},
      {x:32,cy:72,t:'Increment',color:'#222'},
    ]}));
}

// Compare every frame across a sustained mix of changing view sizes and
// discarded captures. A reopened view starts with neither a palette nor a base.
async function soak() {
  const fixtures = [counterFrames(), loadFrames('heatmap selection'), loadFrames('dense sextants')];
  let accepted = 0, dropped = 0;
  for (let view = 0; view < 8; view++) {
    const rust = createNativeCellWorker(), js = createJsCellWorker();
    let base, reference;
    try {
      for (let i = 0; i < 384; i++) {
        const frames = fixtures[Math.floor(i / 32) % fixtures.length];
        const sample = frames[i % frames.length];
        const rowPatch = {version:(base?.version ?? 0) + 1, base:base?.version ?? null};
        const input = {...sample, rowPatch, top:Math.floor(i / 17) % 4 * 16, now:i * 20};
        const [actual, expected] = await Promise.all([rust.paint(input), js.paint(input)]);
        const next = decodeRows(base, actual, rowPatch.version);
        const oracle = decodeRows(reference, expected, rowPatch.version);
        assert.deepEqual(next, oracle, 'view ' + view + ' frame ' + i);
        if (i % 29 === 10) { dropped++; continue; }
        base = next;
        reference = oracle;
        accepted++;
      }
    } finally { rust.close(); js.close(); }
  }
  console.log(JSON.stringify({views:8, compared:accepted+dropped, accepted, dropped}));
}

async function benchmark(name, frames) {
  let reference;
  for (const mode of modes) {
    const start = performance.now();
    const engine = mode.startsWith('Rust') ? createNativeCellWorker() : createJsCellWorker();
    const surface = new AppSurface(null, () => {});
    const total = [], roundTrip = [], firstCycle = [];
    let sent, received, cold;
    try {
      for (let i = 0; i < 104; i++) {
        const frame = frames[i % frames.length];
        const rowPatch = {version:i + 1, base:i || null};
        const t0 = performance.now();
        const result = await engine.paint(mode === 'JS full reply' ? frame : {...frame, rowPatch});
        const t1 = performance.now();
        let message = result;
        if (mode === 'JS full reply') {
          const update = encodeRows(sent, result, i + 1);
          message = update.frame;
          sent = update.state;
        }
        received = decodeRows(received, JSON.parse(JSON.stringify(message)), i + 1);
        surface.setCells(received.lines, received.cols);
        const ansi = surface.render(received.cols, received.lines.length);
        const t2 = performance.now();
        if (i === 0) cold = t2 - start;
        if (i < 8) firstCycle.push(ansi);
        if (i >= 24) { roundTrip.push(t1-t0); total.push(t2-t0); }
      }
      if (reference) assert.deepEqual(firstCycle, reference, name + ' emitted different ANSI rows');
      reference = firstCycle;
      roundTrip.sort((a,b) => a-b); total.sort((a,b) => a-b);
      console.log(JSON.stringify({name, mode, cold:cold.toFixed(2), workerMedian:roundTrip[40].toFixed(2),
        displayMedian:total[40].toFixed(2), displayP95:total[75].toFixed(2)}));
    } finally { engine.close(); }
  }
}

if (process.argv.includes('--soak')) {
  await soak();
} else if (process.argv.includes('--max-grid')) {
  const cols = 240, rows = 80;
  const frames = loadFrames('dense sextants').map(frame => {
    const w = cols * frame.cellWidth, h = rows * frame.cellHeight;
    const png = execFileSync('magick', ['png:-', '-sample', w + 'x' + h + '!', '-define',
      'png:compression-level=1', '-define', 'png:compression-filter=2', 'PNG32:-'], {input:frame.png, maxBuffer:32 << 20});
    return {...frame, png, cols, rows, photos:[{x:0, y:0, w, h}]};
  });
  await benchmark('dense animation, 240×80', frames);
} else {
  await benchmark('small counter', counterFrames());
  for (const name of ['heatmap selection', 'dense sextants']) await benchmark(name, loadFrames(name));
}
