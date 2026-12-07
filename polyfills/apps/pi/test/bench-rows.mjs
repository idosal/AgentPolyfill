// Run with Node 22.18+ after installing the Pi dependencies. Timings exclude Chromium and screenshot fitting.
import { performance } from 'node:perf_hooks';
import { AppSurface } from '../surface.ts';
import { composeFrame } from '../../claude-code/mod/helper/render.mjs';
import { encodeRows, decodeRows } from '../../claude-code/mod/helper/row-frames.mjs';
import { page, fill, grid } from '../../claude-code/mod/helper/test/pixels.mjs';
import { scene } from '../../claude-code/mod/helper/test/scene.mjs';

const cols = 90, rows = 30;
const opts = grid(cols, rows, {lines:true, truecolor:true, raster:false});
const palette = [[22,40,60], [30,91,111], [24,140,140], [70,183,130]];
const heatmap = page(cols * 8, rows * 16, [18,24,32]);
for (let y = 0; y < 24; y++) {
    for (let x = 0; x < 12; x++) fill(heatmap, 50+x*54, 16+y*16, 50, 14, palette[(x*7+y)%4]);
}
const clock = page(cols * 8, rows * 16, [19, 24, 31]);
const frame = (image, texts, extra) => composeFrame(image, texts, {...opts, ...extra});
const fixtures = {
    clock: Array.from({length:8}, (_, i) => frame(clock, [{x:120, cy:120, t:'12:30:0'+i, color:'#eee'}])),
    heatmap: Array.from({length:8}, (_, i) => frame(heatmap, [{x:8, cy:440, t:'Selected cohort '+i, color:'#ddd'}])),
    animation: Array.from({length:8}, (_, i) => frame(scene(i), [], {photos:[{x:0,y:0,w:720,h:480}]}))
};

function replay(frames, patches) {
    const surface = new AppSurface(null, () => {});
    let base, received, bytes = 0;
    for (let i = 0; i < frames.length; i++) {
        let payload = {cols, rows, lines:frames[i].lines};
        if (patches) {
            const update = encodeRows(base, frames[i], i);
            base = update.state;
            payload = update.frame;
        }
        const wire = JSON.stringify(payload);
        bytes += Buffer.byteLength(wire);
        received = decodeRows(received, JSON.parse(wire), i);
        surface.setCells(received.lines, cols);
        surface.render(cols, rows);
    }
    return Math.round(bytes/frames.length);
}
for (const [name, frames] of Object.entries(fixtures)) {
    for (let i = 0; i < 3; i++) { replay(frames, false); replay(frames, true); }
    for (const patches of [false, true]) {
        const times = [];
        let bytes;
        for (let i = 0; i < 25; i++) {
            const start = performance.now();
            bytes = replay(frames, patches);
            times.push((performance.now() - start)/frames.length);
        }
        times.sort((a,b) => a-b);
        console.log(name, patches ? 'row patches' : 'full frames', bytes, 'bytes/frame,', times[12].toFixed(3), 'median ms/frame');
    }
}
