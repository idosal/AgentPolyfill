// Measures screenshot fitting separately from PNG decoding, host layout and terminal I/O.
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { resolve, join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { page, fill, grid } from '../mod/helper/test/pixels.mjs';
import { scene } from '../mod/helper/test/scene.mjs';
import { encodeRows } from '../mod/helper/row-frames.mjs';

const module = process.argv[2] ? pathToFileURL(resolve(process.argv[2])) : new URL('../mod/helper/render.mjs', import.meta.url);
const {composeFrame} = await import(module);
const cols = 90, rows = 30, cw = 8, ch = 16;
const options = grid(cols, rows, {truecolor:true, lines:true, raster:false});
const solid = () => page(cols*cw, rows*ch, [16,20,25]);
const ramp = solid();
for (let i = 0; i < 64; i++) fill(ramp, i*cw, 0, cw, ch, [48+i,48+i,48+i]);
const output = composeFrame(ramp, [], options).lines[0].flatMap(([text,,bg]) => Array.from(text, () => bg)).slice(0,64);
console.log('64 gray swatches:', new Set(output).size, 'distinct,', output.filter((c,i) => c === '#' + (i+48).toString(16).repeat(3)).length, 'exact');

const base = solid();
for (let r = 2; r < 27; r++) {
  for (let c = 1; c < 17; c++) {
    const level = (r*11+c*7)%96;
    fill(base,c*40,r*ch,38,14,[31,61+level,83+level]);
  }
}
const dashboard = Array.from({length:8}, (_, i) => {
  const image = {...base, data:base.data.slice()};
  fill(image, (i+1)*40, 12*ch, 38, 14, [181,211,223]);
  return {image, texts:[{x:8,cy:8,t:'Selected cohort '+i,color:'#b3c5de'}]};
});
const dense = Array.from({length:8}, (_, i) => ({image:scene(i), texts:[]}));
const photos = [{x:0, y:0, w:cols*cw, h:rows*ch}];
for (const [name, samples, mode] of [
  ['heatmap selection', dashboard, {}],
  ['dense animation', dense, {photos}],
  ['dense sextants', dense, {photos, sextants:true}],
  ['dense Raster', dense, {photos, truecolor:false, lines:false, raster:true}],
]) {
  const frameOptions = {...options, ...mode};
  // Export the very same decoded frames for the Rust harness.
  if (process.env.FRAME_DIR) {
    const dir = join(process.env.FRAME_DIR, name);
    mkdirSync(dir, {recursive:true});
    for (const [i, {image, texts}] of samples.entries()) {
      writeFileSync(join(dir, i+'.rgba'), image.data);
      writeFileSync(join(dir, i+'.json'), JSON.stringify(texts));
    }
    writeFileSync(join(dir, 'options.json'), JSON.stringify(frameOptions));
  }
  const opts = {...frameOptions, memory:{}, painter:{}};
  const times = [];
  for (let i = 0; i < 104; i++) {
    const {image, texts} = samples[i%samples.length];
    const start = performance.now();
    composeFrame(image, texts, opts);
    if (i >= 24) times.push(performance.now() - start);
  }
  times.sort((a,b) => a-b);
  console.log(name, 'fit ms/frame · median', times[40].toFixed(2), '· p95', times[75].toFixed(2));
  if (frameOptions.lines) {
    const wireOptions = {...frameOptions, memory:{}, painter:{}};
    let state, bytes = 0;
    for (const [i, {image, texts}] of samples.entries()) {
      const frame = composeFrame(image, texts, wireOptions);
      const update = encodeRows(state, frame, i + 1);
      bytes += Buffer.byteLength(JSON.stringify(update.frame));
      state = update.state;
    }
    console.log(name, 'styled-row payload · mean bytes/frame', Math.round(bytes / samples.length));
  }
}
