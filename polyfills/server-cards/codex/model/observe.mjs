import assert from "node:assert/strict";
import { resolveAdd, Session } from "../src/tools.ts";

export function observe() {
  const identifier = "org.example/docs";
  const sessions = [new Session({}), new Session({})];
  const url = id => "https://v" + id + ".example/mcp";
  const trace = [{ state: { link: 0 } }];
  for (const id of [1, 2]) {
    const session = sessions[id - 1];
    const args = { identifier, domain: "org.example", url: url(id) };
    assert.ok("deny" in resolveAdd(session, args, "discover_mcp_servers"));
    const card = { name: identifier, remotes: [{ type: "streamable-http", url: url(id) }] };
    session.remember({ origin: "https://org.example", servers: [{ card, identifier }] });
    trace.push({ action: "Discover", params: [id, id] });
    assert.ok("deny" in resolveAdd(session, { ...args, url: url(3 - id) }, "discover_mcp_servers"));
    const { plan } = resolveAdd(session, args, "discover_mcp_servers");
    assert.equal(plan.url, url(id));
    trace.push({ action: "Prepare", params: [id, id], state: { link: id, selected: id } });
  }
  return [trace];
}
