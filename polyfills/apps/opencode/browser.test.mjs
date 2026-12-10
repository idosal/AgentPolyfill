// Uses the same browser, panel connection and keyboard path as the OpenCode terminal.
import assert from 'node:assert/strict';
import test from 'node:test';
import { counterSessions } from './sessions.mjs';
import { panelConnection } from './native.mjs';
import { openRenderer } from '../pi/renderer.mjs';

test('the counter renders 0 in Chromium and repaints to 1 after the reviewed button action', {timeout:45000}, async t => {
    const abort = new AbortController();
    const sessions = counterSessions();
    t.after(async () => {abort.abort(); await sessions.close();});
    let clicks = 0, permissions = 0, opens = 0;
    await sessions.open('one', () => { permissions++; });
    const item = sessions.latest('one');
    const native = panelConnection(item, 'one', sessions, abort.signal);
    const zero = Promise.withResolvers(), one = Promise.withResolvers();
    const openedAt = performance.now();
    const view = await openRenderer({native, nodeExecutable:process.execPath, server:'counter', config:{}, tool:item.definition.name,
        input:{}, result:item.result, cols:60, rows:12, cwd:process.cwd(), signal:abort.signal,
        confirmOpen:() => {opens++; return true;}, allowTool:tool => {clicks++; return tool === 'increment';},
        onFrame(rows) {
            const text = rows.map(r => r.map(run => run[0]).join('')).join('\n');
            if (/\b0\b/.test(text)) zero.resolve();
            if (/\b1\b/.test(text)) one.resolve();
        }
    });
    assert.ok(view);
    await zero.promise;
    t.diagnostic('Open to first counter frame: ' + Math.round(performance.now() - openedAt) + ' ms');
    const {controls} = await view.controls();
    const button = controls.find(control => control.role === 'button' && control.name === 'Increment');
    assert.ok(button);
    await view.focus(button);
    assert.equal(clicks, 0);
    const activatedAt = performance.now();
    await view.input({kind:'key', key:'return'});
    await one.promise;
    t.diagnostic('Activation to updated counter frame: ' + Math.round(performance.now() - activatedAt) + ' ms');
    assert.deepEqual([opens, clicks, permissions], [1, 1, 1]);
});
