import assert from "node:assert/strict";
import path from "node:path";
import { TaskStore } from "../core/src/store.ts";

export function observe(scratch) {
  return [[1, 2], [2, 1]].map(order => {
    const base = path.join(scratch, "order-" + order[0]);
    const open = session => new TaskStore(base, "thread-" + session);
    const id = "t-000001";
    const trace = [{ state: { created: [], lastResult: 0 } }];
    const created = [];
    for (const s of order) {
      open(s).add({ id, taskId: "remote-" + s, outcome: "open" });
      created.push(s);
      trace.push({ action: "Start", params: [s], state: { created: [...created] } });
      for (const reader of [1, 2]) {
        const task = open(reader).get(id); // reopen the on-disk store on every lookup
        const lastResult = task ? Number(task.taskId.split("-")[1]) : 0;
        assert.equal(lastResult, created.includes(reader) ? reader : 0);
        trace.push({ action: "Lookup", params: [reader], state: { lastReader: reader, lastResult } });
      }
    }
    return trace;
  });
}
