// Compare an opaque source image against the actual RGB and block masks emitted by the fitter.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {decodePng} from '../mod/helper/png.mjs';

const [input, renderer] = process.argv.slice(2);
if (!input) throw Error('Pass a PNG whose dimensions are multiples of 8 by 16.');
const image = decodePng(readFileSync(input));
if (image.width % 8 || image.height % 16) throw Error('Expected full 8 by 16 cells.');
const {composeFrame} = await import(renderer ? pathToFileURL(resolve(renderer)) : new URL('../mod/helper/render.mjs', import.meta.url));
const quadrants = ' ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█';

function foreground(ch, x, y) {
  const quadrant = quadrants.indexOf(ch);
  if (quadrant >= 0) return quadrant & (1 << ((y < 8 ? 0 : 2) + (x < 4 ? 0 : 1)));
  const cp = ch.codePointAt(0);
  if (cp >= 0x1fb00 && cp <= 0x1fb3b) {
    const offset = cp - 0x1fb00;
    // Unicode omits the two vertical half blocks from the sextant range.
    const mask = offset + 1 + Number(offset >= 20) + Number(offset >= 40);
    return mask & (1 << ((y < 5 ? 0 : y < 11 ? 2 : 4) + (x < 4 ? 0 : 1)));
  }
  if (cp >= 0x2581 && cp <= 0x2587) return y >= 16 - 2 * (cp - 0x2580);
  if (cp >= 0x2589 && cp <= 0x258f) return x < 0x2590 - cp;
  if (ch === '▔') return y < 2;
  if (ch === '▕') return x === 7;
  throw Error('Unknown photo glyph ' + ch);
}

for (const sextants of [false, true]) {
  const {lines} = composeFrame(image, [], {
    cols:image.width / 8, rows:image.height / 16, cellWidth:8, cellHeight:16,
    pageBackground:0, photos:[{x:0, y:0, w:image.width, h:image.height}],
    truecolor:true, lines:true, raster:false, sextants,
  });
  let error = 0;
  for (const [row, runs] of lines.entries()) {
    let col = 0;
    for (const [text, fg, bg] of runs) {
      const fgRGB = parseInt(fg.slice(1), 16), bgRGB = parseInt(bg.slice(1), 16);
      for (const ch of text) {
        for (let y = 0; y < 16; y++) for (let x = 0; x < 8; x++) {
          const rgb = foreground(ch, x, y) ? fgRGB : bgRGB;
          const pixel = ((row * 16 + y) * image.width + col * 8 + x) * 4;
          for (let channel = 0; channel < 3; channel++) {
            const value = (rgb >> (16 - 8 * channel)) & 255;
            error += (image.data[pixel + channel] - value) ** 2;
          }
        }
        col++;
      }
    }
  }
  const rmse = Math.sqrt(error / (image.width * image.height * 3));
  console.log('Sextants', sextants ? 'on' : 'off', '· RGB RMSE', rmse.toFixed(2), '· PSNR', (20 * Math.log10(255 / rmse)).toFixed(2), 'dB');
}
