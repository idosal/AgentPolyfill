// Draws a real server's view with the shared renderer, every request going
// through a real OpenCode 2.5 server, and works it with the keyboard path
// the terminal uses. Needs Chromium (see the README).
import assert from 'node:assert/strict';
import test from 'node:test';
import { openRenderer } from '../../pi/renderer.mjs';
import { keyInput, reviewMessage, viewConnection } from '../views.mjs';
import { boardWorld } from './world.ts';

type Run = [string, string, string, number?];

test('the view shows the original result and updates after a reviewed call through OpenCode', {timeout: 180_000}, async t => {
    const {client, sessionID, location, requests, showBoard} = await boardWorld(t, {apps: true});
    const [item] = await showBoard('drawn');
    const abort = new AbortController();
    t.after(() => abort.abort());
    const asked: string[] = [];
    let reviewed = '';
    let screen = '';
    const seen = (pattern: RegExp) => new Promise<void>(done => {
        const check = setInterval(() => { if (pattern.test(screen)) { clearInterval(check); done(); } }, 20);
        abort.signal.addEventListener('abort', () => clearInterval(check));
    });
    const view = await openRenderer({
        native: viewConnection({client, sessionID, item, location, signal: abort.signal}),
        nodeExecutable: process.execPath, userAgent: 'OpenCode (AgentPolyfill)', server: item.server,
        config: {url: 'https://opencode.invalid'}, tool: item.tool, input: item.input, result: item.result,
        cols: 70, rows: 14, cwd: process.cwd(), signal: abort.signal,
        confirmOpen: (csp: Record<string, string[]>) => { reviewed = reviewMessage(item.server, item.tool, csp); return true; },
        allowTool: (name: string) => { asked.push(name); return true; },
        onFrame: (rows: Run[][]) => { screen = rows.map(row => row.map(run => run[0]).join('')).join('\n'); }
    });
    assert.ok(view);
    assert.match(reviewed, /^Open the app "board" returned for "show_board"\?/);
    await seen(/COUNT 0/);
    assert.match(screen, /input \{"label":"drawn"\}/);

    const {controls} = await view.controls();
    const button = (name: string) => controls.find((control: {role: string; name: string}) => control.role === 'button' && control.name === name);
    await view.focus(button('Bump'));
    await view.input({kind: 'key', key: 'return'});
    await seen(/COUNT 1/);
    await view.focus(button('Reset'));
    await view.input(keyInput({name: 'space', sequence: ' ', shift: false, ctrl: false, meta: false, option: false}));
    await seen(/DECLINED/);
    assert.deepEqual(asked, ['bump', 'reset']);
    // OpenCode refused the model-only tool: the server saw only the opening call and the bump.
    assert.deepEqual(requests().filter(entry => entry.method === 'tools/call').map(entry => entry.params.name), ['show_board', 'bump']);
});
