import assert from "node:assert/strict";
import { createRouter } from "../routing.mjs";
import { nativeBridge } from "../native.mjs";

export async function observe() {
  nativeBridge.interactive = true;
  const trace = [{ state: { origin: 0, client: 1, uri: 1 } }];
  const definition = uri => ({ name: "open", _meta: { ui: { resourceUri: "ui://demo/" + uri } } });
  const client = { connectionState: "connected", async callTool() { return { content: [] }; } };
  const owner = { client, entry: { name: "fixture", config: {} } };
  nativeBridge.catalog(client, [definition(1)]);
  const result = await nativeBridge.call(owner, client, "open", {}, {});
  const receipt = nativeBridge.take(result.content);
  trace.push({ action: "Open", state: { origin: 1, resource: 1 } });
  const read = () => receipt.resource("tools/list", {});
  assert.equal((await read()).tools.length, 1);
  trace.push({ action: "Use", state: { read: true } });
  owner.client = { ...client };
  await assert.rejects(read);
  trace.push({ action: "Replace", params: [2] });
  owner.client = client;
  trace.push({ action: "Replace", params: [1] });
  nativeBridge.catalog(client, [definition(2)]);
  await assert.rejects(read);
  trace.push({ action: "Refresh", params: [2] });
  nativeBridge.catalog(client, [definition(1)]);
  trace.push({ action: "Refresh", params: [1] });
  client.connectionState = "disconnected";
  await assert.rejects(read);
  trace.push({ action: "Connect", params: [false] });
  client.connectionState = "connected";
  trace.push({ action: "Connect", params: [true] });
  assert.equal((await read()).tools.length, 1);
  trace.push({ action: "Use" });
  nativeBridge.interactive = false;
  owner.entry.scope = "extension";
  const router = createRouter();
  const group = router.add(() => true);
  group.bridge.interactive = true;
  router.catalog(owner, client, [definition(1)]);
  const scoped = await router.call(owner, client, "open", {}, {});
  const bound = group.bridge.take(scoped.content);
  assert.equal((await bound.resource("tools/list", {})).tools.length, 1);
  group.stop();
  await assert.rejects(bound.resource("tools/list", {}));
  return [trace, [
    { state: { permitted: true } },
    { action: "Open", state: { origin: 1 } },
    { action: "Use", state: { read: true } },
    { action: "Withdraw", state: { permitted: false } },
  ]];
}
