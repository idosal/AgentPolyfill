import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { conform } from "everystate";

// The probes call the production TypeScript modules with local test doubles for I/O.
// Bundle them using the same extension resolution used to ship the adapters.
export async function checkObservations(directory, model) {
  const scratch = mkdtempSync(path.join(tmpdir(), "polyfill-observations-"));
  try {
    const bundle = path.join(scratch, "observe.cjs");
    await build({
      entryPoints: [path.join(directory, "observe.mjs")], outfile: bundle,
      tsconfigRaw: {}, bundle: true, format: "cjs", platform: "node", nodePaths: [path.join(import.meta.dirname, "node_modules")],
    });
    const { default: probe } = await import(pathToFileURL(bundle));
    const traces = await probe.observe(scratch);
    assert.ok(traces.length > 0, "The implementation produced no traces");
    const input = {
      root: model, modules: { [model]: readFileSync(path.join(directory, model + ".tla"), "utf8") },
      config: readFileSync(path.join(directory, "bounded.cfg"), "utf8"),
    };
    for (const trace of traces) {
      assert.ok(trace.length > 1);
      const result = conform({ ...input, trace });
      assert.equal(result.status, "conforms", JSON.stringify(result));
      assert.equal(result.matched, trace.length);
      assert.equal(result.ignored, 0);
    }
    console.log(model + ": " + traces.length + " implementation traces matched");
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
