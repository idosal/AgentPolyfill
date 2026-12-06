import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { downloadAll } from "../core/src/download.ts";
import { readTarget } from "../core/src/targets.ts";

// The production download code, against a local file server. The person's answer and the tool call come
// before it, in the app (codex/test/flow-test.ts): the probe starts after them.
export async function observe(scratch) {
  const traces = [];
  for (const kinds of [[true, true], [true, false], [false, true], [false, false]]) {
    const folder = path.join(scratch, kinds.join("-"));
    mkdirSync(folder);
    const trace = [{ state: { calls: 0, named: [] } }, { action: "Answer", params: [true] }, { action: "Call", state: { calls: 1 } }];
    let receiving = 0;
    function settle() {
      if (!receiving) return;
      const kept = readdirSync(folder);
      assert.ok(!kept.some(name => name.startsWith(".")), "a file that failed or was named left its part behind");
      const named = [1, 2].filter(f => kept.some(name => readFileSync(path.join(folder, name), "utf8") === "good" + f || readFileSync(path.join(folder, name), "utf8") === "evil" + f));
      trace.push({ action: "Settle", params: [receiving], state: { named, part: [] } });
      receiving = 0;
    }
    const server = createServer((request, response) => {
      settle();
      const f = Number(request.url.slice(1));
      const good = kinds[f - 1];
      receiving = f;
      trace.push({ action: "Receive", params: [f, good], state: { part: [f] } });
      response.end((good ? "good" : "evil") + f);
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const origin = "http://127.0.0.1:" + server.address().port;
    const targets = [1, 2].map(f => readTarget({
      name: "orders.csv", mimeType: "text/csv", size: 5, url: origin + "/" + f, credentials: "omit",
      digest: { algorithm: "sha-256", value: createHash("sha256").update("good" + f).digest("base64url") },
    }));
    const outcomes = await downloadAll(targets, { from: { allowed: new Set([origin]) }, folder: async () => folder });
    settle();
    trace.push({ action: "Finish", state: { phase: "done", part: [] } });
    assert.deepEqual(outcomes.map(outcome => "saved" in outcome), kinds);
    assert.deepEqual(readdirSync(folder).sort(), kinds[0] && kinds[1] ? ["orders-2.csv", "orders.csv"] : kinds.includes(true) ? [path.basename(outcomes.find(o => "saved" in o).saved.path)] : []);
    server.closeAllConnections();
    server.close();
    traces.push(trace);
  }
  return traces;
}
