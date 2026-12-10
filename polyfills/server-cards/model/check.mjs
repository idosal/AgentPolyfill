import { runChecks } from "../../../tools/formal-verification/check.mjs";

runChecks(import.meta.dirname, [
  ["bounded.cfg", "CardInstall.tla", "holds"],
  ["control.cfg", "CardInstall.tla", "OnlyReviewedPlan"],
  ["witness.cfg", "CardInstall.tla", "NeverWritten"],
]);
