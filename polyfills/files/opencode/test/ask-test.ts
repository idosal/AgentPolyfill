// The question as the server side keeps it (src/ask.ts), with short waits.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Questions } from '../src/ask.ts';

const times = { seen: 80, answer: 200 };
const announced: [string, string][] = [];
const make = (fail = false) => new Questions(async (s, t) => {
    if (fail) throw new Error('no stream');
    announced.push([s, t]);
}, times);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('a question nobody takes is not asked, and one taken and left unanswered lapses', async () => {
    const q = make();
    assert.deepEqual(await q.ask('s1', 'T', 'M'), { unavailable: 'no OpenCode terminal or window showing this session took the question' });
    const asked = q.ask('s1', 'T', 'M');
    await sleep(10);
    const [, ticket] = announced.at(-1)!;
    assert.ok(q.question('s1', ticket).proof);
    await sleep(120); // longer than `seen`: taking it gave it the longer wait
    assert.deepEqual(await asked, { unavailable: 'the question was not answered in time' });
    assert.deepEqual(await make(true).ask('s1', 'T', 'M'), { unavailable: 'OpenCode could not send the question to its terminal or window' });
});

test('the proof is handed out once, to one session, and only it answers', async () => {
    const q = make();
    const asked = q.ask('s1', 'T', 'M');
    await sleep(10);
    const [, ticket] = announced.at(-1)!;
    assert.deepEqual(q.pending('s1'), { ticket });
    assert.deepEqual(q.question('s2', ticket), {});
    const { proof, title, message } = q.question('s1', ticket);
    assert.deepEqual([title, message], ['T', 'M']);
    assert.deepEqual(q.pending('s1'), {});
    assert.deepEqual(q.question('s1', ticket), {});
    q.reply('s1', ticket, 'guessed', 'accept');
    q.reply('s2', ticket, proof!, 'accept');
    q.reply('s1', ticket, proof!, 'decline');
    assert.equal(await asked, 'decline');
});

test("a session's questions come one after another; a cancelled call or a stopped plugin asks nothing", async () => {
    const q = make();
    const first = q.ask('s1', 'T', 'first');
    const second = q.ask('s1', 'T', 'second');
    await sleep(10);
    const [, t1] = announced.at(-1)!;
    assert.equal(q.question('s1', t1).message, 'first');
    const count = announced.length;
    q.reply('s1', t1, q.question('s1', t1).proof ?? '', 'accept');
    // The proof was taken once already: the second take gives nothing, so that reply did nothing.
    assert.equal(announced.length, count);
    const ac = new AbortController();
    const third = q.ask('s1', 'T', 'third', ac.signal);
    ac.abort();
    q.stop();
    assert.equal(await first, 'cancel');
    assert.equal(await second, 'cancel');
    assert.equal(await third, 'cancel');
    assert.equal(await q.ask('s1', 'T', 'later'), 'cancel');
});
