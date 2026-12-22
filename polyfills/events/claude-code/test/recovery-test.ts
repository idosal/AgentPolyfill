// What a helper does with what earlier ones left behind, when it starts: an event written to a
// spool before the watch was saved after it is not written again, and an event a session stored
// and closed before showing reaches the next session, once; what it read there is saved before
// that session is taken off the list. (model/delivery.qnt: storedTwice, stranded, seenForgotten.)

import assert from 'node:assert/strict';
import fs, { appendFileSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { Delivery } from '../../core/src/delivery.ts';
import { peekSpool, ProjectState, Spool, type Watch } from '../src/store.ts';
import { WatchManager } from '../src/watcher.ts';
import { sleep, temp } from './harness.ts';

const until = async (done: () => boolean, ms = 6000) => {
    const end = Date.now() + ms;
    while (!done()) {
        if (Date.now() > end) throw new Error('timed out waiting');
        await sleep(20);
    }
};

type Stream = { cursor: string | null; on: { event: (e: unknown) => void; active: (p: unknown) => void } };

/** One session of the project in `dir`: its own spool, the project's watches, a push server stand-in. */
function session(dir: string, id: string) {
    const project = new ProjectState(dir, '/project/recovery');
    const spool = new Spool(dir, id);
    const streams: Stream[] = [];
    const conn = {
        name: 's', fingerprint: 'fp', connected: true, declaration: 'extensions', stdio: true, authenticated: false,
        eventTypes: [{ name: 'x', delivery: ['push'], headers: [] }],
        list: async () => {},
        stream: (p: { cursor: string | null }, on: Stream['on']) => {
            streams.push({ cursor: p.cursor, on });
            let end!: () => void;
            const done = new Promise<void>((r) => (end = r));
            return { done, cancel: () => end() };
        }
    };
    const m = new WatchManager({ connections: new Map([['s', conn as never]]), project, spool, session: id, env: {} });
    return { project, spool, streams, m, events: () => spool.all().filter((r) => r.kind === 'event').map((r) => r.eventId) };
}

function oneWatch(dir: string, seen: string[] = []) {
    const project = new ProjectState(dir, '/project/recovery');
    project.watches = [{ id: 'w-rec', server: 's', fingerprint: 'fp', event: 'x', arguments: {}, mode: 'push', cursor: 'c0', createdAt: '', events: 0, status: 'active', seen } satisfies Watch];
    project.save();
}

describe('what an earlier helper left behind', () => {
    test('an event written to the spool before the watch was saved is not written again when the helper starts over', async () => {
        const dir = temp();
        oneWatch(dir);
        // The helper before this one wrote the event down and died before it saved the watch.
        new Spool(dir, 'sess-a').append({ kind: 'event', watch: 'w-rec', server: 's', event: 'x', eventId: 'a', data: {} });
        const s = session(dir, 'sess-a');
        try {
            s.m.start();
            await until(() => s.streams.length === 1);
            assert.equal(s.streams[0]!.cursor, 'c0', 'the saved cursor is from before the event, so the server sends it again');
            s.streams[0]!.on.active({ cursor: 'c0', heartbeatMs: 60000 });
            s.streams[0]!.on.event({ eventId: 'a', name: 'x', timestamp: '2026-11-24T00:00:00Z', data: {}, cursor: 'c1' });
            s.streams[0]!.on.event({ eventId: 'b', name: 'x', timestamp: '2026-11-24T00:00:01Z', data: {}, cursor: 'c2' });
            await until(() => s.events().includes('b'));
            assert.deepEqual(s.events(), ['a', 'b'], 'event a is in the spool once');
        } finally {
            await s.m.stop();
        }
    });

    test('an event stored by a session that closed before showing it reaches the next session, once', async () => {
        const dir = temp();
        oneWatch(dir);
        const a = session(dir, 'sess-a');
        a.m.start();
        await until(() => a.streams.length === 1);
        a.streams[0]!.on.active({ cursor: 'c0', heartbeatMs: 60000 });
        a.streams[0]!.on.event({ eventId: 'a', name: 'x', timestamp: '2026-11-24T00:00:00Z', data: { n: 1 }, cursor: 'c1' });
        await until(() => a.events().includes('a'));
        // Claude Code closes before the event is handed over (its wake was held back, say).
        await a.m.stop();

        const b = session(dir, 'sess-b');
        try {
            b.m.start();
            await until(() => b.streams.length === 1);
            assert.equal(b.streams[0]!.cursor, 'c1', 'the watch resumes after the event');
            const carried = b.spool.all().filter((r) => r.kind === 'event');
            assert.deepEqual(carried.map((r) => [r.watch, r.eventId, r.data]), [['w-rec', 'a', { n: 1 }]], 'the new session has it, to be shown');
            assert.ok(Number(JSON.parse(readFileSync(join(a.spool.dir, 'delivered.pos'), 'utf8')).bytes) > 0, 'and the old session counts it as handed over');
            // This session shows it.
            writeFileSync(join(b.spool.dir, 'delivered.pos'), JSON.stringify({ bytes: Buffer.byteLength(readFileSync(b.spool.file, 'utf8')) }));
        } finally {
            await b.m.stop();
        }
        // A third session does not get it again, from either.
        const c = session(dir, 'sess-c');
        try {
            c.m.start();
            await until(() => c.streams.length === 1);
            assert.deepEqual(c.events(), []);
        } finally {
            await c.m.stop();
        }
    });

    test('an event a session did show is not carried to the next one', async () => {
        const dir = temp();
        oneWatch(dir);
        const a = session(dir, 'sess-a');
        a.m.start();
        await until(() => a.streams.length === 1);
        a.streams[0]!.on.active({ cursor: 'c0', heartbeatMs: 60000 });
        a.streams[0]!.on.event({ eventId: 'a', name: 'x', timestamp: '2026-11-24T00:00:00Z', data: {}, cursor: 'c1' });
        await until(() => a.events().includes('a'));
        // Handed over: the hooks module acknowledged the whole spool.
        writeFileSync(join(a.spool.dir, 'delivered.pos'), JSON.stringify({ bytes: Buffer.byteLength(readFileSync(a.spool.file, 'utf8')) }));
        await a.m.stop();
        const b = session(dir, 'sess-b');
        try {
            b.m.start();
            await until(() => b.streams.length === 1);
            assert.deepEqual(b.events(), []);
        } finally {
            await b.m.stop();
        }
    });

    test('what an earlier session never showed is shown whatever became of its watch and of its process id', async () => {
        const dir = temp();
        oneWatch(dir);
        const a = new Spool(dir, 'sess-a');
        a.append({ kind: 'event', watch: 'w-gone', server: 's', event: 'x', eventId: 'last', data: {} });
        a.append({ kind: 'notice', watch: 'w-gone', text: 'Watch w-gone ended. It has been removed.' });
        const project = new ProjectState(dir, '/project/recovery');
        // Listed by an earlier version, before a restart gave its process id to another process.
        const file = join(project.dir, 'sessions.json');
        writeFileSync(file, JSON.stringify({ sessions: [{ session: 'sess-a', pid: process.ppid }] }));
        utimesSync(file, new Date(0), new Date(0));
        const b = session(dir, 'sess-b');
        b.m.start();
        await until(() => b.streams.length === 1);
        await b.m.stop();
        assert.deepEqual(b.spool.all().map((r) => r.eventId ?? r.text), ['last', 'Watch w-gone ended. It has been removed.']);
        const c = session(dir, 'sess-c');
        writeFileSync(join(b.spool.dir, 'delivered.pos'), JSON.stringify({ bytes: Buffer.byteLength(readFileSync(b.spool.file, 'utf8')) }));
        c.m.start();
        await until(() => c.streams.length === 1);
        await c.m.stop();
        assert.deepEqual(c.spool.all(), [], 'and shown once');
    });

    test('everything not shown is read from an earlier spool, wherever in a character the reading of its shown part starts', () => {
        for (let pad = 0; pad < 4; pad++) {
            const dir = temp();
            const spool = new Spool(dir, 'sess-a');
            const row = (eventId: string, text: string) => ({ kind: 'event' as const, watch: 'w-rec', server: 's', event: 'x', eventId, data: { text } });
            spool.append(row('pad', 'a'.repeat(pad)));
            spool.appendMany(Array.from({ length: 30 }, (_, i) => row(`shown-${i}`, '€'.repeat(60_000))));
            const delivered = readFileSync(spool.file).length;
            writeFileSync(join(spool.dir, 'delivered.pos'), JSON.stringify({ bytes: delivered }));
            spool.append(row('waiting', 'x'));
            const peek = peekSpool(dir, 'sess-a');
            assert.deepEqual(peek.records.filter((r) => r.end > peek.delivered).map((r) => r.rec.eventId), ['waiting'], `after ${pad} more bytes`);
            assert.equal(peek.records.at(-1)!.end, peek.size);
            fs.rmSync(dir, { recursive: true });
        }
        const dir = temp();
        const spool = new Spool(dir, 'sess-a');
        for (let i = 0; i < 9; i++) spool.append({ kind: 'event', watch: 'w-rec', server: 's', event: 'x', eventId: `big-${i}`, data: { text: 'x'.repeat(2 * 1024 * 1024) } });
        assert.equal(peekSpool(dir, 'sess-a').records.length, 9, 'however much is waiting');
        fs.rmSync(dir, { recursive: true });
    });

    // Found by TLC on the model of 0.5.0 (model/README.md, "seen forgotten"): the next session took
    // the earlier one off the list before it had saved the seen ids it read in its spool, so a stop
    // or a failed save in between forgot them, and the event was stored and shown again.
    test('seen ids read in an earlier session\'s spool are saved before it is taken off the list; if they cannot be, it stays listed', async () => {
        const dir = temp();
        oneWatch(dir);
        // Session a wrote the event down and showed it; its helper stopped before it saved the
        // watch after it, so the saved cursor is from before the event.
        const spoolA = new Spool(dir, 'sess-a');
        spoolA.append({ kind: 'event', watch: 'w-rec', server: 's', event: 'x', eventId: 'a', data: {} });
        writeFileSync(join(spoolA.dir, 'delivered.pos'), JSON.stringify({ bytes: Buffer.byteLength(readFileSync(spoolA.file, 'utf8')) }));
        new ProjectState(dir, '/project/recovery').list('sess-a');
        // The next session's helper cannot save the watches (the disk is full, say), and stops.
        const b = session(dir, 'sess-b');
        b.project.save = () => {
            throw new Error('ENOSPC');
        };
        b.m.start();
        await until(() => b.streams.length === 1);
        await b.m.stop();
        assert.ok(b.project.listed().some((x) => x.session === 'sess-a'), 'session a is still listed');
        // Its next helper can save. The server sends the event again, from the saved cursor.
        const b2 = session(dir, 'sess-b');
        try {
            b2.m.start();
            await until(() => b2.streams.length === 1);
            assert.equal(b2.streams[0]!.cursor, 'c0');
            b2.streams[0]!.on.active({ cursor: 'c0', heartbeatMs: 60000 });
            b2.streams[0]!.on.event({ eventId: 'a', name: 'x', timestamp: '2026-11-24T00:00:00Z', data: {}, cursor: 'c1' });
            b2.streams[0]!.on.event({ eventId: 'b', name: 'x', timestamp: '2026-11-24T00:00:01Z', data: {}, cursor: 'c2' });
            await until(() => b2.events().includes('b'));
            assert.deepEqual(b2.events(), ['b'], 'event a, seen in session a, is not stored again');
            assert.ok(!b2.project.listed().some((x) => x.session === 'sess-a'), 'and session a is off the list now that its ids are saved');
        } finally {
            await b2.m.stop();
        }
    });
});

describe('a spool the disk failed under', () => {
    const record = (eventId: string) => ({ kind: 'event' as const, watch: 'w-rec', server: 's', event: 'x', eventId, data: { text: 'some words' } });
    const ids = (spool: Spool) => spool.all().map((r) => [r.id, r.eventId]);
    /** Runs `body` with functions of node:fs replaced, and puts them back. */
    const withFs = (stubs: Record<string, unknown>, body: () => void) => {
        const real = Object.fromEntries(Object.keys(stubs).map((k) => [k, (fs as never as Record<string, unknown>)[k]]));
        Object.assign(fs, stubs);
        syncBuiltinESMExports();
        try {
            body();
        } finally {
            Object.assign(fs, real);
            syncBuiltinESMExports();
        }
    };
    const fails = (code: string) => () => {
        throw Object.assign(new Error(code), { code });
    };

    test('a write the disk cut short takes nothing: the events sent again are stored once and can be read', () => {
        const spool = new Spool(temp(), 'sess-a');
        spool.append(record('a'));
        const write = fs.writeSync as (fd: number, b: Buffer, at: number, n: number) => number;
        let calls = 0;
        withFs({ writeSync: (fd: number, b: Buffer, at: number) => (calls++ ? fails('ENOSPC')() : write(fd, b, at, 20)) }, () => assert.throws(() => spool.append(record('b')), /ENOSPC/));
        assert.deepEqual(ids(spool), [['e1', 'a']]);
        spool.append(record('b'));
        assert.deepEqual(ids(spool), [['e1', 'a'], ['e2', 'b']]);
        assert.equal(spool.get('e2')?.eventId, 'b');
    });

    test('events that could not be flushed were not taken: sent again, they are stored once', () => {
        const spool = new Spool(temp(), 'sess-a');
        withFs({ fsyncSync: fails('EIO') }, () => assert.throws(() => spool.appendMany([record('a'), record('b')]), /EIO/));
        assert.deepEqual(ids(spool), []);
        spool.appendMany([record('a'), record('b')]);
        assert.deepEqual(ids(spool), [['e1', 'a'], ['e2', 'b']]);
    });

    test('a line cut short by a crash is passed over, and the events after it can be read', () => {
        const dir = temp();
        const before = new Spool(dir, 'sess-a');
        before.append(record('a'));
        appendFileSync(before.file, '{"id":"e2","kind":"ev');
        const spool = new Spool(dir, 'sess-a');
        assert.deepEqual(ids(spool), [['e1', 'a']]);
        const [b] = spool.appendMany([record('b')]);
        spool.append(record('c'));
        assert.deepEqual(spool.all().map((r) => r.eventId), ['a', 'b', 'c']);
        assert.equal(spool.get(b!.id)?.eventId, 'b');
        assert.equal(new Set(spool.all().map((r) => r.id)).size, 3);
        assert.match(new Delivery(spool).take()!.lines[0]!, /3 new events/);
    });
});
