import { runChecks } from "../../../tools/formal-verification/check.mjs";

runChecks(import.meta.dirname, [
  ["bounded.cfg", "ManifestLoad.tla", "holds"],
  ["control.cfg", "ManifestLoad.tla", "HeldAsApproved"],
  ["witness.cfg", "ManifestLoad.tla", "NothingHeld"],
]);
