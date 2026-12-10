import { runChecks } from "../../../tools/formal-verification/check.mjs";

runChecks(import.meta.dirname, [
  ["bounded.cfg", "RegistrySearch.tla", "holds"],
  ["control.cfg", "RegistrySearch.tla", "SingleHop"],
  ["witness.cfg", "RegistrySearch.tla", "SpareCapacity"],
]);
