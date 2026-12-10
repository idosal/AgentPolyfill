import { runChecks } from "../../../../tools/formal-verification/check.mjs";

runChecks(import.meta.dirname, [
  ["bounded.cfg", "CursorOffer.tla", "holds"],
  ["control.cfg", "CursorOffer.tla", "SelectedTarget"],
  ["witness.cfg", "CursorOffer.tla", "NoLink"],
]);
