import assert from 'node:assert/strict';
import { once } from 'node:events';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { catalogStream } from './catalog-stream.ts';

test('a listening or reconnecting client receives a roster invalidation with no publisher data', async () => {
    let revision = 'old';
    const changes = catalogStream({ revision: () => revision }, false, 5);
    class Response extends EventEmitter {
        frames = [];
        writeHead(status) { assert.equal(status, 200); }
        write(frame) { this.frames.push(frame); this.emit('frame', frame); return true; }
        end() { this.emit('close'); }
    }
    const first = new Response();
    try {
        changes.listed('old');
        changes.open(first);
        assert.deepEqual(first.frames, [': connected\n\n']);
        const waiting = once(first, 'frame', { signal: AbortSignal.timeout(1000) });
        // Keep the event loop alive as a real HTTP socket would.
        const hold = setTimeout(() => {}, 1000);
        try {
            revision = 'new';
            const [frame] = await waiting;
            assert.deepEqual(JSON.parse(frame.split('data: ')[1]), { jsonrpc: '2.0', method: 'notifications/tools/list_changed' });
        } finally { clearTimeout(hold); }
        first.end();
        revision = 'newer';
        const back = new Response(); changes.open(back);
        assert.match(back.frames[1], /notifications\/tools\/list_changed/);
        changes.listed('newer'); back.end();
        const fresh = new Response(); changes.open(fresh);
        assert.equal(fresh.frames.length, 1);
    } finally { changes.close(); }
});
