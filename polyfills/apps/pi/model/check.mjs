import { runChecks } from "../../../../tools/formal-verification/check.mjs";

runChecks(import.meta.dirname, [
  ["bounded.cfg", "ViewBinding.tla", "holds"],
  ["control.cfg", "ViewBinding.tla", "OriginalView"],
  ["witness.cfg", "ViewBinding.tla", "NeverRead"],
]);
