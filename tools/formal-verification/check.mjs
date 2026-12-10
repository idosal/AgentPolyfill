import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("./node_modules/everystate/bin/everystate.mjs", import.meta.url));

export function checkModel(cwd, module, config, { checkDeadlock = false, workers = "1" } = {}) {
  if (!existsSync(cli)) throw new Error("Install Everystate with npm ci --prefix tools/formal-verification from the repository root.");
  const args = [cli, "-json", "-workers", process.env.MODEL_WORKERS ?? workers, "-config", config];
  if (!checkDeadlock) args.push("-deadlock");
  const run = spawnSync(process.execPath, [...args, module], { cwd, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  if (run.error) throw run.error;
  let result;
  try {
    result = JSON.parse(run.stdout);
  } catch {
    throw new Error(`Everystate failed on ${config} (${run.signal ?? run.status}): ${run.stderr || run.stdout}`);
  }
  if (run.status === 0 && result.status === "ok" && result.distinct > 0 && result.queue === 0) {
    return { ...result, verdict: "holds" };
  }
  if (run.status === 12 && result.status === "invariant" && result.name && result.trace?.length) {
    return { ...result, verdict: result.name };
  }
  if (run.status === 11 && result.status === "deadlock" && result.trace?.length) {
    return { ...result, verdict: "deadlock" };
  }
  throw new Error(`Everystate failed on ${config} (${run.signal ?? run.status}): ${run.stdout}\n${run.stderr}`);
}

export function runChecks(cwd, runs, { workers, expectedCount } = {}) {
  const files = readdirSync(cwd).filter(name => name.endsWith(".cfg")).sort();
  const registered = runs.map(([cfg]) => cfg).sort();
  if (JSON.stringify(files) !== JSON.stringify(registered)) {
    throw new Error("Each model configuration must have exactly one expected verdict in " + cwd);
  }
  const names = process.argv.slice(2).filter((arg) => arg !== "--trace");
  for (const name of names) {
    if (!runs.some(([cfg]) => cfg.startsWith(name))) throw new Error(`Unknown configuration: ${name}`);
  }
  for (const [cfg, module, expected, bound] of runs) {
    if (names.length && !names.some((name) => cfg.startsWith(name))) continue;
    const started = Date.now();
    const result = checkModel(cwd, module, cfg, { workers });
    const count = bound && expectedCount(bound);
    const correctVerdict = expected === "holds" ? result.status === "ok" : result.status === "invariant" && result.name === expected;
    const ok = correctVerdict && (count === undefined || result.distinct === count);
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    console.log(`${ok ? "ok" : "FAIL"}  ${cfg}: ${result.verdict}, ${result.distinct} distinct states (${result.generated} generated), depth ${result.depth}, ${seconds} s`);
    if (!ok) {
      process.exitCode = 1;
      console.error(`  expected ${expected}${count === undefined ? "" : ` and ${count} states from the independent explorer`}`);
    }
    if (result.trace && (!ok || process.argv.includes("--trace"))) {
      console.log("  " + result.trace.map((step) => step.action ?? "Init").join(", "));
    }
  }
}
