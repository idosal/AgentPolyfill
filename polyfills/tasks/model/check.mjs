import { runChecks } from "../../../tools/formal-verification/check.mjs";

runChecks(import.meta.dirname, [
  ["bounded.cfg", "SessionTasks.tla", "holds"],
  ["control.cfg", "SessionTasks.tla", "SessionIsolation"],
  ["witness.cfg", "SessionTasks.tla", "NoResult"],
]);

if (process.argv.slice(2).every(arg => arg === '--trace')) {
    console.log('Muse typed answers');
    await import('../muse/model/check.mjs');
}
