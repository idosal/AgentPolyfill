import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { SkillsHost, manifestHash, SKILLS_EXTENSION } from "../core/src/skills.ts";

export async function observe() {
  const uri = "skill://demo/weather/SKILL.md";
  const text = v => "---\nname: weather\ndescription: Weather.\n---\n\nVersion " + v;
  const entry = v => ({
    uri, frontmatter: { name: "weather", description: "Weather." },
    resources: [{ uri, size: Buffer.byteLength(text(v)), digest: "sha256:" + createHash("sha256").update(text(v)).digest("hex") }],
  });
  const traces = [];
  for (const changed of [false, true]) {
    let version = 1, reads = 0, gets = 0;
    const wire = {
      label: "demo", capabilities: { resources: {}, extensions: { [SKILLS_EXTENSION]: {} } },
      async request(method) {
        if (method === "skills/get") { gets++; return { skill: entry(version) }; }
        assert.equal(method, "resources/read");
        reads++;
        return { contents: [{ uri, text: text(version), mimeType: "text/markdown" }] };
      },
    };
    const host = new SkillsHost(() => wire);
    const known = await host.get("demo", uri);
    const expect = await manifestHash(known.entry);
    assert.ok(expect);
    const trace = [{ state: { held: 0 } }, { action: "Approve", state: { approved: 1 } }];
    if (changed) {
      version = 2;
      trace.push({ action: "ChangeManifest", params: [2] }, { action: "ChangeBytes", params: [2] });
      await assert.rejects(host.load("demo", uri, { expect }), /changed|different/i);
      assert.equal(reads, 1);
      assert.equal(gets, 2);
      trace.push({ action: "Read", state: { phase: "refresh" } }, { action: "Refresh", state: { phase: "done", held: 0 } });
    } else {
      const loaded = await host.load("demo", uri, { expect });
      assert.equal(loaded.isVerified, true);
      assert.equal(loaded.hash, expect);
      assert.ok(loaded.body.includes("Version 1"));
      trace.push({ action: "Read", state: { phase: "done", held: 1 } });
    }
    traces.push(trace);
  }
  return traces;
}
