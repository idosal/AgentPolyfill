import assert from 'node:assert/strict';
import test from 'node:test';
import { getCapabilities, setCapabilities, stripTerminalSequences, truncateToWidth, visibleWidth } from '@earendil-works/pi-tui';
import { AppSurface } from '../surface.ts';

const event = (type, x, y, button = 'left') => ({ type, x, y, button });

test('maps mouse input against the image placement last drawn in the terminal', t => {
    const capabilities = getCapabilities();
    setCapabilities({ ...capabilities, images: 'kitty' });
    t.after(() => setCapabilities(capabilities));
    const events = [];
    const surface = new AppSurface('kitty', e => events.push(e));
    // getPngDimensions reads the IHDR, the terminal performs the actual decoding.
    const png = Buffer.alloc(24);
    Buffer.from('89504e470d0a1a0a', 'hex').copy(png);
    png.writeUInt32BE(720, 16);
    png.writeUInt32BE(300, 20);
    surface.setImage(png.toString('base64'), { cols: 90, rows: 20 });
    const lines = surface.render(44, 12);
    const cols = Number(/,c=(\d+)/.exec(lines[0])[1]);
    const rows = lines.length;
    // An incoming frame changes the transform only after Pi draws it.
    surface.setImage(png.toString('base64'), { cols: 180, rows: 40 });
    assert.equal(surface.handleMouse(event('press', 0, rows)), undefined);
    assert.equal(surface.handleMouse(event('press', 1, 2)).capture, true);
    assert.deepEqual(events[0], { kind: 'pointer', type: 'down', button: 'left',
        fine: { x: 1.5 * (90 / cols), y: 2.5 * (20 / rows) } });
    surface.handleMouse(event('drag', -1, rows));
    surface.handleMouse(event('release', -1, rows));
    surface.handleMouse(event('click', 1, 2));
    assert.deepEqual(events.map(e => e.type), ['down', 'move', 'up']);
    assert.equal(surface.handleMouse(event('drag', -1, rows)), undefined);
});

test('routes a wheel at its cell and leaves the clipped area and footer to Pi', () => {
    const events = [];
    const surface = new AppSurface(null, e => events.push(e));
    surface.setCells(Array.from({length:4}, () => [['x', '', '']]), 7);
    surface.render(5, 2);
    assert.equal(surface.handleMouse(event('press', 5, 1)), undefined);
    assert.equal(surface.handleMouse(event('wheel', 0, 2)), undefined);
    surface.handleMouse({ ...event('wheel', 4, 1, 'none'), wheelDelta: -3 });
    assert.deepEqual(events, [
        { kind: 'pointer', type: 'move', button: undefined, fine: {x:4.5, y:1.5} },
        { kind: 'wheel', by: -1 },
    ]);
});

test('cell rows preserve default colours and clip wide text by terminal columns', () => {
    const surface = new AppSurface(null, () => {});
    surface.setCells([[['A', '#ff0000', '#000000'], ['B', '#ff0000', ''], ['界', '', '']]], 4);
    const [full] = surface.render(4, 1);
    assert.equal(stripTerminalSequences(full), 'AB界');
    assert.match(full, /49mB/);
    assert.match(full, /39m界/);
    assert.equal((full.match(/38;2/g) ?? []).length, 1);
    assert.ok(visibleWidth(surface.render(3, 1)[0]) <= 3);
});

test('preserves focus, bold and dim through a change of style and a row boundary', () => {
    const surface = new AppSurface(null, () => {});
    surface.setCells([[['A', '', '', 3], ['B', '', '', 4], ['C', '', '', 0]]], 3);
    const [row] = surface.render(3, 1);
    assert.equal(row, '\x1b[22m\x1b[1m\x1b[7mA\x1b[22m\x1b[2m\x1b[27mB\x1b[22mC\x1b[0m');
});

test('raster rows fit and clip at the same columns as Pi, including rows containing grapheme clusters', () => {
    const glyphs = [];
    for (const [start, end] of [[0x20,0x7e],[0x2500,0x259f],[0x2800,0x28ff],[0x1fb00,0x1fb3b]]) {
        for (let cp = start; cp <= end; cp++) glyphs.push(String.fromCodePoint(cp));
    }
    assert.equal(visibleWidth(glyphs.join('')), glyphs.length);
    for (const text of [glyphs.join(''), '🬀e\u0301界🬁', '▁👩‍💻▶️🬂']) {
        const surface = new AppSurface(null, () => {});
        const cols = visibleWidth(text);
        surface.setCells([[[text, '#4285ae', '']]], cols);
        const [whole] = surface.render(cols, 1);
        assert.equal(stripTerminalSequences(whole), text);
        assert.equal(surface.render(cols - 1, 1)[0], truncateToWidth(whole, cols - 1));
    }
});

test('paste, raw Unicode, Kitty layout and shortcuts follow their respective browser input routes', async () => {
    const {terminalInput} = await import('../input.ts');
    assert.deepEqual(terminalInput('\x1b[200~hello\r\n世界\x07\x1b[201~'), {text:'hello\n世界\x07'});
    assert.deepEqual(terminalInput('👩‍💻'), {text:'👩‍💻'});
    assert.deepEqual(terminalInput('e\u0301'), {text:'e\u0301'});
    assert.deepEqual(terminalInput('\x1b[1488::116u'), {text:'א'});
    assert.deepEqual(terminalInput('\x07'), {key:'ctrl+g'});
    assert.equal(terminalInput('\x1b[97;1:3u'), undefined);
    assert.equal(terminalInput('\x1b[98765~'), undefined);
});

test('paging, keypad and shifted keys reach the renderer under the names it knows', async () => {
    const {rendererKey, terminalInput} = await import('../input.ts');
    const pressed = data => {
        const event = rendererKey(terminalInput(data).key);
        return event && [event.shift && 'shift', event.ctrl && 'ctrl', event.meta && 'alt', event.key].filter(Boolean).join(' ');
    };
    const sent = {'\x1b[5~':'pageup', '\x1b[6~':'pagedown', '\x1b[5;2~':'shift pageup', '\x1b[E':undefined,
        '\x1b[97:65;2u':'shift A', '\x1b[97;2u':'shift A', '\x1b[27;2;65~':'shift A', '\x1b[97u':'a', 'A':'A', '\x1b[1;2A':'shift up',
        '\x1b[13;2u':'shift return', '\x1b[32;2u':'shift  ', '\x1b[43;5u':'ctrl +', '\x1b[97;5u':'ctrl a', '\x1ba':'alt a'};
    assert.deepEqual(Object.keys(sent).map(pressed), Object.values(sent));
});

test('a truecolor 2×3 photo shape reaches Pi as one cell with the original RGB', async () => {
    const {composeFrame} = await import('../../claude-code/mod/helper/render.mjs');
    const image = {width:16, height:16, data:new Uint8Array(16 * 16 * 4)};
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const rgb = y < 5 && x < 4 ? [165,201,237] : [39,67,89];
        image.data.set([...rgb,255], 4 * (y * 16 + x));
    }
    const frame = composeFrame(image, [], {cols:2, rows:1, cellWidth:8, cellHeight:16,
        pageBackground:0, truecolor:true, sextants:true, lines:true, photos:[{x:0,y:0,w:8,h:16}]});
    const surface = new AppSurface(null, () => {});
    surface.setCells(frame.lines, frame.cols);
    const [row] = surface.render(2, 1);
    assert.equal(stripTerminalSequences(row), '🬀 ');
    assert.equal(visibleWidth(row), 2);
    assert.match(row, /\x1b\[38;2;165;201;237m/);
    assert.match(row, /\x1b\[48;2;39;67;89m/);
});
