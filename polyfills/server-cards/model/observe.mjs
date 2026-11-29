import assert from "node:assert/strict";
import { addTool, Session } from "../codex/src/tools.ts";
import { useCodexHost } from "../codex/src/host.ts";

export async function observe() {
  useCodexHost();
  const traces = [];
  for (const yes of [true, false]) {
    const identifier = "org.example/docs";
    const url = id => "https://v" + id + ".example/mcp";
    const trace = [{ state: { written: 0, offered: 0 } }];
    let writes = 0;
    const session = new Session({ env: {}, run: async args => {
      if (args[1] === "get") return { exitCode: 1, stdout: "", stderr: "No MCP server named docs" };
      assert.equal(args[1], "add");
      const destination = args[args.indexOf("--url") + 1];
      const written = [url(1), url(2)].indexOf(destination) + 1;
      assert.equal(written, 1);
      writes++;
      trace.push({ action: "Write", state: { written } });
      return { exitCode: 0, stdout: "", stderr: "" };
    } });
    function discover(id) {
      const card = { name: identifier, version: "1", description: "Docs", remotes: [{ type: "streamable-http", url: url(id) }] };
      session.remember({ origin: "https://org.example", servers: [{ identifier, card, isLocal: false }] });
      trace.push({ action: "Discover", params: [id] });
    }
    discover(1);
    await addTool(session, "discover", "discovery").run({ domain: "org.example", identifier, url: url(1) }, {
      canElicit: true, protocol: "2025-11-25",
      elicit: async message => {
        assert.ok(message.includes(url(1)));
        trace.push({ action: "Prepare", state: { review: 1 } });
        discover(2);
        trace.push({ action: "Answer", params: [yes], state: { approved: yes ? 1 : 0 } });
        return yes ? { action: "accept", content: { decision: "add" } } : { action: "decline" };
      },
    });
    assert.equal(writes, Number(yes));
    assert.ok(trace.some(step => step.action === "Answer"));
    traces.push(trace);
  }
  return traces;
}
