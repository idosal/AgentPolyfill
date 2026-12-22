import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pages } from "../../../tasks/core/src/pages.ts";

import probe from "./observe.py" with { type: "text" };
import plugin from "../plugin/__init__.py" with { type: "text" };
import helper from "../plugin/_helper.py" with { type: "text" };
import servers from "../plugin/_servers.py" with { type: "text" };
import portable from "../plugin/_portable.py" with { type: "text" };
import family from "../plugin/_family.py" with { type: "text" };
import kit from "../plugin/_bundle_kit.py" with { type: "text" };
import choice from "../plugin/_bundle_choice.py" with { type: "text" };

export function observe(scratch) {
  // Use the helper's chooser dimensions. Distinct lines let the chooser verify each page's identity.
  const question = Array.from({ length: 21 }, (_, i) => "line " + (i + 1)).join("\n");
  const parts = pages(question, 64, 10);
  assert.equal(parts.length, 3);
  assert.equal(parts.join("\n"), question);
  // The runner bundles observers into a temporary directory. Give Python the same source package.
  const dir = path.join(scratch, "plugin");
  mkdirSync(dir);
  const sources = {
    "__init__.py": plugin, "_helper.py": helper, "_servers.py": servers, "_portable.py": portable,
    "_family.py": family, "_bundle_kit.py": kit, "_bundle_choice.py": choice,
  };
  for (const [name, source] of Object.entries(sources)) {
    writeFileSync(path.join(dir, name), source);
  }
  const traces = JSON.parse(execFileSync("python3", ["-I", "-B", "-c", probe, scratch], {
    input: JSON.stringify(parts), encoding: "utf8", timeout: 15_000,
  }));
  assert.ok(traces.some(trace => trace.some(step => step.state?.called === true)));
  return traces;
}
