// One session open in several windows: which one follows a task, and which one tells the person it finished.
// Most of the time here is spent waiting, and each test has its own session and server, so they run together.

import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { choose, FakeCodex, idOf, newThread, sleep, stopServers, waitFor, world, type World } from './harness.ts';

const open: FakeCodex[] = [];
after(async () => {
    for (const c of open) await c.close().catch(() => {});
    stopServers();
});

async function started(w: World, env: Record<string, string> = {}) {
    const c = new FakeCodex(w, { env });
    open.push(c);
    await c.initialize();
    return c;
}
/** The wakes that name a task. */
const wakesFor = (w: World, id: string) => w.wakes().filter(wake => JSON.stringify(wake).includes(id));

describe('one session in several windows', { concurrency: true }, () => {
    test('a second window leaves the polling to the first, and takes it over when the first goes', async () => {
        const w = await world({ http: true, fixtureEnv: { FIXTURE_TASK_MS: '3000' } });
        const thread = newThread();
        const a = await started(w);
        a.respond = choose('start');
        const id = idOf((await a.call('start_task', { server: 'jobs', tool: 'slow', arguments: { text: 'two' } }, thread)).text)!;
        const b = await started(w);
        await b.call('list_tasks', {}, thread);
        await a.close();
        open.splice(open.indexOf(a), 1);
        await waitFor(() => w.wakes()[0], 20000, 'the wake from the second window');
        assert.equal((await b.call('get_task_result', { task: id }, thread)).content[0]?.text, 'done: two');
    });

    test('a task started in a second window is followed by the first, whose saved results stay', async () => {
        const w = await world({ http: true });
        const thread = newThread();
        const a = await started(w);
        a.respond = choose('start');
        const first = idOf((await a.call('start_task', { server: 'jobs', tool: 'slow', arguments: { text: 'one' } }, thread)).text)!;
        const b = await started(w);
        // The first task finishes, and is saved, while the second window's form is open.
        b.respond = async () => {
            await waitFor(() => w.wakes().length === 1, 10000, 'the first wake');
            await waitFor(() => /woke the session about/.test(w.helperLog()), 5000, 'the saved wake');
            return choose('start')();
        };
        const answer = (await b.call('start_task', { server: 'jobs', tool: 'slow', arguments: { text: 'two' } }, thread)).text;
        const second = idOf(answer)!;
        assert.match(answer, /The session will be told when it finishes/);
        assert.equal((await b.call('get_task_result', { task: first }, thread)).content[0]?.text, 'done: one');
        await waitFor(async () => / completed\./.test((await b.call('get_task', { task: second }, thread)).text), 15000, 'the second task to finish');
        await waitFor(() => w.wakes().length === 2, 10000, 'the second wake');
        assert.equal((await b.call('get_task_result', { task: second }, thread)).content[0]?.text, 'done: two');
        assert.equal(w.wakes().filter(wake => JSON.stringify(wake).includes(first)).length, 1);
    });

    test('a task started in a second window is told once while a window that cannot be woken follows it', async () => {
        const w = await world({ http: true, fixtureEnv: { FIXTURE_TASK_MS: '1500' } });
        const thread = newThread();
        // The first window shows the session in an app that does not say what started its turn, so it holds its wakes.
        const a = await started(w);
        await a.call('list_tasks', {}, thread, { trigger: null });
        const b = await started(w);
        b.respond = choose('start');
        const answer = (await b.call('start_task', { server: 'jobs', tool: 'slow', arguments: { text: 'two' } }, thread)).text;
        const id = idOf(answer)!;
        assert.match(answer, /The session will be told when it finishes/);
        await waitFor(() => wakesFor(w, id)[0], 25000, 'the wake about the second window\'s task');
        assert.equal(a.child.exitCode, null);
        // Neither window tells it again: not on its next look, and not when the other one closes.
        await sleep(6500);
        await a.close();
        open.splice(open.indexOf(a), 1);
        await sleep(6500);
        assert.equal(wakesFor(w, id).length, 1);
    });

    test('a notice held by the window that polls is told by the next window the person uses', async () => {
        const w = await world({ http: true });
        const thread = newThread();
        const a = await started(w);
        await a.call('list_tasks', {}, thread, { trigger: null });
        const b = await started(w);
        b.respond = choose('start');
        const id = idOf((await b.call('start_task', { server: 'jobs', tool: 'slow', arguments: { text: 'two' } }, thread)).text)!;
        // The window that started it goes before the task is told.
        await b.close();
        open.splice(open.indexOf(b), 1);
        await waitFor(() => /held until the person's next turn/.test(w.helperLog()), 15000, 'the held notice');
        assert.equal(wakesFor(w, id).length, 0);
        const c = await started(w);
        await c.call('list_tasks', {}, thread);
        await waitFor(() => wakesFor(w, id)[0], 15000, 'the wake from the third window');
        await sleep(6500);
        assert.equal(wakesFor(w, id).length, 1);
    });

    test('two windows that can both be woken tell a finished task once', async () => {
        const w = await world({ http: true, fixtureEnv: { FIXTURE_TASK_MS: '1000' } });
        const thread = newThread();
        const a = await started(w);
        await a.call('list_tasks', {}, thread);
        const b = await started(w);
        b.respond = choose('start');
        const id = idOf((await b.call('start_task', { server: 'jobs', tool: 'slow', arguments: { text: 'two' } }, thread)).text)!;
        await waitFor(() => wakesFor(w, id)[0], 15000, 'the wake');
        await sleep(11000);
        assert.equal(wakesFor(w, id).length, 1);
    });

    test('a window that closes while Codex takes its wake leaves no second wake to another window', async () => {
        const w = await world({ http: true });
        const mode = join(w.dir, 'mode');
        writeFileSync(mode, 'queueslow');
        const thread = newThread();
        const a = await started(w, { FAKE_CODEX_MODE: mode });
        a.respond = choose('start');
        const b = await started(w, { FAKE_CODEX_MODE: mode });
        const id = idOf((await a.call('start_task', { server: 'jobs', tool: 'slow', arguments: { text: 'two' } }, thread)).text)!;
        await b.call('list_tasks', {}, thread);
        await waitFor(() => wakesFor(w, id)[0], 15000, 'the wake');
        await a.close();
        open.splice(open.indexOf(a), 1);
        await sleep(8000);
        assert.equal(wakesFor(w, id).length, 1);
    });
});
