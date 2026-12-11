import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ASK_AGAIN, displayRequest, showQuestion, askTyped, CONFIRM_TTL_MS, confirmFromPrompt, consume, openQuestion, purge, registerServer, sweep, unregisterServer } from '../src/confirm.ts';

const hash = s => createHash('sha256').update(s).digest('hex');
const question = 'Export the October orders?';
const entry = { url: 'https://shop.example' };
const bound = JSON.stringify([entry, { limit: 5 }]);
const original = [question, bound];
const digits = c => 1_000_000 + c;

export function observe(scratch) {
    assert.equal(CONFIRM_TTL_MS, 15 * 60_000);
    const traces = [];

    function scenario(run, changed = ['Export the November orders?', bound]) {
        const base = join(scratch, String(traces.length));
        const file = join(base, 'files-confirmation.sqlite');
        const session = 'session';
        const marker = join(base, 'files-permits', hash(session));
        const requests = [original, changed];
        const bindings = requests.map(([text, policy]) => hash(text + '\0' + policy));
        const reserved = [];
        const epochs = new Map();
        let instance, epoch = 0;
        let now = 10;
        const clock = () => now;
        let writer;
        function state() {
            const lock = writer ? 'held' : 'free';
            let q;
            let liveServer = false;
            if (existsSync(file)) {
                const db = new DatabaseSync(file);
                try {
                    q = db.prepare('SELECT * FROM questions WHERE session=?').get(session);
                    const registrations = db.prepare('SELECT instance, pid FROM server_instances').all();
                    for (const row of registrations) {
                        assert.ok(epochs.has(row.instance));
                        assert.equal(row.pid, process.pid);
                        liveServer = true;
                    }
                    assert.deepEqual(db.prepare('SELECT code FROM issued_codes ORDER BY code').all().map(r => r.code), reserved.map(digits));
                } finally { db.close(); }
            }
            const origin = q?.approved_instance == null ? 0 : epochs.get(q.approved_instance);
            assert.notEqual(origin, undefined);
            const server = { liveServer, epoch, origin };
            if (!q) return { phase: 'empty', code: 0, binding: 0, permit: false, expired: false, lock, ...server };
            const binding = bindings.indexOf(q.binding) + 1;
            assert.ok(binding && q.question === hash(requests[binding - 1][0]));
            const code = q.code - digits(0);
            assert.ok(reserved.includes(code));
            assert.equal(q.phrase, 'save shop orders ' + q.code);
            const permit = existsSync(marker) && readFileSync(marker, 'utf8') === String(q.code);
            return { phase: q.approved ? 'approved' : q.shown ? 'shown' : 'pending', binding, code, permit, expired: now > q.issued + CONFIRM_TTL_MS, lock, ...server };
        }
        const trace = [{ state: state() }];
        const step = (action, params = []) => trace.push({ action, ...(params.length ? { params } : {}), state: state() });
        function ask(k = 1, show = true) {
            const [text, policy] = requests[k - 1];
            // Retry every prior code on issue, including ones cleared by a sweep or purge.
            const candidates = [...reserved, reserved.length + 1];
            const result = askTyped(base, session, 'shop', 'orders', text, policy, {
                now: clock, drawCode: () => { assert.ok(candidates.length); return digits(candidates.shift()); }
            });
            if ('unavailable' in result) {
                assert.match(result.unavailable, /busy/);
                step('Busy');
                return;
            }
            if ('ready' in result) {
                step('Prepare', [k]);
                assert.equal(state().phase, 'approved');
                return result.ready - digits(0);
            }
            const c = +result.pending.split(' ').at(-1) - digits(0);
            const repeat = reserved.includes(c);
            if (!repeat) reserved.push(c);
            assert.deepEqual(openQuestion(base, session, clock), { questionHash: hash(text), phrase: result.pending, reference: result.reference });
            step(repeat ? 'Prepare' : 'Issue', repeat ? [k] : [k, c]);
            if (show && state().phase === 'pending') {
                assert.ok(showQuestion(base, session, displayRequest(text, result.reference), () => {}, clock));
                step('Show');
            }
            return c;
        }
        function say(c, on = true) {
            const before = state();
            const text = c ? '  save \tshop  orders ' + digits(c) + '  ' : 'cancel';
            const yes = confirmFromPrompt(base, session, text, on, clock);
            const accepts = !writer && on && before.phase === 'shown' && before.permit && !before.expired && before.code === c;
            const unseen = on && before.phase === 'pending' && before.code === c;
            assert.equal(yes, accepts ? 'shop / orders' : unseen ? ASK_AGAIN : undefined);
            step(writer ? 'Withdraw' : 'Prompt', writer ? [] : [c, on]);
        }
        function dispatch(c, policy = 'current') {
            const before = state();
            const k = policy === 'changed' ? 3 - before.binding : before.binding;
            const allowed = consume(base, session, digits(c), () => policy, clock);
            if (before.phase !== 'approved' || before.code !== c) { assert.equal(allowed, false); step('Miss', [c]); }
            else if (policy === 'off') { assert.equal(allowed, false); step('Purge'); }
            else if (allowed) step('Consume', [k, c]);
            else step('Reject', [k]);
        }
        run({
            ask, say, dispatch,
            start() {
                instance = registerServer(base);
                assert.ok(!epochs.has(instance));
                epoch = epoch === 1 ? 2 : 1;
                epochs.set(instance, epoch);
                step('Start');
            },
            stop() { unregisterServer(base, instance); step('Stop'); },
            deadline(late) { now = 10 + CONFIRM_TTL_MS + Number(late); if (late) step('Expire'); },
            expireDuringLookup(c) {
                const k = state().binding;
                const allowed = consume(base, session, digits(c), () => {
                    now = 10 + CONFIRM_TTL_MS + 1;
                    step('Expire');
                    return 'current';
                }, clock);
                assert.equal(allowed, false);
                step('Reject', [k]);
            },
            sweep() { sweep(base, clock); step('Sweep'); },
            purge() {
                if (writer) { assert.throws(() => purge(base), /locked/); step('Withdraw'); }
                else { purge(base); step('Purge'); }
            },
            hold() { writer = new DatabaseSync(file); writer.exec('BEGIN IMMEDIATE'); step('Hold'); },
            release() { writer.close(); writer = undefined; step('Release'); }
        });
        traces.push(trace);
    }
    scenario(s => { const c = s.ask(); s.ask(); s.deadline(false); s.say(c); s.say(c); s.dispatch(s.ask()); s.dispatch(c); });
    scenario(s => { const c = s.ask(); s.say(c); s.say(0); s.say(c); s.ask(); });
    scenario(s => { const c = s.ask(); s.say(c); s.say(c, false); s.say(c); s.ask(); });
    scenario(s => { const c = s.ask(); s.deadline(true); s.say(c); s.ask(); });
    scenario(s => { s.say(s.ask()); const prepared = s.ask(); s.deadline(true); s.dispatch(prepared); });
    scenario(s => { const c = s.ask(); s.say(c); s.dispatch(s.ask(), 'changed'); s.ask(2); });
    scenario(s => { s.say(s.ask()); s.dispatch(s.ask(), 'off'); s.ask(); });
    for (const changed of [
        ['Export the November orders?', bound],
        [question, JSON.stringify([{ url: 'https://other.example' }, { limit: 5 }])],
        [question, JSON.stringify([entry, { limit: 2 }])]
    ]) {
        scenario(s => { const first = s.ask(); s.say(first); const ready = s.ask(); const next = s.ask(2); s.say(first); s.say(next); s.dispatch(ready); s.dispatch(s.ask(2)); }, changed);
    }
    scenario(s => { const c = s.ask(); s.say(c); s.purge(); s.say(c); s.ask(); s.purge(); s.ask(); });
    scenario(s => { s.ask(); s.sweep(); s.deadline(true); s.sweep(); s.ask(); s.sweep(); });
    scenario(s => { s.say(s.ask()); const ready = s.ask(); s.hold(); s.ask(); s.say(0); s.release(); s.dispatch(ready); s.ask(); });
    scenario(s => { s.say(s.ask()); s.expireDuringLookup(s.ask()); });
    scenario(s => { s.say(s.ask()); s.hold(); s.purge(); s.release(); s.ask(); });
    scenario(s => { s.start(); const c = s.ask(); s.stop(); s.say(c); s.start(); s.dispatch(s.ask()); s.dispatch(c); });
    scenario(s => { s.start(); const c = s.ask(); s.say(c); s.stop(); s.start(); s.dispatch(c); s.ask(); });
    scenario(s => { const c = s.ask(); s.ask(1, false); s.say(c); s.dispatch(c); });
    scenario(s => { const c = s.ask(1, false); s.say(c); s.dispatch(c); });
    return traces;
}
