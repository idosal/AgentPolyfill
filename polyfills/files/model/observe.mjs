import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { Agent, createServer } from "node:http";
import { duplexPair } from "node:stream";
import path from "node:path";
import { downloadAll } from "../core/src/download.ts";
import { readTarget } from "../core/src/targets.ts";

// Environments without loopback listeners can still exercise Node's HTTP parser,
// the production GET, and the exact same response handlers over paired streams.
async function listen(server) {
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => { server.off("error", reject); resolve(); });
    });
    return { port: server.address().port, close() { server.closeAllConnections(); server.close(); } };
  } catch (error) {
    if (error.code !== "EPERM" && error.code !== "EACCES") throw error;
  }
  const previous = Agent.prototype.createConnection;
  const port = 44001;
  const streams = [];
  Agent.prototype.createConnection = function (options) {
    assert.equal(options.host, "127.0.0.1");
    assert.equal(Number(options.port), port);
    const [client, peer] = duplexPair();
    for (const stream of [client, peer]) {
      streams.push(stream);
      stream.setTimeout = stream.setNoDelay = stream.setKeepAlive = stream.ref = stream.unref = () => stream;
      stream.destroySoon = () => stream.end();
    }
    server.emit("connection", peer);
    return client;
  };
  return { port, close() {
    Agent.prototype.createConnection = previous;
    for (const stream of streams) stream.destroy();
  } };
}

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
    const endpoint = await listen(server);
    const origin = "http://127.0.0.1:" + endpoint.port;
    const targets = [1, 2].map(f => readTarget({
      name: "orders.csv", mimeType: "text/csv", size: 5, url: origin + "/" + f, credentials: "omit",
      digest: { algorithm: "sha-256", value: createHash("sha256").update("good" + f).digest("base64url") },
    }));
    let outcomes;
    try {
      outcomes = await downloadAll(targets, { from: { allowed: new Set([origin]) }, folder: async () => folder });
    } finally { endpoint.close(); }
    settle();
    trace.push({ action: "Finish", state: { phase: "done", part: [] } });
    assert.deepEqual(outcomes.map(outcome => "saved" in outcome), kinds);
    assert.deepEqual(readdirSync(folder).sort(), kinds[0] && kinds[1] ? ["orders-2.csv", "orders.csv"] : kinds.includes(true) ? [path.basename(outcomes.find(o => "saved" in o).saved.path)] : []);
    traces.push(trace);
  }
  return traces;
}
