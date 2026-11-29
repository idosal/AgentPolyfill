import { runChecks } from "../../../tools/formal-verification/check.mjs";

runChecks(import.meta.dirname, [
  ["bounded.cfg", "SessionTasks.tla", "holds"],
  ["control.cfg", "SessionTasks.tla", "SessionIsolation"],
  ["witness.cfg", "SessionTasks.tla", "NoResult"],
]);
