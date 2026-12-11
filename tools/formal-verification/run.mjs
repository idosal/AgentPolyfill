import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const polyfills = path.join(root, "polyfills");
const coverage = JSON.parse(readFileSync(new URL("./coverage.json", import.meta.url), "utf8"));
const directories = dir => readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory() && !e.name.startsWith(".")).map(e => e.name).sort();

function compare(actual, registered, label) {
  const missing = actual.filter(name => !registered.includes(name));
  const stale = registered.filter(name => !actual.includes(name));
  assert.ok(!missing.length && !stale.length,
    label + " coverage mismatch. Missing: " + missing.join(", ") + ". Stale: " + stale.join(", "));
}

function a2aProfiles(directory) {
  // Read the installer's declared profiles without importing its runtime dependencies.
  const readProfiles = [
    "import ast, json, pathlib, sys",
    "module = ast.parse(pathlib.Path(sys.argv[1]).read_text())",
    "value, = [n.value for n in module.body if isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id == 'HOSTS' for t in n.targets)]",
    "print(json.dumps(ast.literal_eval(value)))",
  ].join("\n");
  return JSON.parse(execFileSync("python3", ["-c", readProfiles, path.join(directory, "configure.py")], { encoding: "utf8" }));
}

const families = Object.keys(coverage).sort();
compare(directories(polyfills), families, "Polyfill family");
for (const [family, { forms, suites, sharedDirectories = [], aliases = {} }] of Object.entries(coverage)) {
  const directory = path.join(polyfills, family);
  const names = Object.keys(forms);
  assert.ok(names.length > 0, family + " has no registered forms");
  const shared = new Set(sharedDirectories);
  if (Object.values(suites).some(s => s.directory === "model")) shared.add("model");
  const installed = family === "a2a" ? a2aProfiles(directory) : directories(directory).filter(d => !shared.has(d));
  for (const [name, marker] of Object.entries(aliases)) {
    assert.ok(statSync(path.join(directory, marker)).isFile(), marker);
    installed.push(name);
  }
  compare(installed, names, family);
  compare([...new Set(Object.values(forms).flatMap(form => form.suite))], Object.keys(suites), family + " suite");
  for (const { suite, source, regression, realHostRegression } of Object.values(forms)) {
    assert.ok(!Array.isArray(suite) || suite.length > 0, source + " has no registered suites");
    if (realHostRegression) assert.ok(statSync(path.join(directory, realHostRegression)).isFile(), realHostRegression);
    for (const paths of [source, regression]) {
      if (Array.isArray(paths)) assert.ok(Array.isArray(suite) && paths.length === suite.length, "Expected one path per suite");
      for (const file of [paths].flat()) assert.ok(statSync(path.join(directory, file)).isFile(), file);
    }
  }
  for (const suite of Object.values(suites)) {
    const dir = path.join(directory, suite.directory);
    assert.ok(statSync(path.join(dir, "check.mjs")).isFile());
    if (suite.observations) for (const file of ["observe.mjs", suite.observations + ".tla"]) assert.ok(statSync(path.join(dir, file)).isFile());
  }
}

const [selection, ...extra] = process.argv.slice(2);
assert.equal(extra.length, 0, "Run with one family, --list, or no arguments");
if (selection === "--list") {
  console.log(JSON.stringify(families));
} else {
  if (selection) assert.ok(families.includes(selection), "Unknown polyfill: " + selection);
  // Several families register the same suite. A run of every family checks it once.
  const checked = new Set();
  for (const family of selection ? [selection] : families) {
    for (const suite of Object.values(coverage[family].suites)) {
      const dir = path.join(polyfills, family, suite.directory);
      if (checked.has(dir)) {
        console.log("\n" + family + " / " + suite.directory + ": checked above");
        continue;
      }
      checked.add(dir);
      console.log("\n" + family + " / " + suite.directory);
      execFileSync(process.execPath, [path.join(dir, "check.mjs")], { stdio: "inherit" });
      if (suite.observations) {
        const { checkObservations } = await import("./observations.mjs");
        await checkObservations(dir, suite.observations);
      }
    }
  }
}
