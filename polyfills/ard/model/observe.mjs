import assert from "node:assert/strict";
import { search } from "../claude-code/mod/hooks/registry.ts";

export async function observe() {
  const traces = [];
  const url = id => "https://r" + id + ".example/search";
  for (const seeds of [[1, 2], [2, 1]]) {
    const asked = [], followed = [];
    const trace = [{ state: { phase: "review", asked: [] } }, { action: "Review", params: [true] }];
    const post = async endpoint => {
      const id = Number(new URL(endpoint).hostname.slice(1).split(".")[0]);
      assert.ok(!asked.includes(id), "duplicate registry request");
      asked.push(id);
      if (seeds.includes(id)) {
        trace.push({ action: "AskSeed", params: [id], state: { asked: [...asked] } });
      } else {
        if (!followed.length) trace.push({ action: "StartReferrals" });
        followed.push(id);
        trace.push({ action: "Follow", params: [id], state: { asked: [...asked], followed: [...followed] } });
      }
      const refs = seeds.includes(id) ? [2, 3, 4, 5, 6, 3] : [7];
      return { ok: true, status: 200, text: JSON.stringify({ results: [], referrals: refs.map(n => ({ url: url(n) })) }) };
    };
    await search(post, "weather", seeds.map(url));
    assert.deepEqual(followed, [3, 4, 5]);
    traces.push(trace);
  }
  return traces;
}
