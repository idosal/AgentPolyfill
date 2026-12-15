import { runChecks } from "../../../../tools/formal-verification/check.mjs";

runChecks(import.meta.dirname, [
  ["bounded.cfg", "TaskFiles.tla", "holds"],
  ["claim-control.cfg", "TaskFiles.tla", "AtMostOneTransfer"],
  ["revoke-control.cfg", "TaskFiles.tla", "CurrentOwner"],
  ["approval-control.cfg", "TaskFiles.tla", "Approved"],
  ["witness.cfg", "TaskFiles.tla", "NoTransfer"],
]);
