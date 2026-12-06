import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { createClaimStore } from "../../../core/src/bundle/index.ts";

async function observeOrder(directory, first) {
  // Closing stdin ends this claim holder without releasing any claims.
  const child = spawn(process.execPath, ["-e", "process.stdin.resume()"], { stdio: ["pipe", "ignore", "ignore"] });
  const closed = once(child, "close");
  try {
    await once(child, "spawn");
    const sessions = [1, 2], owners = [1, 2];
    const other = 3 - first;
    const pid = copy => copy === first ? child.pid : process.pid;
    const stores = new Map();
    for (const s of sessions) {
      for (const c of owners) {
        stores.set(s + "/" + c, createClaimStore({ directory, session: String(s), holder: String(c), hostPid: pid(c) }));
      }
    }
    const store = (s, c) => stores.get(s + "/" + c);
    const trace = [];
    async function record(action, params, result) {
      const holders = [];
      for (const s of sessions) {
        for (const p of owners) {
          const live = await store(s, other).read(String(p));
          if (live) assert.equal(live.pid, pid(Number(live.holder)));
          holders.push(live ? Number(live.holder) : 0);
        }
      }
      const state = { holders, result };
      trace.push(action ? { action, params, state } : { state });
    }
    async function take(s, c, batch) {
      const requested = batch === 3 ? ["1", "2", "1"] : [String(batch)];
      const taken = await store(s, c).takeMany(requested);
      assert.equal(new Set(taken).size, taken.length);
      await record("Take", [s, c, batch], taken.map(Number));
    }
    async function release(s, c, p) {
      const removed = await store(s, c).release(String(p));
      await record("Release", [s, c, p], removed ? [p] : []);
    }
    await record(null, [], []);
    const racers = [first, other];
    const batches = await Promise.all(racers.map(c => store(1, c).takeMany(["1", "2"])));
    // Both requests cover the same two free slots. Only the winner can linearize first.
    const winner = batches[0].length ? 0 : 1;
    const loser = 1 - winner;
    trace.push({ action: "Take", params: [1, racers[winner], 3], state: { result: batches[winner].map(Number) } });
    await record("Take", [1, racers[loser], 3], batches[loser].map(Number));
    for (const p of owners) await release(1, racers[winner], p);
    await take(1, first, 3);
    await take(1, first, 3);
    await release(1, other, 2);
    await take(1, other, 3);
    await take(2, other, 2);
    await take(2, first, 3);
    await release(1, first, 2);
    await take(1, other, 3);
    child.stdin.end();
    await closed;
    await record("Exit", [first], []);
    await take(1, other, 3);
    await take(2, other, 3);
    return trace;
  } finally {
    child.stdin.end();
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await closed;
  }
}

export async function observe(scratch) {
  const traces = [];
  for (const first of [1, 2]) traces.push(await observeOrder(join(scratch, "order-" + first), first));
  return traces;
}
